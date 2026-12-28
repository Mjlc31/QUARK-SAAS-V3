import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import type { SupportTicket, TicketMessage, TicketStatus } from '../types';

const withTimeout = <T,>(p: Promise<T>, ms = 2500): Promise<T> =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const STORAGE_KEY_TICKETS = 'quark_support_tickets';
const STORAGE_KEY_MESSAGES = 'quark_ticket_messages';

export const SAMPLE_TICKETS: SupportTicket[] = [];

export const SAMPLE_TICKET_MESSAGES: Record<string, TicketMessage[]> = {};

const getStoredTickets = (): SupportTicket[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TICKETS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(SAMPLE_TICKETS));
  return SAMPLE_TICKETS;
};

const getStoredMessages = (ticketId: string): TicketMessage[] => {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_MESSAGES}_${ticketId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  const defaultList = SAMPLE_TICKET_MESSAGES[ticketId] || [];
  localStorage.setItem(`${STORAGE_KEY_MESSAGES}_${ticketId}`, JSON.stringify(defaultList));
  return defaultList;
};

export function useTickets() {
  return useQuery({
    queryKey: ['support_tickets'],
    placeholderData: () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_TICKETS);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return undefined;
    },
    queryFn: async () => {
      try {
        const { data, error } = await withTimeout(
          Promise.resolve(
            supabase
              .from('support_tickets')
              .select(`
                *,
                client:client_portal_users(name)
              `)
              .order('created_at', { ascending: false })
          ),
          8000
        );

        if (error) throw error;

        if (data && data.length > 0) {
          const formatted = (data as any[]).map(row => ({
            ...row,
            client_name: row.client?.name,
          })) as SupportTicket[];
          localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(formatted));
          return formatted;
        }
        return getStoredTickets();
      } catch {
        return getStoredTickets();
      }
    },
    staleTime: 1000 * 60 * 5,
  });
}

export function useTicketMessages(ticketId: string) {
  return useQuery({
    queryKey: ['ticket_messages', ticketId],
    queryFn: async () => {
      if (!ticketId) return [];

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticketId);
      if (!isUuid) {
        return getStoredMessages(ticketId);
      }

      try {
        const { data, error } = await withTimeout(
          Promise.resolve(
            supabase
              .from('ticket_messages')
              .select('*')
              .eq('ticket_id', ticketId)
              .order('created_at', { ascending: true })
          ),
          8000
        );

        if (error) throw error;
        if (data && data.length > 0) {
          localStorage.setItem(`${STORAGE_KEY_MESSAGES}_${ticketId}`, JSON.stringify(data));
          return data as TicketMessage[];
        }
        return getStoredMessages(ticketId);
      } catch {
        return getStoredMessages(ticketId);
      }
    },
    enabled: !!ticketId,
    staleTime: 1000 * 60 * 5,
  });
}

export function useCreateTicket() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (ticket: Partial<SupportTicket>) => {
      const ticketId = (ticket.id && ticket.id.length === 36) ? ticket.id : crypto.randomUUID();
      const validClientId = (ticket.client_id && ticket.client_id.length === 36 && !ticket.client_id.includes('offline')) ? ticket.client_id : null;

      const newTicket: SupportTicket = {
        id: ticketId,
        client_id: validClientId || (ticket.client_id || 'client-offline'),
        client_name: ticket.client_name || 'Cliente Quark',
        subject: ticket.subject || 'Novo Chamado',
        description: ticket.description || '',
        category: ticket.category || 'outros',
        priority: ticket.priority || 'normal',
        status: 'aberto',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...ticket,
      };

      const stored = getStoredTickets();
      localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify([newTicket, ...stored]));

      try {
        const dbPayload = {
          id: ticketId,
          client_id: validClientId,
          client_name: newTicket.client_name,
          subject: newTicket.subject,
          description: newTicket.description,
          category: newTicket.category,
          priority: newTicket.priority,
          status: newTicket.status,
          created_at: newTicket.created_at,
          updated_at: newTicket.updated_at,
        };
        await withTimeout(
          Promise.resolve(supabase.from('support_tickets').insert(dbPayload)),
          8000
        );
      } catch (err) {
        console.warn('[useCreateTicket] Fallback offline:', err);
      }
      return newTicket;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['support_tickets'] });
    },
  });
}

export function useUpdateTicketStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TicketStatus }) => {
      const stored = getStoredTickets();
      const updated = stored.map(t => {
        if (t.id === id) {
          return {
            ...t,
            status,
            updated_at: new Date().toISOString(),
            resolved_at: status === 'resolvido' || status === 'fechado' ? new Date().toISOString() : t.resolved_at
          };
        }
        return t;
      });
      localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(updated));

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      if (isUuid) {
        try {
          const payload: Partial<SupportTicket> = {
            status,
            updated_at: new Date().toISOString(),
          };
          if (status === 'resolvido' || status === 'fechado') {
            payload.resolved_at = new Date().toISOString();
          }

          await withTimeout(
            Promise.resolve(supabase.from('support_tickets').update(payload).eq('id', id)),
            3000
          );
        } catch {
          // offline fallback
        }
      }
      return updated.find(t => t.id === id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['support_tickets'] });
    },
  });
}

export function useAddTicketMessage() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (message: Partial<TicketMessage>) => {
      const ticketId = message.ticket_id || '';
      const msgId = (message.id && message.id.length === 36) ? message.id : crypto.randomUUID();
      const newMsg: TicketMessage = {
        id: msgId,
        ticket_id: ticketId,
        sender_type: message.sender_type || 'operator',
        message: message.message || '',
        attachments: message.attachments || [],
        created_at: new Date().toISOString(),
      };

      if (ticketId) {
        const msgs = getStoredMessages(ticketId);
        localStorage.setItem(`${STORAGE_KEY_MESSAGES}_${ticketId}`, JSON.stringify([...msgs, newMsg]));
      }

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticketId);
      if (isUuid) {
        try {
          await withTimeout(
            Promise.resolve(supabase.from('ticket_messages').insert(newMsg)),
            4000
          );
        } catch (err) {
          console.warn('[useAddTicketMessage] Fallback offline:', err);
        }
      }
      return newMsg;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['ticket_messages', variables.ticket_id] });
    },
  });
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { confirmWrite, readRows } from '../lib/db';
import type { SupportTicket, TicketMessage, TicketStatus } from '../types';

export function useTickets() {
  return useQuery({
    queryKey: ['support_tickets'],
    queryFn: async () => {
      const rows = await readRows<SupportTicket & { client: { name: string } | null }>(
        supabase
          .from('support_tickets')
          .select('*, client:client_portal_users(name)')
          .is('deleted_at', null)
          .order('created_at', { ascending: false }),
      );
      return rows.map((row): SupportTicket => ({ ...row, client_name: row.client?.name ?? row.client_name }));
    },
    staleTime: 60_000,
  });
}

export function useTicketMessages(ticketId: string) {
  return useQuery({
    queryKey: ['ticket_messages', ticketId],
    queryFn: () =>
      readRows<TicketMessage>(
        supabase.from('ticket_messages').select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
      ),
    enabled: !!ticketId,
    staleTime: 60_000,
  });
}

export function useUpdateTicketStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TicketStatus }) => {
      const done = status === 'resolvido' || status === 'fechado';
      return confirmWrite<SupportTicket>(
        supabase.from('support_tickets').update({ status, resolved_at: done ? new Date().toISOString() : null }).eq('id', id).select(),
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['support_tickets'] }),
  });
}

export function useAddTicketMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ticket_id, message, sender_type }: Pick<TicketMessage, 'ticket_id' | 'message' | 'sender_type'>) =>
      confirmWrite<TicketMessage>(supabase.from('ticket_messages').insert({ ticket_id, message, sender_type }).select()),
    onSuccess: (_, { ticket_id }) => queryClient.invalidateQueries({ queryKey: ['ticket_messages', ticket_id] }),
  });
}

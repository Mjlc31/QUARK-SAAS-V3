import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import type { ClientIntelligenceRecord, UtilityInvoice } from '../types';

const withTimeout = <T,>(p: Promise<T>, ms = 1200): Promise<T> =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const STORAGE_KEY_INTELLIGENCE = 'quark_intelligence_records';

export const SAMPLE_INTELLIGENCE_RECORDS: ClientIntelligenceRecord[] = [];

export const SAMPLE_UTILITY_INVOICES: UtilityInvoice[] = [];

const getStoredIntelligence = (): ClientIntelligenceRecord[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INTELLIGENCE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  localStorage.setItem(STORAGE_KEY_INTELLIGENCE, JSON.stringify(SAMPLE_INTELLIGENCE_RECORDS));
  return SAMPLE_INTELLIGENCE_RECORDS;
};

export function useClientIntelligence() {
  return useQuery({
    queryKey: ['client_intelligence'],
    placeholderData: () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_INTELLIGENCE);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return undefined;
    },
    queryFn: async () => {
      try {
        const userPromise = withTimeout(supabase.auth.getUser(), 4000).catch(() => ({ data: { user: null } }));
        const { data: userAuth } = await userPromise;
        
        let query = supabase
          .from('client_intelligence')
          .select('*')
          .is('deleted_at', null)
          .order('client_name', { ascending: true });

        const userEmail = (userAuth?.user?.email || '').toLowerCase().trim();
        const userRole = (userAuth?.user?.user_metadata?.role || '').toLowerCase().trim();
        const isPartnerAdmin = 
          userEmail === 'arthurmoraesp12@gmail.com' || 
          userEmail === 'ctt.andersonalves@gmail.com' ||
          userRole === 'admin' ||
          userEmail.includes('admin');

        if (!isPartnerAdmin && userAuth?.user?.id) {
          query = query.eq('user_id', userAuth.user.id);
        }

        const { data, error } = await withTimeout(Promise.resolve(query), 8000);
        if (error) throw error;
        if (data && data.length > 0) {
          localStorage.setItem(STORAGE_KEY_INTELLIGENCE, JSON.stringify(data));
          return data as ClientIntelligenceRecord[];
        }
        return getStoredIntelligence();
      } catch {
        return getStoredIntelligence();
      }
    },
    staleTime: 1000 * 60 * 5,
  });
}

export function useCreateIntelligence() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (record: Partial<ClientIntelligenceRecord>) => {
      const { data: userAuth } = await withTimeout(supabase.auth.getUser(), 4000).catch(() => ({ data: { user: null } }));
      const targetUserId = userAuth?.user?.id || '7dacc88f-9ebd-4710-a1be-0647841db24a';
      const targetId = crypto.randomUUID();

      const newRec: ClientIntelligenceRecord = {
        id: targetId,
        user_id: targetUserId,
        client_name: record.client_name || 'Novo Cliente',
        total_savings_brl: record.total_savings_brl || 0,
        installed_by: record.installed_by || 'quark',
        is_active: record.is_active ?? true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...record,
      };

      const stored = getStoredIntelligence();
      localStorage.setItem(STORAGE_KEY_INTELLIGENCE, JSON.stringify([newRec, ...stored]));

      try {
        await withTimeout(
          Promise.resolve(
            supabase.from('client_intelligence').insert({ ...newRec, user_id: targetUserId })
          ),
          8000
        );
      } catch (err) {
        console.warn('[useCreateIntelligence] Erro ao sincronizar com Supabase:', err);
      }
      return newRec;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client_intelligence'] });
    },
  });
}

export function useUpdateIntelligence() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...record }: Partial<ClientIntelligenceRecord> & { id: string }) => {
      const stored = getStoredIntelligence();
      const updated = stored.map(item => item.id === id ? { ...item, ...record, updated_at: new Date().toISOString() } : item);
      localStorage.setItem(STORAGE_KEY_INTELLIGENCE, JSON.stringify(updated));

      try {
        await withTimeout(
          Promise.resolve(
            supabase.from('client_intelligence').update({ ...record, updated_at: new Date().toISOString() }).eq('id', id)
          ),
          8000
        );
      } catch (err) {
        console.warn('[useUpdateIntelligence] Falha ao atualizar remoto:', err);
      }
      return updated.find(item => item.id === id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client_intelligence'] });
    },
  });
}

export function useDeleteIntelligence() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const stored = getStoredIntelligence();
      const filtered = stored.filter(item => item.id !== id);
      localStorage.setItem(STORAGE_KEY_INTELLIGENCE, JSON.stringify(filtered));

      try {
        await withTimeout(
          Promise.resolve(
            supabase.from('client_intelligence').update({ deleted_at: new Date().toISOString() }).eq('id', id)
          ),
          8000
        );
      } catch (err) {
        console.warn('[useDeleteIntelligence] Falha ao deletar remoto:', err);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['client_intelligence'] });
    },
  });
}

export function useUtilityInvoices(intelligenceId: string) {
  return useQuery({
    queryKey: ['utility_invoices', intelligenceId],
    queryFn: async () => {
      if (!intelligenceId) return [];
      try {
        const { data, error } = await withTimeout(
          Promise.resolve(
            supabase
              .from('utility_invoices')
              .select('*')
              .eq('intelligence_id', intelligenceId)
              .order('captured_at', { ascending: false })
          ),
          8000
        );
        if (error) throw error;
        if (data && data.length > 0) return data as UtilityInvoice[];
        return SAMPLE_UTILITY_INVOICES.filter(inv => inv.intelligence_id === intelligenceId);
      } catch {
        return SAMPLE_UTILITY_INVOICES.filter(inv => inv.intelligence_id === intelligenceId);
      }
    },
    enabled: !!intelligenceId,
    staleTime: 1000 * 60 * 5,
  });
}

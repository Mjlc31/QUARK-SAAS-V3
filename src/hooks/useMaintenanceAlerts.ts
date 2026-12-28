import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import type { MaintenanceAlert, AlertStatus } from '../types';

const withTimeout = <T,>(p: Promise<T>, ms = 2500): Promise<T> =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

const STORAGE_KEY_ALERTS = 'quark_maintenance_alerts';

export const SAMPLE_MAINTENANCE_ALERTS: MaintenanceAlert[] = [];

const getStoredAlerts = (): MaintenanceAlert[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ALERTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify(SAMPLE_MAINTENANCE_ALERTS));
  return SAMPLE_MAINTENANCE_ALERTS;
};

export function useMaintenanceAlerts() {
  return useQuery({
    queryKey: ['maintenance_alerts'],
    placeholderData: () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_ALERTS);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return undefined;
    },
    queryFn: async () => {
      try {
        const { data: userAuth } = await withTimeout(supabase.auth.getUser(), 4000).catch(() => ({ data: { user: null } }));

        let query = supabase
          .from('maintenance_alerts')
          .select('*')
          .order('created_at', { ascending: false });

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
        if (data && Array.isArray(data)) {
          localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify(data));
          return data as MaintenanceAlert[];
        }
        return getStoredAlerts();
      } catch {
        return getStoredAlerts();
      }
    },
    staleTime: 1000 * 60 * 5,
  });
}

export function usePendingAlerts() {
  const { data: alerts = [], ...rest } = useMaintenanceAlerts();
  return {
    ...rest,
    data: alerts.filter(a => a.status === 'pendente')
  };
}

export function useCreateAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (alert: Omit<MaintenanceAlert, 'id' | 'user_id' | 'created_at'>) => {
      const newAlert: MaintenanceAlert = {
        id: `alert-${Date.now()}`,
        created_at: new Date().toISOString(),
        ...alert,
      };

      const stored = getStoredAlerts();
      localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify([newAlert, ...stored]));

      try {
        const { data: userAuth } = await withTimeout(supabase.auth.getUser(), 600);
        await withTimeout(
          Promise.resolve(
            supabase.from('maintenance_alerts').insert({
              ...newAlert,
              user_id: userAuth?.user?.id || 'default-user',
            })
          ),
          1200
        );
      } catch {
        // offline fallback
      }
      return newAlert;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance_alerts'] });
    },
  });
}

export function useUpdateAlertStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: AlertStatus }) => {
      const stored = getStoredAlerts();
      const updated = stored.map(a => a.id === id ? {
        ...a,
        status,
        ...(status === 'enviado' ? { sent_at: new Date().toISOString() } : {})
      } : a);
      localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify(updated));

      try {
        await withTimeout(
          Promise.resolve(
            supabase
              .from('maintenance_alerts')
              .update({ status, ...(status === 'enviado' ? { sent_at: new Date().toISOString() } : {}) })
              .eq('id', id)
          ),
          1000
        );
      } catch {
        // offline fallback
      }
      return updated.find(a => a.id === id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance_alerts'] });
    },
  });
}

export function useBatchCreateAlerts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (alerts: Omit<MaintenanceAlert, 'id' | 'user_id' | 'created_at'>[]) => {
      const now = new Date().toISOString();
      const newAlerts: MaintenanceAlert[] = alerts.map((a) => ({
        id: crypto.randomUUID(),
        created_at: now,
        ...a,
      }));

      const stored = getStoredAlerts();
      localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify([...newAlerts, ...stored]));

      try {
        const { data: userAuth } = await withTimeout(supabase.auth.getUser(), 4000);
        const payload = newAlerts.map(alert => ({
          id: alert.id,
          intelligence_id: alert.intelligence_id,
          alert_type: alert.alert_type,
          message: alert.message,
          scheduled_for: alert.scheduled_for,
          channel: alert.channel,
          status: alert.status,
          created_at: alert.created_at,
          user_id: userAuth?.user?.id || null,
        }));
        await withTimeout(Promise.resolve(supabase.from('maintenance_alerts').insert(payload)), 8000);
      } catch (err) {
        console.warn('[useBatchCreateAlerts] Fallback offline:', err);
      }
      return newAlerts;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance_alerts'] });
    },
  });
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabaseClient';
import { confirmWrite, readRows } from '../lib/db';
import type { ClientIntelligenceRecord, MaintenanceService, MaintenanceStats } from '../types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OLD_CACHE = 'quark_maintenance_cache';

export function useMaintenance() {
  return useQuery({
    queryKey: ['maintenance_services'],
    queryFn: () =>
      readRows<MaintenanceService>(
        supabase.from('maintenance_services').select('*').is('deleted_at', null).order('created_at', { ascending: false }),
      ),
  });
}

/** Data em que o serviço conta no mês: conclusão, ou a última alteração nos registros antigos sem essa data. */
const doneOn = (s: MaintenanceService) => (s.completed_date || s.updated_at || '').slice(0, 7);

export function monthStats(services: MaintenanceService[], month: string): MaintenanceStats {
  const done = services.filter((s) => s.status === 'concluido' && doneOn(s) === month);
  const revenue = done.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
  const profit = done.reduce((sum, s) => sum + (Number(s.price) || 0) - (Number(s.cost) || 0), 0);
  return {
    totalServices: services.length,
    completedThisMonth: done.length,
    revenueThisMonth: revenue,
    profitThisMonth: profit,
    monthlyGoal: 10000,
    avgProfitPerService: revenue > 0 ? (profit / revenue) * 100 : 0,
  };
}

/** Clientes com manutenção prevista até `until` (inclui as vencidas). */
export function useUpcomingMaintenance(until: string) {
  return useQuery({
    queryKey: ['client_intelligence', 'upcoming', until],
    queryFn: () =>
      readRows<ClientIntelligenceRecord & { client_id: string | null; client: { phone: string | null; city: string | null } | null }>(
        supabase
          .from('client_intelligence')
          .select('id, client_id, client_name, system_size_kw, last_maintenance_date, next_maintenance_date, client:client_portal_users(phone, city)')
          .is('deleted_at', null)
          .not('next_maintenance_date', 'is', null)
          .lte('next_maintenance_date', until)
          .order('next_maintenance_date')
          .order('client_name') as any,
      ),
  });
}

function toRow(service: Partial<MaintenanceService>) {
  return {
    client_id: service.client_id && UUID.test(service.client_id) ? service.client_id : null,
    client_name: service.client_name?.trim() || null,
    service_type: service.service_type || 'manutencao',
    status: service.status || (service.scheduled_date ? 'agendado' : 'pendente'),
    scheduled_date: service.scheduled_date || null,
    completed_date: service.completed_date || null,
    price: Number(service.price) || 0,
    cost: Number(service.cost) || 0,
    technician: service.technician?.trim() || null,
    notes: service.notes?.trim() || null,
    before_photos: service.before_photos || [],
    after_photos: service.after_photos || [],
  };
}

function useMaintenanceMutation<V, R>(mutationFn: (v: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['maintenance_services'] }) });
}

export function useCreateMaintenance() {
  return useMaintenanceMutation((service: Partial<MaintenanceService>) =>
    confirmWrite<MaintenanceService>(supabase.from('maintenance_services').insert(toRow(service)).select()),
  );
}

export function useUpdateMaintenance() {
  return useMaintenanceMutation(({ id, ...patch }: Partial<MaintenanceService> & { id: string }) =>
    confirmWrite<MaintenanceService>(supabase.from('maintenance_services').update(patch).eq('id', id).select()),
  );
}

export function useDeleteMaintenance() {
  return useMaintenanceMutation((id: string) =>
    confirmWrite<MaintenanceService>(
      supabase.from('maintenance_services').update({ deleted_at: new Date().toISOString() }).eq('id', id).select(),
    ),
  );
}

/**
 * Até 12/2026 esta tela gravava só no navegador. Devolve o que a pessoa cadastrou neste aparelho
 * e nunca chegou ao banco (os exemplos fictícios tinham id a0000000-…).
 */
export function strandedServices(saved: MaintenanceService[]): MaintenanceService[] {
  try {
    const list = JSON.parse(localStorage.getItem(OLD_CACHE) || '[]') as MaintenanceService[];
    const known = new Set(saved.map((s) => s.id));
    return list.filter((s) => s?.id && !s.id.startsWith('a0000000-') && !known.has(s.id));
  } catch {
    return [];
  }
}

export const forgetStrandedServices = () => localStorage.removeItem(OLD_CACHE);

export function useRecoverMaintenance() {
  return useMaintenanceMutation(async (services: MaintenanceService[]) => {
    // Mesmo id: reenviar não duplica, e um serviço já excluído no banco não volta.
    const rows = services.map((s) => ({ ...toRow(s), id: UUID.test(s.id) ? s.id : crypto.randomUUID(), created_at: s.created_at }));
    await readRows(supabase.from('maintenance_services').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }).select());
    forgetStrandedServices();
  });
}

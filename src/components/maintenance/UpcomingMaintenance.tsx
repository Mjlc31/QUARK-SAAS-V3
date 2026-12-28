import { useState } from 'react';
import { CalendarClock, CalendarPlus, MessageCircle } from 'lucide-react';
import { useUpcomingMaintenance } from '../../hooks/useMaintenance';
import { formatDateOnlyBR, whatsappUrl } from '../../lib/format';
import type { MaintenanceService } from '../../types';

const WINDOW_DAYS = 90;
const SHOWN = 6;
const isoDay = (offset: number, from = Date.now()) => new Date(from + offset * 86_400_000).toLocaleDateString('en-CA');

export interface UpcomingClient {
  client_id: string | null;
  client_name: string;
  date: string;
}

/** Já existe serviço aberto para o cliente, ou um concluído que cobre esta previsão. */
function isCovered(clientId: string | null, due: string, services: MaintenanceService[]) {
  const from = isoDay(-WINDOW_DAYS, new Date(`${due}T12:00:00`).getTime());
  return services.some(
    (s) =>
      !!clientId &&
      s.client_id === clientId &&
      s.status !== 'cancelado' &&
      (s.status !== 'concluido' || (s.completed_date ?? '') >= from),
  );
}

export function UpcomingMaintenance({ services, onSchedule }: { services: MaintenanceService[]; onSchedule: (c: UpcomingClient) => void }) {
  const [all, setAll] = useState(false);
  const { data = [], isError } = useUpcomingMaintenance(isoDay(WINDOW_DAYS));
  const today = isoDay(0);
  const list = data.filter((c) => !isCovered(c.client_id, c.next_maintenance_date!, services));

  if (isError) return <p role="alert" className="text-sm text-red-300">Não foi possível carregar as manutenções previstas.</p>;
  if (!list.length) return null;

  return (
    <section aria-labelledby="previstas" className="rounded-2xl border border-white/5 bg-zinc-900/40 p-4 sm:p-5">
      <h3 id="previstas" className="flex items-center gap-2 font-bold text-white">
        <CalendarClock size={18} className="text-lime-400" />
        {list.length} {list.length === 1 ? 'cliente com manutenção prevista' : 'clientes com manutenção prevista'}
      </h3>
      <p className="mt-1 text-sm text-slate-400">Próximos {WINDOW_DAYS} dias, sem serviço aberto. Chame antes e já deixe marcado.</p>
      <ul className="mt-3 divide-y divide-white/5">
        {(all ? list : list.slice(0, SHOWN)).map((c) => {
          const due = c.next_maintenance_date!;
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-semibold text-white">{c.client_name}</p>
                <p className={`text-xs ${due < today ? 'font-semibold text-red-300' : 'text-slate-400'}`}>
                  {due < today ? 'Venceu em' : 'Prevista para'} {formatDateOnlyBR(due)}
                  {c.client?.city ? ` · ${c.client.city}` : ''}
                </p>
              </div>
              {c.client?.phone && (
                <a
                  href={whatsappUrl(
                    c.client.phone,
                    `Olá, ${c.client_name.split(' ')[0]}! Aqui é da Quark Energia ☀️ A manutenção preventiva da sua usina está prevista para ${formatDateOnlyBR(due)}. Quer que eu já reserve um horário para você?`,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-500/10 px-3.5 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <MessageCircle size={16} /> WhatsApp
                </a>
              )}
              <button
                onClick={() => onSchedule({ client_id: c.client_id, client_name: c.client_name, date: due })}
                className="flex min-h-11 items-center gap-1.5 rounded-xl bg-white/5 px-3.5 text-sm font-semibold text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/10"
              >
                <CalendarPlus size={16} /> Agendar
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > SHOWN && (
        <button onClick={() => setAll(!all)} className="mt-1 min-h-11 text-sm font-semibold text-lime-400 hover:text-lime-300">
          {all ? 'Mostrar menos' : `Ver todos os ${list.length}`}
        </button>
      )}
    </section>
  );
}

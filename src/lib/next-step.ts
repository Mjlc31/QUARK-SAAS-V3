import { DEFAULT_CADENCE } from "./cadence.ts";
import type { Opportunity } from "./crm";
import type { LeadStatus } from "./types";

type Deal = Pick<Opportunity, "status" | "next_action_date" | "next_action_text" | "updated_at">;

export const STALE_DAYS = 30;
const CADENCE_STAGE: Record<string, LeadStatus> = { Lead: "novo", Qualificado: "visita", Proposta: "proposta" };

export const dayISO = (d: Date) => d.toLocaleDateString("en-CA");
export const isOpenDeal = (o: Pick<Deal, "status">) => o.status !== "Ganho" && o.status !== "Perdido";
export const isLate = (o: Deal, now = new Date()) => !!o.next_action_date && o.next_action_date.slice(0, 10) < dayISO(now);

/** Fila do dia: o que precisa de ação agora. Só negócio aberto entra. */
export const QUEUES = [
  { id: "hoje", label: "Atrasados e hoje", match: (o: Deal, _views: number, now: Date) => !!o.next_action_date && o.next_action_date.slice(0, 10) <= dayISO(now) },
  { id: "sem-passo", label: "Sem próximo passo", match: (o: Deal) => !o.next_action_date },
  { id: "parados", label: `Parados há ${STALE_DAYS} dias`, match: (o: Deal, _views: number, now: Date) => !!o.updated_at && now.getTime() - new Date(o.updated_at).getTime() >= STALE_DAYS * 86_400_000 },
  { id: "viram", label: "Viram a proposta", match: (_o: Deal, views: number) => views > 0 },
] as const;
export type QueueId = (typeof QUEUES)[number]["id"];

export const inQueue = (id: QueueId, o: Deal, views: number, now = new Date()) =>
  isOpenDeal(o) && QUEUES.find((q) => q.id === id)!.match(o, views, now);

/** Próximo passo sugerido ao entrar na etapa, vindo da cadência. Passo de hoje em diante, ou texto sem data, foi escrito pela pessoa e nunca é trocado. */
export function suggestNextStep(o: Deal, status: string, now = new Date()): Partial<Pick<Opportunity, "next_action_date" | "next_action_text">> {
  const step = DEFAULT_CADENCE.stages[CADENCE_STAGE[status]]?.find((s) => s.day >= 1);
  if (!step || (o.next_action_date ? !isLate(o, now) : o.next_action_text)) return {};
  return { next_action_date: dayISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() + step.day)), next_action_text: step.title };
}

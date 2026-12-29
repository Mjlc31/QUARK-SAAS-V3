import { addMonthsIso, maceioDay, recordDay } from "./dates.ts";

/**
 * Contas de Relatórios & BI. Função pura: quem não tem dado devolve `null`, nunca um valor de reserva.
 * Receita vem só dos lançamentos do Financeiro. O valor dos negócios ganhos não é somado a ela:
 * é a mesma venda, e somar contaria duas vezes.
 */
export type Period = "ano" | "12m" | "tudo";

export interface ReportTx {
  type: string;
  category: string | null;
  amount: number | string;
  date: string;
  opportunity_id: string | null;
}
export interface ReportOpp {
  id: string;
  status: string;
  amount: number | null;
  source: string | null;
  user_id: string | null;
  created_at: string;
  updated_at: string | null;
}
export interface ReportProfile {
  id: string;
  name: string | null;
}

const OPEN = ["Lead", "Qualificado", "Proposta"];
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const sum = (list: ReportTx[]) => list.reduce((total, t) => total + (Number(t.amount) || 0), 0);
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export function periodStart(period: Period, now: Date): string {
  if (period === "tudo") return "";
  const today = maceioDay(now);
  return period === "ano" ? `${today.slice(0, 4)}-01-01` : addMonthsIso(-11, `${today.slice(0, 7)}-01`);
}

export function buildReport(
  { transactions, opportunities, profiles }: { transactions: ReportTx[]; opportunities: ReportOpp[]; profiles: ReportProfile[] },
  period: Period,
  now = new Date(),
) {
  const start = periodStart(period, now);
  const today = maceioDay(now);
  // Lançamento com data futura ainda não aconteceu.
  const txs = transactions.filter((t) => t.date >= start && t.date <= today);
  const of = (type: string, list = txs) => list.filter((t) => t.type === type);

  const revenue = sum(of("receita"));
  const cost = sum(of("custo"));
  const expense = sum(of("despesa"));
  const marketing = sum(of("despesa").filter((t) => t.category === "marketing"));

  // Data da venda = primeiro recebimento do negócio. `updated_at` muda a cada edição, então só serve de reserva.
  const firstReceipt = new Map<string, string>();
  for (const t of of("receita", transactions)) {
    if (!t.opportunity_id) continue;
    const known = firstReceipt.get(t.opportunity_id);
    if (!known || t.date < known) firstReceipt.set(t.opportunity_id, t.date);
  }
  const saleDate = (o: ReportOpp) => firstReceipt.get(o.id) ?? recordDay(o.updated_at ?? o.created_at);

  const won = opportunities.filter((o) => o.status === "Ganho" && saleDate(o) >= start);
  const priced = won.filter((o) => Number(o.amount) > 0);
  const wonValue = priced.reduce((total, o) => total + Number(o.amount), 0);

  const created = opportunities.filter((o) => recordDay(o.created_at) >= start);
  const createdWon = created.filter((o) => o.status === "Ganho").length;
  const qualified = created.filter((o) => ["Qualificado", "Proposta", "Ganho"].includes(o.status)).length;

  // "Tudo" agrupa por ano: quatro anos de meses não cabem em um gráfico legível.
  const buckets: { key: string; label: string; receita: number; custo: number; despesa: number; resultado: number }[] = [];
  const addBucket = (key: string, label: string) => {
    const inside = txs.filter((t) => t.date.startsWith(key));
    const [receita, custo, despesa] = ["receita", "custo", "despesa"].map((type) => sum(of(type, inside)));
    buckets.push({ key, label, receita, custo, despesa, resultado: receita - custo - despesa });
  };
  if (period === "tudo") {
    const thisYear = Number(today.slice(0, 4));
    const first = txs.reduce((min, t) => Math.min(min, Number(t.date.slice(0, 4))), thisYear);
    for (let year = first; year <= thisYear; year++) addBucket(String(year), String(year));
  } else {
    for (let day = start; day <= today; day = addMonthsIso(1, day))
      addBucket(day.slice(0, 7), `${MONTHS[Number(day.slice(5, 7)) - 1]}/${day.slice(2, 4)}`);
  }

  const count = new Map<string, number>();
  for (const o of created) {
    const name = o.source?.trim() || "Não informada";
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  const sources = [...count].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);

  const names = new Map(profiles.map((p) => [p.id, p.name?.trim() || "Sem nome"]));
  const owners = [...new Set(opportunities.map((o) => o.user_id))]
    .map((id) => {
      const mine = opportunities.filter((o) => o.user_id === id);
      const sales = won.filter((o) => o.user_id === id);
      return {
        id: id ?? "sem",
        name: id ? (names.get(id) ?? "Fora da equipe") : "Sem responsável",
        open: mine.filter((o) => OPEN.includes(o.status)).length,
        sales: sales.length,
        value: sales.reduce((total, o) => total + (Number(o.amount) || 0), 0),
      };
    })
    .filter((o) => o.open || o.sales)
    .sort((a, b) => b.value - a.value || b.open - a.open);

  return {
    revenue,
    cost,
    expense,
    marketing,
    result: revenue - cost - expense,
    grossMargin: ratio(revenue - cost, revenue),
    sales: won.length,
    unpricedSales: won.length - priced.length,
    averageTicket: ratio(wonValue, priced.length),
    qualified,
    createdWon,
    conversion: ratio(createdWon, qualified),
    cac: marketing > 0 ? ratio(marketing, won.length) : null,
    leads: created.length,
    buckets,
    sources,
    owners,
  };
}
export type Report = ReturnType<typeof buildReport>;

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
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const dayKey = (iso: string) => (iso.length > 10 ? new Date(iso).toLocaleDateString("en-CA") : iso);
const sum = (list: ReportTx[]) => list.reduce((total, t) => total + (Number(t.amount) || 0), 0);
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

export function periodStart(period: Period, now: Date): string {
  if (period === "tudo") return "";
  if (period === "ano") return `${now.getFullYear()}-01-01`;
  return `${monthKey(new Date(now.getFullYear(), now.getMonth() - 11, 1))}-01`;
}

export function buildReport(
  { transactions, opportunities, profiles }: { transactions: ReportTx[]; opportunities: ReportOpp[]; profiles: ReportProfile[] },
  period: Period,
  now = new Date(),
) {
  const start = periodStart(period, now);
  const today = now.toLocaleDateString("en-CA");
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
  const saleDate = (o: ReportOpp) => firstReceipt.get(o.id) ?? dayKey(o.updated_at ?? o.created_at);

  const won = opportunities.filter((o) => o.status === "Ganho" && saleDate(o) >= start);
  const priced = won.filter((o) => Number(o.amount) > 0);
  const wonValue = priced.reduce((total, o) => total + Number(o.amount), 0);

  const created = opportunities.filter((o) => dayKey(o.created_at) >= start);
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
    const first = txs.reduce((min, t) => Math.min(min, Number(t.date.slice(0, 4))), now.getFullYear());
    for (let year = first; year <= now.getFullYear(); year++) addBucket(String(year), String(year));
  } else {
    const [y, m] = start.split("-").map(Number);
    for (let d = new Date(y, m - 1, 1); d <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1))
      addBucket(monthKey(d), `${MONTHS[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`);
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

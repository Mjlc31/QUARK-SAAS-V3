import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, type ReportOpp, type ReportTx } from "./reports.ts";

const now = new Date("2026-12-27T12:00:00-03:00");
const tx = (type: string, amount: number, date: string, extra: Partial<ReportTx> = {}): ReportTx => ({ type, amount, date, category: null, opportunity_id: null, ...extra });
const opp = (id: string, status: string, extra: Partial<ReportOpp> = {}): ReportOpp => ({
  id, status, amount: 0, source: null, user_id: "u1", created_at: "2026-10-05T12:00:00Z", updated_at: "2026-12-20T12:00:00Z", ...extra,
});
const profiles = [{ id: "u1", name: "Vendedor Um" }];

test("receita não soma o valor do negócio ganho nem mistura anos", () => {
  const r = buildReport(
    {
      transactions: [
        tx("receita", 10_000, "2026-05-10", { opportunity_id: "a" }),
        tx("receita", 7_000, "2025-05-10"),
        tx("custo", 6_000, "2026-05-12"),
        tx("despesa", 500, "2026-05-13", { category: "marketing" }),
      ],
      opportunities: [opp("a", "Ganho", { amount: 10_000 })],
      profiles,
    },
    "ano",
    now,
  );
  assert.equal(r.revenue, 10_000);
  assert.equal(r.grossMargin, 0.4);
  assert.equal(r.result, 3_500);
  assert.equal(r.averageTicket, 10_000);
  assert.equal(r.cac, 500);
  assert.equal(r.buckets.length, 12);
  assert.deepEqual(r.buckets.find((m) => m.key === "2026-05"), { key: "2026-05", label: "mai/26", receita: 10_000, custo: 6_000, despesa: 500, resultado: 3_500 });
});

test("sem dado devolve nulo, nunca valor de reserva", () => {
  const r = buildReport({ transactions: [], opportunities: [], profiles: [] }, "ano", now);
  assert.deepEqual([r.revenue, r.grossMargin, r.averageTicket, r.conversion, r.cac], [0, null, null, null, null]);
  assert.deepEqual([r.sources, r.owners], [[], []]);
});

test("venda conta no período do primeiro recebimento, não da última edição", () => {
  const data = {
    transactions: [tx("receita", 5_000, "2025-03-01", { opportunity_id: "a" }), tx("receita", 5_000, "2026-02-01", { opportunity_id: "a" })],
    opportunities: [opp("a", "Ganho", { amount: 10_000 })],
    profiles,
  };
  assert.equal(buildReport(data, "ano", now).sales, 0);
  assert.equal(buildReport(data, "tudo", now).sales, 1);
  assert.deepEqual(buildReport(data, "tudo", now).buckets.map((b) => [b.key, b.receita]), [["2025", 5_000], ["2026", 5_000]]);
});

test("ticket ignora venda sem valor e avisa quantas são; conversão usa só qualificados", () => {
  const r = buildReport(
    {
      transactions: [],
      opportunities: [opp("a", "Ganho", { amount: 20_000 }), opp("b", "Ganho"), opp("c", "Proposta"), opp("d", "Lead"), opp("e", "Perdido")],
      profiles,
    },
    "12m",
    now,
  );
  assert.equal(r.averageTicket, 20_000);
  assert.equal(r.unpricedSales, 1);
  assert.equal(r.conversion, 2 / 3);
  assert.equal(r.cac, null);
});

test("origem vazia aparece como não informada; responsáveis vêm dos negócios", () => {
  const r = buildReport(
    {
      transactions: [],
      opportunities: [opp("a", "Lead", { source: "Indicação" }), opp("b", "Lead"), opp("c", "Lead", { user_id: null }), opp("d", "Ganho", { amount: 9_000, user_id: "x" })],
      profiles,
    },
    "tudo",
    now,
  );
  assert.deepEqual(r.sources, [{ name: "Não informada", total: 3 }, { name: "Indicação", total: 1 }]);
  assert.deepEqual(r.owners.map((o) => [o.name, o.open, o.sales, o.value]), [["Fora da equipe", 0, 1, 9_000], ["Vendedor Um", 2, 0, 0], ["Sem responsável", 1, 0, 0]]);
});

test("lançamento com data futura não entra no realizado", () => {
  const r = buildReport({ transactions: [tx("receita", 9_000, "2026-12-30"), tx("receita", 1_000, "2026-12-27")], opportunities: [], profiles: [] }, "ano", now);
  assert.equal(r.revenue, 1_000);
});

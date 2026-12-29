import { test } from "node:test";
import assert from "node:assert/strict";
import { inQueue, isLate, suggestNextStep } from "./next-step.ts";

const now = new Date("2026-12-31T22:00:00-03:00");
const deal = (extra = {}) => ({ status: "Lead", next_action_date: null, next_action_text: null, updated_at: "2026-12-30T12:00:00Z", ...extra });

test("sugere o passo da cadência no dia seguinte, virando o ano", () => {
  assert.deepEqual(suggestNextStep(deal(), "Proposta", now), { next_action_date: "2027-01-01", next_action_text: "Ligar para explicar a proposta" });
  assert.equal(suggestNextStep(deal(), "Qualificado", now).next_action_text, "Montar o projeto e a proposta");
});

test("não troca passo de hoje ou futuro; troca o vencido", () => {
  assert.deepEqual(suggestNextStep(deal({ next_action_date: "2026-12-31" }), "Proposta", now), {});
  assert.deepEqual(suggestNextStep(deal({ next_action_date: "2027-02-10" }), "Proposta", now), {});
  assert.deepEqual(suggestNextStep(deal({ next_action_text: "ligar depois da obra" }), "Proposta", now), {});
  assert.equal(suggestNextStep(deal({ next_action_date: "2026-12-30" }), "Proposta", now).next_action_date, "2027-01-01");
});

test("negócio encerrado ou etapa desconhecida não recebe passo", () => {
  for (const s of ["Ganho", "Perdido", "Outra"]) assert.deepEqual(suggestNextStep(deal(), s, now), {});
});

test("filas contam só negócio aberto", () => {
  assert.equal(isLate(deal({ next_action_date: "2026-12-31" }), now), false);
  assert.equal(inQueue("hoje", deal({ next_action_date: "2026-12-31" }), 0, now), true);
  assert.equal(inQueue("hoje", deal({ next_action_date: "2027-01-01" }), 0, now), false);
  assert.equal(inQueue("hoje", deal({ next_action_date: "2026-01-01", status: "Ganho" }), 0, now), false);
  assert.equal(inQueue("sem-passo", deal(), 0, now), true);
  assert.equal(inQueue("sem-passo", deal({ status: "Perdido" }), 0, now), false);
  assert.equal(inQueue("parados", deal({ updated_at: "2026-11-20T12:00:00Z" }), 0, now), true);
  assert.equal(inQueue("viram", deal(), 2, now), true);
});

// Rodar: node --test --experimental-strip-types src/lib/proposal-rules.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { DRAFT_LINK_ERROR, SOLAR_SEND_ERROR, canSendProposal, copyLinkError } from "./proposal-rules.ts";

test("solar só é enviada com preço e potência maiores que zero", () => {
  assert.equal(canSendProposal({ inputs: {}, final_price: 15000, power_kwp: 5.5 }), true);
  for (const [final_price, power_kwp] of [[0, 5.5], [5000, 0], [0, 0], [-1, 5], [null, undefined], [NaN, 5]]) {
    assert.equal(canSendProposal({ inputs: {}, final_price, power_kwp }), false, `${final_price} / ${power_kwp}`);
  }
  assert.equal(canSendProposal({ inputs: null, final_price: "0", power_kwp: "0" }), false);
});

test("S.A.V.E não depende de kWp", () => {
  assert.equal(canSendProposal({ inputs: { product: "save" }, final_price: 0, power_kwp: 0 }), true);
});

test("listas só copiam o link de proposta já enviada e válida", () => {
  const ok = { inputs: {}, final_price: 1000, power_kwp: 5 };
  assert.equal(copyLinkError({ ...ok, status: "rascunho" }), DRAFT_LINK_ERROR);
  assert.equal(copyLinkError({ ...ok, status: "enviada" }), null);
  assert.equal(copyLinkError({ ...ok, final_price: 0, status: "enviada" }), SOLAR_SEND_ERROR);
  assert.equal(copyLinkError({ inputs: { product: "save" }, status: "rascunho" }), DRAFT_LINK_ERROR);
});

// Rodar: node --test routes/publicProposal.test.js (banco simulado, sem rede externa)
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { publicProposalHandler } from './publicProposal.js';

async function call(body, rpcResult) {
  const calls = [];
  const sb = { rpc: async (fn, args) => { calls.push({ fn, args }); return rpcResult; } };
  const app = express().use(express.json()).post('/p/:token', publicProposalHandler(sb));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/p/token-de-teste`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json(), calls };
  } finally { server.close(); }
}

const CASES = [
  { action: 'accept', yes: { ok: true, id: 'p1' }, no: { ok: false } },
  { action: 'view', yes: { first_view: true, id: 'p1' }, no: null },
  { action: 'event', yes: true, no: false, extra: { kind: 'open' } },
];

for (const { action, yes, no, extra } of CASES) {
  test(`${action}: confirmado, recusado e erro do banco`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const ok = await call({ action, ...extra }, { data: yes, error: null });
    assert.deepEqual([ok.status, ok.body], [200, { ok: true }]);
    assert.equal(ok.calls[0].args.p_token, 'token-de-teste');

    const refused = await call({ action, ...extra }, { data: no, error: null });
    assert.equal(refused.status, 200);
    assert.equal(refused.body.ok, false);
    assert.equal(typeof refused.body.error, 'string');

    const failed = await call({ action, ...extra }, { data: null, error: { message: 'detalhe interno' } });
    assert.deepEqual([failed.status, failed.body], [500, { ok: false, error: 'Erro no servidor' }]);
  });
}

test('ação ou tipo inválido não chega ao banco', async () => {
  for (const body of [{ action: 'apagar' }, { action: 'event', kind: 'outro' }]) {
    const r = await call(body, { data: true, error: null });
    assert.deepEqual([r.status, r.body.ok, r.calls.length], [400, false, 0]);
  }
});

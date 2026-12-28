// Rodar: node --test routes/datas.test.js (Supabase falso em memória, sem rede)
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { supabase } from '../services/supabase.js';
import maintenance from './maintenance.js';
import { generateEstimatedChartData } from './telemetry.js';

const NOITE = new Date('2027-01-31T21:00:00-03:00'); // em UTC já é 01/02

// Guarda o que a rota tentou gravar em cada tabela.
function fakeSupabase() {
  const gravado = [];
  mock.method(supabase, 'from', (table) => {
    let row = null;
    const q = {
      insert: (v) => { row = v; gravado.push({ table, ...v }); return q; },
      update: (v) => { row = v; gravado.push({ table, ...v }); return q; },
      select: () => q,
      eq: () => q,
      in: () => q,
      single: async () => ({ data: { id: 'x', ...row }, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (ok, fail) => Promise.resolve({ data: [{ id: 'i1', client_name: 'Cliente Exemplo' }], error: null }).then(ok, fail),
    };
    return q;
  });
  return gravado;
}

async function post(path, body) {
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.auth = { user: { id: 'u-equipe' }, isTeam: true }; next(); }, maintenance);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(r.status, 200);
  } finally {
    server.close();
  }
}

async function aNoite(fn) {
  mock.timers.enable({ apis: ['Date'], now: NOITE });
  try {
    await fn();
  } finally {
    mock.timers.reset();
    mock.restoreAll();
  }
}

test('serviço concluído às 21h, novo ou já existente, grava o dia de Maceió', () => aNoite(async () => {
  for (const id of [undefined, 's1']) {
    const gravado = fakeSupabase();
    await post('/services', { id, client_id: 'c1', service_type: 'limpeza', status: 'concluido' });
    const inteligencia = gravado.find((g) => g.table === 'client_intelligence');
    assert.equal(inteligencia.last_maintenance_date, '2027-01-31');
    assert.equal(inteligencia.next_maintenance_date, '2027-07-31');
    if (id) assert.equal(gravado.find((g) => g.table === 'maintenance_services').completed_date, '2027-01-31');
    mock.restoreAll();
  }
}));

test('alerta sem data marcada às 21h fica para hoje', () => aNoite(async () => {
  const gravado = fakeSupabase();
  await post('/alert-batch', { intelligence_ids: ['i1'], message: 'Mensagem de teste', channel: 'portal' });
  assert.equal(gravado.find((g) => g.table === 'maintenance_alerts' && g.message).scheduled_for, '2027-01-31');
}));

test('gráfico estimado termina no mês de Maceió às 21h do último dia', () => aNoite(async () => {
  assert.deepEqual(generateEstimatedChartData(100).map((m) => m.month), ['Ago/26', 'Set/26', 'Out/26', 'Nov/26', 'Dez/26', 'Jan/27']);
}));

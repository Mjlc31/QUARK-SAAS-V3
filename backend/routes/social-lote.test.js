import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

// Supabase de mentira: aceita qualquer gravação.
const banco = http.createServer((req, res) => {
  req.resume().on('end', () => { res.writeHead(201, { 'content-type': 'application/json' }); res.end('[]'); });
});
await new Promise((r) => banco.listen(0, '127.0.0.1', r));
process.env.SUPABASE_URL = `http://127.0.0.1:${banco.address().port}`;
process.env.SUPABASE_ANON_KEY = 'anon-de-teste';
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const { default: router } = await import('./social.js');
const { horariosDoLote } = await import('../lote.js');
test.after(() => banco.close());

const FUSOS = ['UTC', 'America/Maceio', 'Asia/Tokyo'];
const emCadaFuso = (fn) => {
  const antes = process.env.TZ;
  try {
    for (const tz of FUSOS) { process.env.TZ = tz; fn(tz); }
  } finally {
    if (antes === undefined) delete process.env.TZ; else process.env.TZ = antes;
  }
};
const confere = (total, config, esperado, now) =>
  emCadaFuso((tz) => assert.deepEqual(horariosDoLote(total, config, now), esperado, tz));

test('horário do lote é o de Maceió, na virada do mês e do ano', () => {
  confere(2, { start_date: '2026-01-31', time_of_day: '18:00' }, ['2026-01-31T21:00:00.000Z', '2026-02-01T21:00:00.000Z']);
  // 23h em Maceió já é o dia seguinte em UTC.
  confere(2, { start_date: '2026-12-31', time_of_day: '23:30' }, ['2027-01-01T02:30:00.000Z', '2027-01-02T02:30:00.000Z']);
});

test('0h é respeitado', () => {
  confere(1, { start_date: '2026-03-01', time_of_day: '00:00' }, ['2026-03-01T03:00:00.000Z']);
  confere(1, { start_date: '2026-03-01', time_of_day: '00:15' }, ['2026-03-01T03:15:00.000Z']);
});

test('data sem hora e sem horário escolhido fica no próprio dia, às 18h', () => {
  confere(1, { start_date: '2026-03-01' }, ['2026-03-01T21:00:00.000Z']);
  confere(1, { start_date: '2026-03-01', time_of_day: '' }, ['2026-03-01T21:00:00.000Z']);
});

test('intervalo menor que um dia e início "agora" contam o dia de Maceió', () => {
  confere(3, { start_date: '2026-02-28', time_of_day: '09:00', interval_hours: 12 },
    ['2026-02-28T12:00:00.000Z', '2026-03-01T00:00:00.000Z', '2026-03-01T12:00:00.000Z']);
  // 01/02 01h em UTC ainda é 31/01 em Maceió.
  confere(1, { time_of_day: '18:00' }, ['2026-01-31T21:00:00.000Z'], new Date('2026-02-01T01:00:00Z'));
  confere(2, null, ['2026-02-01T01:00:00.000Z', '2026-02-02T01:00:00.000Z'], new Date('2026-02-01T01:00:00Z'));
});

test('rota usa o horário de Maceió no lote e não mexe no agendamento individual', async (t) => {
  t.mock.method(fs, 'writeFileSync', () => {}); // nada vai para o arquivo local de posts
  const app = express().use(express.json()).use(router).listen(0, '127.0.0.1');
  await new Promise((r) => app.once('listening', r));
  t.after(() => app.close());
  const enviar = async (body) => (await fetch(`http://127.0.0.1:${app.address().port}/posts`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();

  const lote = await enviar({ bulk_items: [{ url: 'x' }], stagger_config: { start_date: '2026-03-01', time_of_day: '18:00' } });
  assert.equal(lote.posts[0].scheduled_at, '2026-03-01T21:00:00.000Z');

  const um = await enviar({ scheduled_at: '2026-03-01T18:00' });
  assert.equal(um.posts[0].scheduled_at, '2026-03-01T18:00');
});

test('cada intervalo da tela conta a partir do primeiro post, na virada do dia e do mês', () => {
  // 31/01 às 22h de Maceió = 01/02 01h em UTC
  for (const horas of [4, 12, 24, 48, 72]) {
    const primeiro = Date.parse('2026-02-01T01:00:00Z');
    confere(4, { start_date: '2026-01-31', time_of_day: '22:00', interval_hours: horas },
      [0, 1, 2, 3].map((i) => new Date(primeiro + i * horas * 3600000).toISOString()));
  }
});

test('data de início inválida devolve null e a rota responde 400, sem gravar', async (t) => {
  for (const start_date of ['', '2026-02-31', '2026-13-01', 'amanhã']) {
    assert.equal(horariosDoLote(2, { start_date, time_of_day: '18:00' }), null, start_date);
  }
  const gravar = t.mock.method(fs, 'writeFileSync', () => {});
  const app = express().use(express.json()).use(router).listen(0, '127.0.0.1');
  await new Promise((r) => app.once('listening', r));
  t.after(() => app.close());
  const r = await fetch(`http://127.0.0.1:${app.address().port}/posts`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ bulk_items: [{ url: 'x' }], stagger_config: { start_date: '2026-02-31', time_of_day: '18:00' } }),
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Data de início inválida/);
  assert.equal(gravar.mock.callCount(), 0);
});

// deno test --allow-env supabase/functions/email-notify  (Resend simulado: nenhum envio real)
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { consumptionBand, type Db, handleRequest, type Lead, newLeadEmail, originOf, processQueue } from './index.ts';

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: '11111111-1111-1111-1111-111111111111', title: 'Fulana de Teste', city: 'Maceió - AL', source: 'Site - Fatura',
  avg_bill: 450, consumption_kwh: 500, ...over,
});

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function mockResend(status = 200, reply: unknown = { id: 'x' }) {
  const calls: Sent[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return Promise.resolve(new Response(JSON.stringify(reply), { status }));
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

function fakeDb(leads: Lead[], claimed = true) {
  const patches: Record<string, unknown>[] = [];
  const query = (data: unknown) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok) };
    for (const m of ['select', 'in', 'is', 'order', 'eq']) q[m] = () => q;
    return q;
  };
  const db = {
    rpc: () => Promise.resolve({ data: claimed ? leads.map((l) => ({ event: 'lead_novo', entity_id: l.id, batch_id: 'b1', attempts: 1 })) : [], error: null }),
    from: (table: string) =>
      table === 'email_notifications'
        ? { update: (p: Record<string, unknown>) => (patches.push(p), query(null)) }
        : query(leads),
  } as unknown as Db;
  return { db, patches };
}

function env() {
  Deno.env.set('RESEND_API_KEY', 'chave-falsa');
  Deno.env.set('NOTIFY_EMAIL_FROM', 'remetente-falso');
  Deno.env.set('NOTIFY_EMAIL_TO', 'destino-um, destino-dois');
  Deno.env.set('EMAIL_NOTIFY_SECRET', 'segredo-falso');
}

Deno.test('um lead: um envio, com chave de idempotência e destinatários da variável', async () => {
  env();
  const mock = mockResend();
  const { db, patches } = fakeDb([lead()]);
  try {
    assertEquals(await processQueue(db), { sent: 1, failed: 0 });
    assertEquals(mock.calls.length, 1);
    assertEquals(mock.calls[0].headers['Idempotency-Key'], 'lead_novo/b1');
    assertEquals(mock.calls[0].body.to, ['destino-um', 'destino-dois']);
    assertEquals(mock.calls[0].body.subject, 'Novo lead no CRM');
    assert(patches[0].sent_at);
  } finally {
    mock.restore();
  }
});

Deno.test('fila vazia ou já reservada: nenhum envio', async () => {
  env();
  const mock = mockResend();
  try {
    assertEquals(await processQueue(fakeDb([lead()], false).db), { sent: 0, failed: 0 });
    assertEquals(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

Deno.test('rajada vira um só e-mail', () => {
  const e = newLeadEmail([lead(), lead({ id: '2' }), lead({ id: '3' })], 'https://app.exemplo/');
  assertEquals(e.subject, '3 novos leads no CRM');
  assertStringIncludes(e.text, 'https://app.exemplo/crm?negocio=3');
});

Deno.test('LGPD e injeção: nada de texto livre além de nome e cidade só com letras', () => {
  const e = newLeadEmail([lead({
    title: '<script>alert(1)</script>', city: 'Rua X, 10 - fone 82999990000 http://mau.exemplo', source: '"><a href=x>\r\nBcc: alguem',
  })], 'https://app.exemplo');
  const all = e.subject + e.html + e.text;
  for (const bad of ['<script', 'alert', '82999990000', 'mau.exemplo', 'Bcc', 'Rua X']) assert(!all.includes(bad), bad);
  assertStringIncludes(e.text, 'Primeiro nome: não informado');
  assertStringIncludes(e.text, 'Origem: Site');
  assertStringIncludes(newLeadEmail([lead({ title: 'Ana\nBia', city: 'Maceió\nAL' })], 'https://a').text, 'Cidade: não informada');
  assertStringIncludes(newLeadEmail([lead({ title: "D'Ávila Souza" })], 'https://a').html, 'D&#39;Ávila');
  assert(!newLeadEmail([lead()], 'https://a').text.includes('Teste'), 'sobrenome não vai');
});

Deno.test('origem e faixa', () => {
  for (const source of ['Site - Orçamento', 'Site - Manutenção', 'Site - Fatura', 'Site - Consumo']) {
    assertStringIncludes(newLeadEmail([lead({ source })], 'https://a').text, `Origem: ${source}`);
  }
  assertEquals(originOf({ source: null, title: 'Indicação: Beltrano' }), 'Indicação do portal');
  assertEquals(originOf({ source: null, title: 'Beltrano' }), 'Site');
  assertEquals(consumptionBand(lead({ avg_bill: 700 })), 'conta R$ 600 a R$ 1000');
  assertEquals(consumptionBand(lead({ avg_bill: null, consumption_kwh: 5000 })), 'consumo acima de 3000 kWh');
  assertEquals(consumptionBand(lead({ avg_bill: null, consumption_kwh: null })), 'não informado');
});

Deno.test('Resend fora do ar ou chave ausente: erro fixo, sem dado pessoal, fica para nova tentativa', async () => {
  env();
  const mock = mockResend(500, { message: 'destino-um recusado' });
  try {
    const down = fakeDb([lead()]);
    assertEquals(await processQueue(down.db), { sent: 0, failed: 1 });
    assertEquals(down.patches, [{ last_error: 'Resend 500' }]);

    Deno.env.delete('RESEND_API_KEY');
    const noKey = fakeDb([lead()]);
    await processQueue(noKey.db);
    assertEquals(noKey.patches, [{ last_error: 'Configuração de e-mail ausente' }]);
    assertEquals(mock.calls.length, 1);
  } finally {
    mock.restore();
  }
});

Deno.test('409: chave já usada conta como enviado; envio simultâneo tenta depois', async () => {
  env();
  for (const [name, sent] of [['invalid_idempotent_request', true], ['concurrent_idempotent_requests', false]] as const) {
    const mock = mockResend(409, { name });
    const { db, patches } = fakeDb([lead()]);
    try {
      await processQueue(db);
      assertEquals(!!patches[0].sent_at, sent, name);
    } finally {
      mock.restore();
    }
  }
});

Deno.test('chamada sem o segredo é recusada antes de tocar no banco', async () => {
  env();
  const boom = { rpc: () => { throw new Error('não devia chamar'); } } as unknown as Db;
  const post = (h: Record<string, string>) => new Request('http://localhost', { method: 'POST', headers: h });
  assertEquals((await handleRequest(post({}), boom)).status, 401);
  assertEquals((await handleRequest(post({ 'x-email-notify-secret': 'errado' }), boom)).status, 401);
  assertEquals((await handleRequest(new Request('http://localhost'), boom)).status, 405);
  Deno.env.delete('EMAIL_NOTIFY_SECRET');
  assertEquals((await handleRequest(post({ 'x-email-notify-secret': '' }), boom)).status, 401);
  env();
  const res = await handleRequest(post({ 'x-email-notify-secret': 'segredo-falso' }), boom);
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { ok: false, error: 'Erro interno ao processar avisos' });
});

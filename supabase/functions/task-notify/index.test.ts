import { assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('SUPABASE_URL', 'http://localhost');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test');
const { resolveAssignee, planNewTaskNotify, normalizePhone, PLAN_ERROR, claimIsFree, CLAIM_TTL_MS, eventBody, brDate, hasValidTaskNotifySecret, handleRequest } = await import('./index.ts');

const team = [
  { id: 'a', name: 'Arthur Moraes', email: 'arthur@x.com', phone: '5582993236678' },
  { id: 'b', name: 'Anderson Alves', email: 'anderson@x.com', phone: '5582991831476' },
  { id: 'c', name: 'Sem Fone', email: 'semfone@x.com', phone: null },
  { id: 'd', name: 'Fone Ruim', email: 'ruim@x.com', phone: '12345' },
];
const pending = { completed: false, deleted_at: null, notified_at: null };

Deno.test('resolveAssignee: só pelo id gravado; nome livre não casa', () => {
  assertEquals(resolveAssignee({ data: { assignee_id: 'b' } }, team)?.id, 'b');
  // mesmo nome exato ou primeiro nome não devem achar o perfil
  assertEquals(resolveAssignee({ data: {} }, team), undefined);
  assertEquals(resolveAssignee({ data: { assignee_id: 'nao-existe' } }, team), undefined);
});

Deno.test('planNewTaskNotify: com telefone envia; sem telefone, inválido ou sem responsável não envia', () => {
  assertEquals(planNewTaskNotify({ ...pending, data: { assignee_id: 'a' } }, team[0]), 'send');
  assertEquals(planNewTaskNotify({ ...pending, data: { assignee_id: 'c' } }, team[2]), 'no_phone');
  assertEquals(planNewTaskNotify({ ...pending, data: { assignee_id: 'd' } }, team[3]), 'invalid_phone');
  // assignee que não casa com nenhum perfil (sem id)
  assertEquals(planNewTaskNotify({ ...pending, assignee: 'Arthur Moraes', data: {} }, resolveAssignee({ data: {} }, team)), 'unassigned');
});

Deno.test('planNewTaskNotify: já notificada, concluída, excluída ou sem WhatsApp não gera envio nem erro', () => {
  assertEquals(planNewTaskNotify({ ...pending, notified_at: '2026-12-16T00:00:00Z', data: { assignee_id: 'a' } }, team[0]), 'skip');
  assertEquals(planNewTaskNotify({ ...pending, completed: true, data: { assignee_id: 'a' } }, team[0]), 'skip');
  assertEquals(planNewTaskNotify({ ...pending, deleted_at: '2026-12-16', data: { assignee_id: 'a' } }, team[0]), 'skip');
  assertEquals(planNewTaskNotify({ ...pending, data: { assignee_id: 'c', notify_whatsapp: false } }, team[2]), 'skip');
});

Deno.test('claim: só com notified_at vazio e sem envio em andamento (ou claim vencido)', () => {
  const now = Date.parse('2026-12-16T12:00:00Z');
  const fresh = new Date(now - 60_000).toISOString();
  const stale = new Date(now - CLAIM_TTL_MS - 1000).toISOString();
  assertEquals(claimIsFree({ notified_at: null, notify_claimed_at: null }, now), true);
  assertEquals(claimIsFree({ notified_at: null, notify_claimed_at: fresh }, now), false);
  assertEquals(claimIsFree({ notified_at: null, notify_claimed_at: stale }, now), true);
  assertEquals(claimIsFree({ notified_at: '2026-12-16T11:00:00Z', notify_claimed_at: null }, now), false);
});

Deno.test('normalizePhone: aceita com ou sem DDI, rejeita sem DDD', () => {
  assertEquals(normalizePhone('(82) 99323-6678'), '5582993236678');
  assertEquals(normalizePhone('5582993236678'), '5582993236678');
  assertEquals(normalizePhone('12345'), null);
  assertEquals(normalizePhone(null), null);
});

Deno.test('mensagens de erro não trazem telefone nem e-mail', () => {
  for (const msg of Object.values(PLAN_ERROR)) {
    assertEquals(/\d/.test(msg), false, msg);
    assertEquals(msg.includes('@'), false, msg);
  }
});

Deno.test('eventBody: dia inteiro no dia do prazo, virada de mês', () => {
  const ev = eventBody({ title: 'T', deadline: '2026-11-30', priority: 'High', assignee: 'Arthur' } as never, false);
  assertEquals(ev.start, { date: '2026-11-30' });
  assertEquals(ev.end, { date: '2026-12-01' });
  assertEquals(ev.colorId, '11');
  assertEquals(eventBody({ title: 'T', deadline: '2026-11-30' } as never, true).summary, '✅ [Quark OS] T');
});

Deno.test('brDate não desloca o dia', () => {
  assertEquals(brDate('2026-12-01'), '01/12/2026');
  assertEquals(brDate(null), 'Sem prazo');
});

Deno.test('hasValidTaskNotifySecret exige segredo configurado e header exato', () => {
  Deno.env.delete('TASK_NOTIFY_SECRET');
  assertEquals(
    hasValidTaskNotifySecret(new Request('http://localhost', { method: 'POST', headers: { 'x-task-notify-secret': 'abc' } })),
    false,
  );

  Deno.env.set('TASK_NOTIFY_SECRET', 'segredo-super-forte');
  assertEquals(hasValidTaskNotifySecret(new Request('http://localhost', { method: 'POST' })), false);
  assertEquals(
    hasValidTaskNotifySecret(new Request('http://localhost', { method: 'POST', headers: { 'x-task-notify-secret': 'errado' } })),
    false,
  );
  assertEquals(
    hasValidTaskNotifySecret(
      new Request('http://localhost', { method: 'POST', headers: { 'x-task-notify-secret': 'segredo-super-forte' } }),
    ),
    true,
  );
});

Deno.test('handleRequest bloqueia modos automáticos sem x-task-notify-secret e rejeita métodos != POST', async () => {
  Deno.env.set('TASK_NOTIFY_SECRET', 'segredo-super-forte');

  const getRes = await handleRequest(new Request('http://localhost', { method: 'GET' }));
  assertEquals(getRes.status, 405);

  const noSecretDefault = await handleRequest(
    new Request('http://localhost', { method: 'POST', body: '{}' }),
  );
  assertEquals(noSecretDefault.status, 401);

  const noSecretDigest = await handleRequest(
    new Request('http://localhost', { method: 'POST', body: JSON.stringify({ mode: 'digest' }) }),
  );
  assertEquals(noSecretDigest.status, 401);

  const wrongSecret = await handleRequest(
    new Request('http://localhost', {
      method: 'POST',
      headers: { 'x-task-notify-secret': 'invalido' },
      body: JSON.stringify({ mode: 'digest' }),
    }),
  );
  assertEquals(wrongSecret.status, 401);
});

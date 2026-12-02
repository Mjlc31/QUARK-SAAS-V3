import { assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('SUPABASE_URL', 'http://localhost');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test');
const { resolveAssignee, eventBody, brDate } = await import('./index.ts');

const team = [
  { id: 'a', name: 'Arthur Moraes', email: 'arthur@x.com', phone: '5582993236678' },
  { id: 'b', name: 'Anderson Alves', email: 'anderson@x.com', phone: '5582991831476' },
];

Deno.test('resolveAssignee: id, nome exato e primeiro nome', () => {
  assertEquals(resolveAssignee({ assignee: 'x', data: { assignee_id: 'b' } }, team)?.id, 'b');
  assertEquals(resolveAssignee({ assignee: 'Anderson Alves', data: {} }, team)?.id, 'b');
  assertEquals(resolveAssignee({ assignee: 'Arthur Duda', data: {} }, team)?.id, 'a');
  assertEquals(resolveAssignee({ assignee: 'Consultor Quark', data: {} }, team), undefined);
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyConsent, loadTracking, validIds } from './tracking.ts';

const page = () => {
  const scripts: string[] = [];
  const doc = { createElement: () => ({}), head: { appendChild: (s: { src: string }) => scripts.push(s.src) } } as never;
  return { scripts, doc, win: {} as { fbq?: { queue: ArrayLike<unknown>[] } } };
};

// IDs falsos, só para o teste; nenhuma requisição sai daqui
test('sem ID válido nada carrega; com ID carrega uma vez só', () => {
  assert.deepEqual(validIds('', 'abc'), { ga4: '', meta: '' });
  assert.deepEqual(validIds(undefined, undefined), { ga4: '', meta: '' });

  const none = page();
  loadTracking(validIds(), none.win, none.doc);
  assert.deepEqual(none.scripts, []);
  assert.deepEqual(none.win, {});

  const p = page();
  const ids = validIds('G-TESTE0000', '000000000');
  loadTracking(ids, p.win, p.doc);
  loadTracking(ids, p.win, p.doc);
  assert.deepEqual(p.scripts, ['https://www.googletagmanager.com/gtag/js?id=G-TESTE0000', 'https://connect.facebook.net/en_US/fbevents.js']);
  assert.deepEqual(p.win.fbq!.queue.map((a) => Array.from(a).slice(0, 2)), [['set', 'autoConfig'], ['init', '000000000'], ['track', 'PageView']]);

  // quando o fbevents.js assume, os próximos eventos vão para ele, não para a fila
  const fbq = p.win.fbq as unknown as ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue: unknown[] };
  const sent: unknown[][] = [];
  fbq.callMethod = (...args) => sent.push(args);
  fbq('track', 'Lead');
  assert.deepEqual(sent, [['track', 'Lead']]);
  assert.equal(fbq.queue.length, 3);
});

test('recusar depois do aceite para os envios e apaga os cookies de medição', () => {
  const gravados: string[] = [];
  const doc = {
    get cookie() { return '_ga=1; _ga_TESTE=2; _fbp=3; outro=4'; },
    set cookie(v: string) { gravados.push(v); },
  } as never;
  const sent: unknown[][] = [];
  const win = { location: { hostname: 'app.exemplo.com' }, fbq: (...a: unknown[]) => sent.push(a) } as Record<string, unknown> as never;
  applyConsent(false, validIds('G-TESTE0000', '000000000'), win, doc);

  assert.equal((win as Record<string, unknown>)['ga-disable-G-TESTE0000'], true);
  assert.deepEqual(sent, [['consent', 'revoke']]);
  assert.deepEqual([...new Set(gravados.map((c) => c.split('=')[0]))], ['_ga', '_ga_TESTE', '_fbp']);
  assert.ok(gravados.some((c) => c.startsWith('_ga=;') && c.includes('domain=.exemplo.com')));
});

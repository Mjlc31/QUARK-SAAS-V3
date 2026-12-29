// Google Analytics 4 e Meta Pixel. Só são carregados por loadTracking(), chamado depois do aceite.
// IDs vêm das configurações da empresa. Sem ID válido, nada é carregado. Mesma regra do site.

export type TrackingIds = { ga4: string; meta: string };

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  push?: FbqFn;
  queue?: unknown[];
  loaded?: boolean;
  version?: string;
};
type TrackingWindow = { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; fbq?: FbqFn; _fbq?: FbqFn };

/** Só devolve IDs no formato certo; o resto vira vazio e não carrega. */
export function validIds(ga4?: string | null, meta?: string | null): TrackingIds {
  ga4 = ga4 ?? '';
  meta = meta ?? '';
  return {
    ga4: /^G-[A-Z0-9]{4,20}$/.test(ga4.trim()) ? ga4.trim() : '',
    meta: /^\d{5,20}$/.test(meta.trim()) ? meta.trim() : '',
  };
}

let started = false;

/** Carrega a medição configurada. Chamar só depois do aceite. Idempotente. */
export function loadTracking(ids: TrackingIds, win: object = window, doc: Document = document): void {
  if (started || (!ids.ga4 && !ids.meta)) return;
  started = true;
  const w = win as TrackingWindow;
  const appendScript = (src: string) => {
    const script = doc.createElement('script');
    script.async = true;
    script.src = src;
    doc.head.appendChild(script);
  };

  if (ids.ga4) {
    w.dataLayer = w.dataLayer ?? [];
    // gtag.js precisa receber o objeto `arguments`, não um array
    w.gtag = function gtag() {
      w.dataLayer!.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', ids.ga4);
    appendScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ids.ga4)}`);
  }

  if (ids.meta) {
    if (!w.fbq) {
      // como no trecho oficial da Meta: depois que o fbevents.js carrega, ele assume por callMethod
      const fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments as unknown as unknown[]);
        else fbq.queue!.push(arguments);
      } as FbqFn;
      fbq.push = fbq;
      w.fbq = w._fbq = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
    }
    // sem leitura automática de botões e campos dos formulários pelo Pixel
    w.fbq('set', 'autoConfig', false, ids.meta);
    w.fbq('init', ids.meta);
    w.fbq('track', 'PageView');
    appendScript('https://connect.facebook.net/en_US/fbevents.js');
  }
}

const COOKIES_MEDICAO = /^(_ga|_gid|_gat|_fbp|_fbc)/;

/** Apaga os cookies de medição do próprio domínio (e dos domínios acima, quando o navegador deixa). */
function apagarCookies(doc: Document, host: string): void {
  const nomes = doc.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => COOKIES_MEDICAO.test(n));
  const partes = host.split('.');
  const dominios = ['', ...partes.map((_, i) => `; domain=.${partes.slice(i).join('.')}`)];
  for (const nome of nomes) for (const dominio of dominios) doc.cookie = `${nome}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${dominio}`;
}

/** Aplica a escolha na hora, sem recarregar: aceite carrega (ou retoma); recusa para os envios e apaga os cookies. */
export function applyConsent(accepted: boolean, ids: TrackingIds, win: object = window, doc: Document = document): void {
  const w = win as TrackingWindow & Record<string, unknown> & { location?: { hostname: string } };
  if (ids.ga4) w[`ga-disable-${ids.ga4}`] = !accepted; // desligamento oficial do gtag.js
  w.fbq?.('consent', accepted ? 'grant' : 'revoke');
  if (accepted) loadTracking(ids, win, doc);
  else apagarCookies(doc, w.location?.hostname ?? '');
}

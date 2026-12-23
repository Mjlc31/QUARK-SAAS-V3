import { refreshSessionSingleFlight, supabase } from './supabaseClient';

const BACKEND_URL: string = (import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001').replace(/\/+$/, '');

const urlOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Rotas do backend Express que exigem sessão (as /api/public/* são abertas por token). */
export function isProtectedBackendUrl(url: string) {
  let path = url;
  if (/^https?:\/\//i.test(url)) {
    const matchesBackend =
      url === BACKEND_URL ||
      url.startsWith(`${BACKEND_URL}/`) ||
      url.startsWith(`${BACKEND_URL}?`);
    const matchesWindowOrigin =
      typeof window !== 'undefined' && url.startsWith(`${window.location.origin}/`);
    if (!matchesBackend && !matchesWindowOrigin) return false;
    try {
      path = new URL(url).pathname;
    } catch {
      return false;
    }
  }
  if (!path.startsWith('/api/') && !path.startsWith('/agent/')) return false;
  return !path.startsWith('/api/public/') && !path.startsWith('/api/img');
}

async function getFreshAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const sess = data.session;
  if (!sess?.access_token) return null;

  const expiresAtMs = (sess.expires_at ?? 0) * 1000;
  if (expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000) {
    return (await refreshSessionSingleFlight()) ?? sess.access_token;
  }
  return sess.access_token;
}

// shortcut: intercepta o fetch global em vez de trocar ~60 chamadas espalhadas;
// substituir por um apiFetch() quando as chamadas ao backend forem consolidadas num service.
export function installAuthFetch() {
  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isProtectedBackendUrl(urlOf(input))) return nativeFetch(input, init);

    let retryInput: RequestInfo | URL = input;
    if (input instanceof Request) {
      try {
        retryInput = input.clone();
      } catch (_) {}
    }

    const token = await getFreshAccessToken();
    if (!token) return nativeFetch(input, init);

    // Sobrescreve inclusive o "Bearer <anon key>" que algumas telas ainda mandam
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('Authorization', `Bearer ${token}`);
    const res = await nativeFetch(input, { ...init, headers });

    if (res.status === 401) {
      const freshToken = await refreshSessionSingleFlight();
      if (freshToken && freshToken !== token) {
        headers.set('Authorization', `Bearer ${freshToken}`);
        return nativeFetch(retryInput, { ...init, headers });
      }
    }

    return res;
  };
}

import { createClient } from '@supabase/supabase-js';

// --- CONFIGURAÇÃO DO SUPABASE ---
const envUrl = import.meta.env?.VITE_SUPABASE_URL;
const envKey = import.meta.env?.VITE_SUPABASE_ANON_KEY;

const FALLBACK_URL = 'https://sumydaewtszecrvdgoku.supabase.co';
const FALLBACK_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN1bXlkYWV3dHN6ZWNydmRnb2t1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg4NDgxNTQsImV4cCI6MjA4NDQyNDE1NH0.2eP2iBsyq6q-zuhaL0zVFgjSmxkJgfZC8qbx5Q9QTso';

const isValidSupabaseKey = (k?: string) => {
  const trimmed = typeof k === 'string' ? k.trim() : '';
  return trimmed.startsWith('eyJ') || trimmed.startsWith('sb_publishable_');
};
export const finalUrl = (envUrl && envUrl.trim().length > 5) ? envUrl.trim() : FALLBACK_URL;
export const finalKey = isValidSupabaseKey(envKey) ? envKey!.trim() : FALLBACK_KEY;

// Detect localStorage availability (some mobile browsers in private mode block it)
const isLocalStorageAvailable = (() => {
  try {
    const key = '__supabase_test__';
    localStorage.setItem(key, 'ok');
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
})();

// In-memory fallback storage for when localStorage is unavailable
const memoryStorage: Record<string, string> = {};
export const safeStorage = {
  getItem: (key: string) => {
    if (isLocalStorageAvailable) return localStorage.getItem(key);
    return memoryStorage[key] ?? null;
  },
  setItem: (key: string, value: string) => {
    if (isLocalStorageAvailable) localStorage.setItem(key, value);
    memoryStorage[key] = value;
  },
  removeItem: (key: string) => {
    if (isLocalStorageAvailable) localStorage.removeItem(key);
    delete memoryStorage[key];
  },
};

// Diagnostic Logging
const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
console.log(
  `%c⚡ SUPABASE: ${finalUrl === FALLBACK_URL ? 'Fallback' : 'Env'} | ${isMobile ? '📱 Mobile' : '🖥️ Desktop'} | Storage: ${isLocalStorageAvailable ? '✅' : '⚠️ Memory'}`,
  'background: #84cc16; color: black; padding: 2px 6px; border-radius: 4px; font-weight: bold;'
);

// Mutex em memória por chave de lock: evita deadlock do navigator.locks em SPA/Vite
// e serializa refreshes concorrentes para não disparar Refresh Token Reuse Detection.
const lockQueues = new Map<string, Promise<unknown>>();
const inMemoryLock = async <R>(name: string, acquireTimeout: number, fn: () => Promise<R>): Promise<R> => {
  const prev = lockQueues.get(name) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  lockQueues.set(name, current);

  try {
    const waitMs = acquireTimeout > 0 ? acquireTimeout : 10_000;
    await Promise.race([
      prev.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
    ]);
    return await fn();
  } finally {
    release();
    if (lockQueues.get(name) === current) {
      lockQueues.delete(name);
    }
  }
};

let inflightRefresh: Promise<string | null> | null = null;

/** Renova o JWT em voo único (single-flight) para evitar múltiplas chamadas simultâneas ao /auth/v1/token. */
export async function refreshSessionSingleFlight(): Promise<string | null> {
  if (!inflightRefresh) {
    inflightRefresh = (async () => {
      try {
        const { data, error } = await supabase.auth.refreshSession();
        if (error || !data.session?.access_token) return null;
        return data.session.access_token;
      } catch {
        return null;
      } finally {
        inflightRefresh = null;
      }
    })();
  }
  return inflightRefresh;
}

function clearCorruptedAuthStorage(notifyExpired: boolean) {
  try {
    safeStorage.removeItem('quark-auth-token');
    safeStorage.removeItem('sb-sumydaewtszecrvdgoku-auth-token');
  } catch (_) {}
  if (notifyExpired && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('quark:auth-expired'));
  }
}

/**
 * Fetch resiliente para sessões expiradas/corrompidas:
 * - Em JWT expirado (401/PGRST301), renova a sessão uma única vez e refaz a requisição (inclusive escritas/RPCs).
 * - Se o refresh token falhar em definitivo, limpa os tokens corrompidos e notifica via "quark:auth-expired".
 */
const authRecoveryFetch: typeof fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const isAuthEndpoint = urlStr.includes('/auth/v1/');
  let retryInput: RequestInfo | URL = input;
  if (input instanceof Request) {
    try {
      retryInput = input.clone();
    } catch (_) {}
  }

  const res = await fetch(input, init);
  if (res.status !== 401 && res.status !== 400) return res;

  try {
    const text = await res.clone().text();
    const isJwtExpired = text.includes('JWT expired') || text.includes('PGRST301');
    const isPermanentTokenFailure =
      text.includes('Refresh Token Not Found') ||
      text.includes('invalid_grant') ||
      text.includes('invalid JWT');

    if (!isJwtExpired && !isPermanentTokenFailure) return res;

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const authHeader = headers.get('Authorization') || '';
    const hadUserToken = Boolean(authHeader && !authHeader.endsWith(finalKey));
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const isWriteOp = method !== 'GET' && method !== 'HEAD';

    console.warn('⚠️ [Supabase] Sessão expirada ou token inválido detectado.');

    if (isPermanentTokenFailure) {
      clearCorruptedAuthStorage(hadUserToken || isAuthEndpoint);
    } else if (!isAuthEndpoint && hadUserToken) {
      // JWT expirou (1h): tenta refresh em voo único e reenvia a requisição com o novo token
      const freshToken = await refreshSessionSingleFlight();
      if (freshToken) {
        headers.set('Authorization', `Bearer ${freshToken}`);
        return fetch(retryInput, { ...init, headers });
      }
      clearCorruptedAuthStorage(true);
    }

    // Só reexecuta como anon em leituras públicas; em escritas ou RPCs privadas
    // propaga o 401 para o editor renovar a sessão ou abrir reautenticação.
    if (!isAuthEndpoint && !isWriteOp && !hadUserToken) {
      headers.set('apikey', finalKey);
      headers.set('Authorization', `Bearer ${finalKey}`);
      return fetch(retryInput, { ...init, headers });
    }
  } catch (_) {}

  return res;
};

export const supabase = createClient(finalUrl, finalKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: safeStorage,
    flowType: 'implicit',
    storageKey: 'quark-auth-token',
    lock: inMemoryLock,
  },
  global: {
    fetch: authRecoveryFetch,
  },
});

/** Cliente puro sem autenticação de usuário (sempre anônimo e imune a tokens corrompidos) */
export const supabaseAnon = createClient(finalUrl, finalKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

if (typeof window !== 'undefined') {
  (window as any).supabase = supabase;
  (window as any).supabaseAnon = supabaseAnon;
}
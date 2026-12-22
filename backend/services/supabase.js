import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load env with same precedence as server.js: root .env first, backend/.env overrides
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

export const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://sumydaewtszecrvdgoku.supabase.co';

// Nunca usar prefixo VITE_ para a service role: o Vite embutiria a chave no bundle público.
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
export const SUPABASE_ANON_KEY = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_KEY ||
  ''
).trim();
const IS_TEST_ENV =
  Boolean(process.env.NODE_TEST_CONTEXT) ||
  process.env.NODE_ENV === 'test' ||
  process.execArgv.some((arg) => arg === '--test' || arg.startsWith('--test-'));

export const hasServiceRoleKey = Boolean(SUPABASE_SERVICE_ROLE_KEY);

if (!hasServiceRoleKey) {
  console.warn('⚠️  SUPABASE_SERVICE_ROLE_KEY ausente: backend rodando com a anon key, a RLS vai bloquear leituras e escritas.');
}
if (!SUPABASE_ANON_KEY) {
  console.warn('⚠️  SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY ausente: middleware de auth e supabaseAs() ficarão indisponíveis.');
}

const EFFECTIVE_KEY = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY || (IS_TEST_ENV ? 'test-supabase-key' : undefined);

export const supabase = createClient(SUPABASE_URL, EFFECTIVE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

export default supabase;

/** Cliente com o JWT do usuário: a RLS e o auth.uid() valem como no frontend (não depende da service role). */
export const supabaseAs = (token) => {
  if (!SUPABASE_ANON_KEY) {
    throw new Error('SUPABASE_ANON_KEY ausente para criar cliente autenticado por usuário.');
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

/** Verifica conectividade real com o Supabase (timeout curto para health/status). */
export async function checkSupabaseHealth(timeoutMs = 3000) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { error } = await supabase
      .from('opportunities')
      .select('id', { head: true, count: 'exact' })
      .limit(1)
      .abortSignal(controller.signal);

    return {
      connected: !error,
      latencyMs: Date.now() - start,
      hasServiceRole: hasServiceRoleKey,
      ...(error ? { error: error.message } : {}),
    };
  } catch (err) {
    return {
      connected: false,
      latencyMs: Date.now() - start,
      hasServiceRole: hasServiceRoleKey,
      error: err?.message || 'Supabase unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

// Notificações de tarefas: WhatsApp (Evolution API) + Google Agenda (service account).
// Chamada sem corpo pelo trigger/pg_cron: processa o que estiver pendente (idempotente, com "claim" atômico).
// { mode: 'digest' }: resumo diário por pessoa (uma vez por dia). { resend: id }: reenvio manual, só equipe.
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const TZ = 'America/Sao_Paulo';
const DEFAULT_CALENDAR = Deno.env.get('GOOGLE_CALENDAR_DEFAULT_ID') || 'arthurmoraesp12@gmail.com';

type Profile = { id: string; name: string | null; email: string | null; phone: string | null };
type TaskRow = {
  id: string; title: string; assignee: string | null; deadline: string | null; priority: string | null;
  completed: boolean; deleted_at: string | null; created_at: string; data: Record<string, unknown>;
  notified_at: string | null; notify_claimed_at: string | null;
  calendar_id: string | null; calendar_event_id: string | null; calendar_state: string | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const brDate = (day: string | null) => (day ? day.slice(0, 10).split('-').reverse().join('/') : 'Sem prazo');
const firstName = (s: string | null) => (s || '').trim().split(/\s+/)[0].toLowerCase();

/** Responsável: só pelo id gravado em data.assignee_id. O nome livre (assignee) nunca é usado para achar o perfil. */
export function resolveAssignee(task: Pick<TaskRow, 'data'>, team: Profile[]): Profile | undefined {
  const id = task.data?.assignee_id;
  if (typeof id !== 'string' || !id) return undefined;
  return team.find((p) => p.id === id);
}

/** Telefone só com dígitos e DDI 55 quando faltar; null se não tiver DDD + número. */
export function normalizePhone(phone: string | null | undefined): string | null {
  let number = (phone || '').replace(/\D/g, '');
  if (number.length === 10 || number.length === 11) number = `55${number}`;
  return number.length === 12 || number.length === 13 ? number : null;
}

export type NotifyPlan = 'skip' | 'send' | 'unassigned' | 'no_phone' | 'invalid_phone';

/** Decide, sem efeito, o que fazer com uma tarefa nova. Só 'send' leva a marcar notified_at, e só após envio real. */
export function planNewTaskNotify(t: Pick<TaskRow, 'completed' | 'deleted_at' | 'data' | 'notified_at'>, who?: Profile): NotifyPlan {
  if (t.notified_at || t.deleted_at || t.completed) return 'skip';
  if (t.data?.notify_whatsapp === false) return 'skip';
  if (!who) return 'unassigned';
  if (!who.phone) return 'no_phone';
  if (!normalizePhone(who.phone)) return 'invalid_phone';
  return 'send';
}

/** Texto gravado em notify_error. Nunca inclui telefone, e-mail nem corpo de resposta de terceiros. */
export const PLAN_ERROR: Record<Exclude<NotifyPlan, 'skip' | 'send'>, string> = {
  unassigned: 'Responsável não identificado',
  no_phone: 'Responsável sem telefone no perfil',
  invalid_phone: 'Telefone do responsável inválido',
};

const priorityLabel = (p: string | null) => (p === 'High' ? '🔴 URGENTE' : p === 'Medium' ? '🟡 Atenção' : '🟢 Informativo');

// ─── WhatsApp ─────────────────────────────────────────────────────────────
async function sendWhatsApp(phone: string, text: string) {
  const base = Deno.env.get('EVOLUTION_API_URL');
  if (!base) throw new Error('EVOLUTION_API_URL não configurada');
  const number = normalizePhone(phone);
  if (!number) throw new Error('telefone inválido');
  const res = await fetch(`${base.replace(/\/+$/, '')}/message/sendText/${Deno.env.get('EVOLUTION_INSTANCE') || 'quark'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: Deno.env.get('EVOLUTION_API_KEY') || '' },
    body: JSON.stringify({ number, text }),
  });
  // corpo da resposta não entra no erro: pode ecoar o número
  if (!res.ok) throw Object.assign(new Error(`Evolution ${res.status}`), { status: res.status });
}

const newTaskMessage = (t: TaskRow, who: Profile) =>
  `*Olá, ${(who.name || '').split(' ')[0]}!*\n\nNova tarefa no Quark OS:\n\n*${priorityLabel(t.priority)}: ${t.title}*\nPrazo: ${brDate(t.deadline)}`;

// ─── Google Agenda ────────────────────────────────────────────────────────
let cachedToken: { value: string; exp: number } | null = null;
const b64url = (data: Uint8Array | string) =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...data)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function googleToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value;
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON não configurada');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar.events',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google token ${res.status}: ${body.error_description || body.error}`);
  cachedToken = { value: body.access_token, exp: Date.now() + body.expires_in * 1000 };
  return cachedToken.value;
}

export async function gcal(method: string, calendarId: string, path = '', body?: unknown) {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${path}`, {
    method,
    headers: { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (method === 'DELETE' && (res.status === 404 || res.status === 410)) return null; // já removido
  if (!res.ok) throw Object.assign(new Error(`Google Agenda ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: res.status });
  return res.status === 204 ? null : res.json();
}

export function eventBody(t: TaskRow, done: boolean, who?: Profile) {
  const day = (t.deadline || today()).slice(0, 10);
  const end = new Date(`${day}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return {
    summary: `${done ? '✅ ' : ''}[Quark OS] ${t.title}`,
    description: `Responsável: ${who?.name || t.assignee || '—'}\nPrioridade: ${priorityLabel(t.priority)}\nGerado pelo Quark SaaS.`,
    start: { date: day },
    end: { date: end.toISOString().slice(0, 10) },
    colorId: done ? '8' : t.priority === 'High' ? '11' : t.priority === 'Medium' ? '5' : '10',
    // evento de dia inteiro começa 00:00: 15h antes = 9h da véspera
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 * 60 }] },
  };
}

const desiredState = (t: TaskRow) => (t.deleted_at ? 'deleted' : t.completed ? 'done' : 'open');

async function syncCalendar(t: TaskRow, who?: Profile) {
  const want = desiredState(t);
  if (want === t.calendar_state) return;
  // claim: só quem trocar o estado antigo pelo novo segue (evita evento duplicado com trigger + cron simultâneos)
  const claim = sb.from('tasks').update({ calendar_state: want }).eq('id', t.id);
  const { data: claimed } = await (t.calendar_state === null ? claim.is('calendar_state', null) : claim.eq('calendar_state', t.calendar_state)).select('id');
  if (!claimed?.length) return;

  try {
    if (want === 'deleted') {
      if (t.calendar_event_id) await gcal('DELETE', t.calendar_id || DEFAULT_CALENDAR, `/${t.calendar_event_id}`);
      return;
    }
    if (t.calendar_event_id) {
      await gcal('PATCH', t.calendar_id || DEFAULT_CALENDAR, `/${t.calendar_event_id}`, eventBody(t, want === 'done', who));
      return;
    }
    // agenda do responsável; se não estiver compartilhada com a service account, cai na agenda padrão
    let calendarId = who?.email || DEFAULT_CALENDAR;
    let ev;
    try {
      ev = await gcal('POST', calendarId, '', eventBody(t, want === 'done', who));
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (calendarId === DEFAULT_CALENDAR || (status !== 403 && status !== 404)) throw err;
      calendarId = DEFAULT_CALENDAR;
      ev = await gcal('POST', calendarId, '', eventBody(t, want === 'done', who));
    }
    await sb.from('tasks').update({ calendar_id: calendarId, calendar_event_id: ev.id }).eq('id', t.id);
  } catch (err) {
    // texto fixo: o erro original da Google pode trazer e-mail de convidado
    await sb.from('tasks').update({ calendar_state: t.calendar_state, notify_error: 'Falha ao sincronizar a Google Agenda' }).eq('id', t.id);
    console.error('[calendar]', t.id, (err as { status?: number }).status ?? 'erro');
  }
}

/** Claim só segue se ninguém tem um envio em andamento (validade de 5 min; claim vencido é retomado pelo cron). */
export const CLAIM_TTL_MS = 5 * 60_000;
export function claimIsFree(t: Pick<TaskRow, 'notified_at' | 'notify_claimed_at'>, nowMs: number): boolean {
  if (t.notified_at) return false;
  if (!t.notify_claimed_at) return true;
  return nowMs - Date.parse(t.notify_claimed_at) > CLAIM_TTL_MS;
}

async function notifyNew(t: TaskRow, who?: Profile) {
  const plan = planNewTaskNotify(t, who);
  if (plan === 'skip') return;
  if (plan !== 'send') {
    // sem envio: notified_at fica vazio, para a tela mostrar "não notificada" e o cron tentar de novo na janela de 6h
    await sb.from('tasks').update({ notify_error: PLAN_ERROR[plan] }).eq('id', t.id);
    return;
  }
  // claim em coluna própria: evita duplicar entre trigger e cron sem marcar notified_at antes do envio
  const now = Date.now();
  const { data: claimed } = await sb.from('tasks').update({ notify_claimed_at: new Date(now).toISOString() })
    .eq('id', t.id).is('notified_at', null)
    .or(`notify_claimed_at.is.null,notify_claimed_at.lt.${new Date(now - CLAIM_TTL_MS).toISOString()}`)
    .select('id');
  if (!claimed?.length) return;
  try {
    await sendWhatsApp(who!.phone!, newTaskMessage(t, who!));
    // só aqui a tarefa vira "notificada"
    await sb.from('tasks').update({ notified_at: new Date().toISOString(), notify_claimed_at: null, notify_error: null }).eq('id', t.id);
  } catch (err) {
    // falhou: solta o claim para o cron tentar de novo; notified_at continua vazio
    await sb.from('tasks').update({ notify_claimed_at: null, notify_error: 'Falha no envio do WhatsApp' }).eq('id', t.id);
    console.error('[whatsapp]', t.id, (err as { status?: number }).status ?? 'erro');
  }
}

const TASK_COLS = 'id, title, assignee, deadline, priority, completed, deleted_at, created_at, data, notified_at, notify_claimed_at, calendar_id, calendar_event_id, calendar_state';

async function loadTeam(): Promise<Profile[]> {
  const { data, error } = await sb.from('profiles').select('id, name, email, phone').neq('role', 'client');
  if (error) throw error;
  return data ?? [];
}

async function processPending() {
  const team = await loadTeam();
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const { data, error } = await sb.from('tasks').select(TASK_COLS)
    .or(`and(notified_at.is.null,created_at.gte.${since}),calendar_state.is.null,updated_at.gte.${since}`)
    .limit(100);
  if (error) throw error;
  let n = 0;
  for (const t of (data ?? []) as TaskRow[]) {
    const who = resolveAssignee(t, team);
    if (!t.notified_at && t.created_at >= since) await notifyNew(t, who);
    await syncCalendar(t, who);
    n++;
  }
  return n;
}

async function digest() {
  const day = today();
  const { data: first } = await sb.from('task_digest_log').upsert({ day }, { onConflict: 'day', ignoreDuplicates: true }).select('day');
  if (!first?.length) return { skipped: 'já enviado hoje' };

  const team = await loadTeam();
  const { data, error } = await sb.from('tasks').select(TASK_COLS)
    .is('deleted_at', null).eq('completed', false).lte('deadline', day).order('deadline');
  if (error) throw error;

  const sent: string[] = [];
  for (const who of team.filter((p) => p.phone)) {
    const mine = ((data ?? []) as TaskRow[]).filter((t) => resolveAssignee(t, team)?.id === who.id);
    if (!mine.length) continue;
    const lines = mine.map((t) => `${t.deadline && t.deadline < day ? '⏰ atrasada' : '📌 hoje'} · ${t.title}`);
    await sendWhatsApp(who.phone!, `*Bom dia, ${(who.name || '').split(' ')[0]}!* ☀️\n\nSuas tarefas no Quark OS:\n\n${lines.join('\n')}`)
      .then(() => sent.push(who.id))
      .catch((err) => console.error('[digest]', who.id, err));
  }
  return { sent: sent.length };
}

async function resend(req: Request, id: string) {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  const { data: auth } = token ? await sb.auth.getUser(token) : { data: { user: null } };
  if (!auth.user) return json({ ok: false, error: 'Não autenticado' }, 401);
  const { data: me } = await sb.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
  if (!me || me.role === 'client') return json({ ok: false, error: 'Acesso restrito à equipe' }, 403);

  const { data: t } = await sb.from('tasks').select(TASK_COLS).eq('id', id).maybeSingle();
  if (!t) return json({ ok: false, error: 'Tarefa não encontrada' }, 404);
  const who = resolveAssignee(t as TaskRow, await loadTeam());
  if (!who) return json({ ok: false, error: PLAN_ERROR.unassigned }, 422);
  if (!who.phone) return json({ ok: false, error: PLAN_ERROR.no_phone }, 422);
  if (!normalizePhone(who.phone)) return json({ ok: false, error: PLAN_ERROR.invalid_phone }, 422);
  try {
    await sendWhatsApp(who.phone, newTaskMessage(t as TaskRow, who));
    await sb.from('tasks').update({ notify_error: null }).eq('id', id);
    return json({ ok: true, whatsappSent: true });
  } catch (err) {
    console.error('[resend]', id, err);
    return json({ ok: false, error: 'Falha ao enviar notificação via WhatsApp' }, 502);
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function hasValidTaskNotifySecret(req: Request): boolean {
  const expected = Deno.env.get('TASK_NOTIFY_SECRET');
  if (!expected) return false;
  const provided = req.headers.get('x-task-notify-secret') || '';
  if (!provided) return false;
  return constantTimeEqual(provided, expected);
}

export async function handleRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método não permitido' }, 405);
  try {
    const rawBody = await req.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    if (typeof body.resend === 'string') return await resend(req, body.resend);
    if (!hasValidTaskNotifySecret(req)) {
      return json({ ok: false, error: 'Não autorizado' }, 401);
    }
    if (body.mode === 'digest') return json({ ok: true, ...(await digest()) });
    return json({ ok: true, processed: await processPending() });
  } catch (err) {
    console.error('[task-notify]', err);
    return json({ ok: false, error: 'Erro interno ao processar notificações' }, 500);
  }
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}

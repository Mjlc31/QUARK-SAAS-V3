// Avisos por e-mail para a equipe (Resend). Chamada só pelo banco (gatilho + pg_cron).
// A fila email_notifications guarda só evento + id; o conteúdo é lido na hora do envio.
// Novo evento (fase 2): um montador em BUILDERS e um gatilho que enfileire o mesmo nome.
import { createClient } from 'npm:@supabase/supabase-js@2';

export type Row = { id: string; event: string; entity_id: string; batch_id: string; attempts: number };
export type Lead = {
  id: string; title: string | null; city: string | null; source: string | null;
  amount: number | null; avg_bill: number | null; consumption_kwh: number | null;
  siteDetails?: string; // sem origem: texto do formulário do site, guardado na tabela leads
};
export type Email = { subject: string; html: string; text: string };

// Origem vem de formulário público: só valores conhecidos vão para o e-mail.
const SOURCES = ['Site - Orçamento', 'Site - Manutenção', 'Site - Fatura', 'Site - Consumo', 'Simulador', 'Captura', 'Anamnese', 'Bio', 'Indicação', 'Instagram', 'Google', 'WhatsApp', 'Site'];

// Dois formatos de lead: com origem gravada, ou sem origem (formulário antigo do site, que só deixa o histórico).
export function originOf(l: Pick<Lead, 'source' | 'title' | 'siteDetails'>): string {
  if (l.source) return SOURCES.includes(l.source) ? l.source : 'Site';
  const d = l.siteDetails ?? '';
  // o WizardForm antigo usa o cabeçalho de orçamento também no pedido de manutenção: o serviço manda
  if (d.startsWith('Lead cadastrado via Landing Page')) {
    const [header, service = ''] = d.split('\n'); // só as duas primeiras linhas: o resto é texto livre
    return header.includes('(Manutenção)') || service.startsWith('Serviço: Manutenção') ? 'Site - Manutenção' : 'Site - Orçamento';
  }
  return l.title?.startsWith('Indicação:') ? 'Indicação do portal' : 'Site';
}

// Nome e cidade são texto livre: aceita só letras, para não levar telefone, e-mail nem link para a caixa de entrada.
const lettersOnly = (s: string, max: number) => (/^[\p{L}\p{M} '’-]+$/u.test(s) ? s.slice(0, max) : '');

export const firstName = (title: string | null) => {
  const t = (title || '').trim();
  return t === 'Não informado' ? '' : lettersOnly(t.split(/\s+/)[0], 30);
};
export const cityOf = (city: string | null) => {
  const c = (city || '').trim();
  return c === 'Não informado' ? '' : lettersOnly(c, 60);
};

const band = (n: number, limits: number[], fmt: (v: number) => string) => {
  const i = limits.findIndex((l) => n <= l);
  if (i === 0) return `até ${fmt(limits[0])}`;
  if (i < 0) return `acima de ${fmt(limits[limits.length - 1])}`;
  return `${fmt(limits[i - 1])} a ${fmt(limits[i])}`;
};

export function consumptionBand(l: Pick<Lead, 'avg_bill' | 'amount' | 'consumption_kwh' | 'source'>): string {
  // sem origem, o formulário do site grava o valor da conta em amount (com origem, amount é o valor do negócio)
  const bill = Number(l.avg_bill || (l.source ? 0 : l.amount) || 0);
  if (bill > 0) return `conta ${band(bill, [300, 600, 1000, 3000], (v) => `R$ ${v}`)}`;
  const kwh = Number(l.consumption_kwh || 0);
  if (kwh > 0) return `consumo ${band(kwh, [300, 600, 1000, 3000], (v) => `${v} kWh`)}`;
  return 'não informado';
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function newLeadEmail(leads: Lead[], appUrl: string): Email {
  const base = appUrl.replace(/\/+$/, '');
  const items = leads.map((l) => ({
    fields: [
      ['Origem', originOf(l)],
      ['Primeiro nome', firstName(l.title) || 'não informado'],
      ['Cidade', cityOf(l.city) || 'não informada'],
      ['Faixa', consumptionBand(l)],
    ],
    link: `${base}/crm?negocio=${encodeURIComponent(l.id)}`,
  }));
  // assunto sem nenhum texto vindo de formulário
  const subject = leads.length === 1 ? 'Novo lead no CRM' : `${leads.length} novos leads no CRM`;
  const html = `<h2>${subject}</h2>` + items.map((i) =>
    `<p>${i.fields.map(([k, v]) => `<b>${k}:</b> ${escapeHtml(v)}`).join('<br>')}<br><a href="${escapeHtml(i.link)}">Abrir no CRM</a></p>`,
  ).join('<hr>');
  const text = items.map((i) => [...i.fields.map(([k, v]) => `${k}: ${v}`), `Abrir no CRM: ${i.link}`].join('\n')).join('\n\n');
  return { subject, html, text };
}

export type Db = ReturnType<typeof createClient>;

/** Monta o e-mail de um lote; null quando não há mais o que avisar (ex.: negócio excluído). */
const BUILDERS: Record<string, (db: Db, ids: string[], appUrl: string) => Promise<Email | null>> = {
  async lead_novo(db, ids, appUrl) {
    const { data, error } = await db.from('opportunities')
      .select('id, title, city, source, amount, avg_bill, consumption_kwh')
      .in('id', ids).is('deleted_at', null).order('created_at').order('id');
    if (error) throw new Error('leitura');
    const leads = (data ?? []) as Lead[];
    if (!leads.length) return null;
    const noSource = leads.filter((l) => !l.source).map((l) => l.id);
    if (noSource.length) {
      const { data: site, error: siteError } = await db.from('leads').select('id, data').in('id', noSource);
      if (siteError) throw new Error('leitura');
      for (const s of (site ?? []) as { id: string; data: { history?: { details?: string }[] } | null }[]) {
        const lead = leads.find((l) => l.id === s.id);
        if (lead) lead.siteDetails = String(s.data?.history?.[0]?.details ?? '');
      }
    }
    return newLeadEmail(leads, appUrl);
  },
};

/** Envia pela API do Resend. O erro leva só o status: o corpo da resposta pode ecoar endereços. */
async function sendResend(email: Email, key: string): Promise<void> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('NOTIFY_EMAIL_FROM');
  const to = (Deno.env.get('NOTIFY_EMAIL_TO') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!apiKey || !from || !to.length) throw new Error('Configuração de e-mail ausente');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from, to, ...email }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return;
  const body = await res.json().catch(() => null);
  // mesma chave com conteúdo diferente: o lote já tinha sido aceito (ex.: o registro do envio falhou)
  if (res.status === 409 && body?.name === 'invalid_idempotent_request') return;
  throw new Error(`Resend ${res.status}`);
}

export async function processQueue(db: Db): Promise<{ sent: number; failed: number }> {
  const { data, error } = await db.rpc('claim_email_batch');
  if (error) throw new Error('claim');
  const rows = (data ?? []) as Row[];
  if (!rows.length) return { sent: 0, failed: 0 };
  const { batch_id, event } = rows[0];
  const finish = async (patch: Record<string, unknown>) => {
    const { error } = await db.from('email_notifications').update(patch as never).eq('batch_id', batch_id).is('sent_at', null);
    if (error) throw new Error('registro');
  };
  try {
    const build = BUILDERS[event];
    if (!build) throw new Error('Evento sem montador');
    const email = await build(db, rows.map((r) => r.entity_id), Deno.env.get('APP_URL') || 'https://quark-saas-v4.vercel.app');
    if (email) await sendResend(email, `${event}/${batch_id}`);
    await finish({ sent_at: new Date().toISOString(), last_error: email ? null : 'Registro excluído antes do envio' });
    return { sent: email ? rows.length : 0, failed: 0 };
  } catch (err) {
    const message = (err as Error).message;
    const safe = /^(Resend \d{3}|Configuração de e-mail ausente|Evento sem montador)$/.test(message) ? message : 'Falha no envio do e-mail';
    await finish({ last_error: safe });
    console.error('[email-notify]', batch_id, safe);
    return { sent: 0, failed: rows.length };
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Sem CORS: navegador não chama esta função. O corpo da requisição é ignorado.
export async function handleRequest(req: Request, db?: Db): Promise<Response> {
  if (req.method !== 'POST') return json({ ok: false, error: 'Método não permitido' }, 405);
  const expected = Deno.env.get('EMAIL_NOTIFY_SECRET');
  if (!expected || !constantTimeEqual(req.headers.get('x-email-notify-secret') || '', expected)) {
    return json({ ok: false, error: 'Não autorizado' }, 401);
  }
  try {
    const client = db ?? createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    return json({ ok: true, ...(await processQueue(client)) });
  } catch (err) {
    console.error('[email-notify]', (err as Error).message);
    return json({ ok: false, error: 'Erro interno ao processar avisos' }, 500);
  }
}

if (import.meta.main) {
  Deno.serve((req) => handleRequest(req));
}

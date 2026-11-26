"use client";

import { getLiveCache, setLiveCache } from "./live";
import { supabase } from "./supabase/client";
import type { Proposal } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Leva o valor do orçamento salvo para a oportunidade no CRM.
 * Se outro orçamento da mesma oportunidade já foi aceito, ele manda no valor e este não sobrescreve.
 */
export async function syncOpportunityAmount(p: Pick<Proposal, "id" | "lead_id" | "status" | "final_price"> & { opportunity_id?: string | null }) {
  const oppId = p.opportunity_id || p.lead_id;
  if (!oppId || !UUID_RE.test(oppId) || !(Number(p.final_price) > 0)) return;
  const sb = supabase();
  if (p.status !== "aceita") {
    const { data: accepted } = await sb.from("proposals").select("*").eq("lead_id", oppId).eq("status", "aceita").limit(1);
    if (accepted?.some((a: any) => a.id !== p.id && !a.deleted_at)) return;
  }
  const { error } = await sb.from("opportunities").update({ amount: Number(p.final_price), updated_at: new Date().toISOString() }).eq("id", oppId);
  if (error) console.warn("[syncOpportunityAmount] CRM não atualizado:", error.message);
}

const LEGACY_CACHE = "quark_proposals_cache";
const RESCUE_FIELDS = ["title", "inputs", "power_kwp", "monthly_generation", "direct_cost", "commission_value", "tax_value", "profit_value", "final_price"] as const;

/**
 * O cliente antigo gravava a edição primeiro no navegador e escondia a falha no banco.
 * Leva para o banco as edições presas nesse cache que são mais novas que o banco; depois apaga o cache.
 */
export async function rescueLocalProposalEdits(): Promise<number> {
  let cached: any[];
  try {
    cached = JSON.parse(localStorage.getItem(LEGACY_CACHE) || "null");
  } catch {
    cached = [];
  }
  if (!Array.isArray(cached)) return 0;
  const sb = supabase();
  const candidates = cached.filter((c) => c && UUID_RE.test(String(c.id)) && c.updated_at && c.inputs);
  let rescued = 0;
  for (const c of candidates) {
    const row: Record<string, unknown> = { system_size_kw: Number(c.power_kwp) || 0 };
    for (const f of RESCUE_FIELDS) if (c[f] !== undefined) row[f] = c[f];
    // Só sobrescreve se o banco for mais antigo que a edição local e o orçamento não estiver aceito/excluído.
    const { data, error } = await sb.from("proposals").update(row).eq("id", c.id).lt("updated_at", c.updated_at)
      .is("deleted_at", null).neq("status", "aceita").select("id, lead_id, opportunity_id, status, final_price");
    if (error) return rescued; // mantém o cache para tentar de novo
    for (const saved of data ?? []) {
      rescued++;
      await syncOpportunityAmount(saved as any);
    }
  }
  localStorage.removeItem(LEGACY_CACHE);
  return rescued;
}

/** Cria uma cópia da proposta como rascunho (novo número e novo link público). */
export async function duplicateProposal(id: string, userId: string): Promise<{ id: string; number: number }> {
  const sb = supabase();
  const validUserId = userId && userId.length === 36 && !userId.includes("offline") ? userId : null;

  // 1. Tenta a procedure nativa e atômica no PostgreSQL (ultra rápida e imune a timeout)
  try {
    const { data: rpcData, error: rpcError } = await sb.rpc("duplicate_proposal", {
      p_proposal_id: id,
      p_user_id: validUserId,
    });
    if (!rpcError && rpcData && typeof rpcData === "object" && "id" in rpcData) {
      return rpcData as { id: string; number: number };
    }
  } catch (rpcEx) {
    console.warn("[duplicateProposal] RPC falhou, tentando fallback direto:", rpcEx);
  }

  // 2. Fallback resiliente
  const { data: p, error } = await sb.from("proposals").select("*").eq("id", id).single();
  if (error || !p) throw new Error(error?.message ?? "Proposta não encontrada");
  const oppId = p.opportunity_id || (p.lead_id && p.lead_id.length === 36 ? p.lead_id : null);
  const targetUserId = validUserId || p.user_id || undefined;

  const { data, error: err } = await sb
    .from("proposals")
    .insert({
      lead_id: p.lead_id,
      opportunity_id: oppId,
      user_id: targetUserId,
      title: p.title ? `${p.title} (cópia)` : "Cópia",
      status: "rascunho",
      inputs: p.inputs,
      blocks: p.blocks,
      theme: p.theme,
      data: p.data,
      power_kwp: p.power_kwp,
      monthly_generation: p.monthly_generation,
      direct_cost: p.direct_cost,
      commission_value: p.commission_value,
      tax_value: p.tax_value,
      profit_value: p.profit_value,
      final_price: p.final_price,
      created_by: targetUserId,
      client_name: p.client_name,
      city: p.city,
      phone: p.phone,
      email: p.email,
      cpf_cnpj: p.cpf_cnpj,
      address: p.address,
      state: p.state,
      roof_type: p.roof_type,
      system_size_kw: p.system_size_kw,
      installation_cost: p.installation_cost,
      version: 1,
    })
    .select("id, number")
    .single();

  if (err || !data) throw new Error(err?.message ?? "Não foi possível duplicar");

  if (oppId) {
    try {
      await sb.from("activities").insert({
        opportunity_id: oppId,
        type: "proposta",
        content: `Orçamento #${data.number} criado a partir do #${p.number}`,
        created_by: targetUserId,
      });
    } catch (actErr) {
      console.warn("[duplicateProposal] Falha ao registrar atividade:", actErr);
    }
  }

  return data as { id: string; number: number };
}

/** Detecta erros de autenticação/sessão expirada ou bloqueio de RLS por acesso anônimo. */
export function isProposalAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; status?: number; message?: string };
  const msg = String(e.message || "").toLowerCase();
  return (
    e.code === "42501" ||
    e.code === "PGRST301" ||
    e.status === 401 ||
    msg.includes("permission denied") ||
    msg.includes("row-level security") ||
    msg.includes("jwt") ||
    msg.includes("not authenticated") ||
    msg.includes("session")
  );
}

export type PersistProposalResult =
  | { ok: true; proposal: Proposal }
  | { ok: false; reason: "auth"; message: string }
  | { ok: false; reason: "error"; message: string };

export async function ensureAuthenticatedSession(
  sb: ReturnType<typeof supabase>,
  forceRefresh = false,
): Promise<boolean> {
  try {
    if (!forceRefresh) {
      const sessRes = await Promise.race([
        sb.auth.getSession(),
        new Promise<{ data: { session: null } }>((resolve) => setTimeout(() => resolve({ data: { session: null } }), 4000)),
      ]);
      const token = sessRes?.data?.session?.access_token;
      const expiresAt = sessRes?.data?.session?.expires_at ?? 0;
      if (token && (!expiresAt || expiresAt * 1000 > Date.now() + 15_000)) {
        return true;
      }
    }
    const refRes = await Promise.race([
      sb.auth.refreshSession(),
      new Promise<{ data: { session: null }; error?: any }>((resolve) => setTimeout(() => resolve({ data: { session: null } }), 6000)),
    ]);
    if ((refRes as any)?.error && !refRes?.data?.session?.access_token) {
      return false;
    }
    return Boolean(refRes?.data?.session?.access_token);
  } catch {
    return false;
  }
}

export type PersistOpportunityResult =
  | { ok: true; opportunity: Record<string, any> }
  | { ok: false; reason: "auth" | "error"; message: string };

/** Persiste oportunidade no CRM via RPC `save_opportunity` com verificação de sessão e fallback. */
export async function persistOpportunity(opts: {
  existingId?: string | null;
  row: Record<string, any>;
}): Promise<PersistOpportunityResult> {
  const sb = supabase();
  if (!(await ensureAuthenticatedSession(sb, false))) {
    return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar no CRM." };
  }

  const payload = { ...(opts.existingId ? { id: opts.existingId } : {}), ...opts.row };
  const callRpc = async () => {
    const rpcPromise = sb.rpc("save_opportunity", { p_opp: payload });
    const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error("Tempo limite excedido ao salvar oportunidade") }), 9000)
    );
    return Promise.race([rpcPromise, timeoutPromise]);
  };

  let rpcErr: any = null;
  try {
    let { data, error } = await callRpc();
    if (error && isProposalAuthError(error) && (await ensureAuthenticatedSession(sb, true))) {
      const retried = await callRpc();
      data = retried.data;
      error = retried.error;
    }
    if (!error && data && typeof data === "object" && (data as any).id) {
      return { ok: true, opportunity: data as Record<string, any> };
    }
    rpcErr = error;
  } catch (err) {
    rpcErr = err;
  }

  if (isProposalAuthError(rpcErr)) {
    return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar no CRM." };
  }

  // Fallback direto na tabela opportunities
  try {
    const direct = opts.existingId
      ? await sb.from("opportunities").update(opts.row).eq("id", opts.existingId).select("*").maybeSingle()
      : await sb.from("opportunities").insert([opts.row]).select("*").maybeSingle();
    if (direct?.data) {
      return { ok: true, opportunity: direct.data as Record<string, any> };
    }
    if (direct?.error && isProposalAuthError(direct.error)) {
      return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar no CRM." };
    }
    return { ok: false, reason: "error", message: direct?.error?.message || rpcErr?.message || "Erro ao salvar oportunidade." };
  } catch (err: any) {
    return { ok: false, reason: "error", message: err?.message || rpcErr?.message || "Erro ao salvar oportunidade." };
  }
}

/**
 * Persiste proposta (criação ou atualização) via RPC atômica `save_proposal` com
 * renovação automática de sessão expirada, detecção imediata de falta de login e fallback direto.
 */
export async function persistProposal(opts: {
  existingId?: string | null;
  row: Record<string, any>;
}): Promise<PersistProposalResult> {
  const sb = supabase();

  if (!(await ensureAuthenticatedSession(sb, false))) {
    return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar." };
  }

  const payloadToSave = {
    ...(opts.existingId ? { id: opts.existingId } : {}),
    ...opts.row,
  };

  const callRpc = async () => {
    const rpcPromise = sb.rpc("save_proposal", { p_proposal: payloadToSave });
    const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error("Tempo limite excedido ao salvar orçamento (save_proposal)") }), 9000)
    );
    return Promise.race([rpcPromise, timeoutPromise]);
  };

  let rpcErr: any = null;
  try {
    let { data: rpcData, error } = await callRpc();
    if (error && isProposalAuthError(error) && (await ensureAuthenticatedSession(sb, true))) {
      const retried = await callRpc();
      rpcData = retried.data;
      error = retried.error;
    }
    if (!error && rpcData && typeof rpcData === "object" && (rpcData as any).id) {
      return { ok: true, proposal: rpcData as Proposal };
    }
    rpcErr = error;
  } catch (err) {
    rpcErr = err;
  }

  if (isProposalAuthError(rpcErr)) {
    return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar." };
  }

  let directErr: any = null;
  const runDirect = async (rowPayload: Record<string, any>) => {
    const directPromise = opts.existingId
      ? sb.from("proposals").update(rowPayload).eq("id", opts.existingId).select("*").maybeSingle()
      : sb.from("proposals").insert(rowPayload).select("*").maybeSingle();
    const timeoutPromise = new Promise<{ data: null; error: any }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error("Tempo limite excedido ao gravar proposta no banco") }), 9000)
    );
    return Promise.race([directPromise, timeoutPromise]);
  };

  try {
    let res = await runDirect(opts.row);
    if (!res?.data && res?.error?.code === "23503" && opts.row.opportunity_id) {
      // Lead local ainda não existe em opportunities: grava sem FK para não bloquear o orçamento.
      res = await runDirect({ ...opts.row, opportunity_id: null });
    }
    if (res?.data) {
      return { ok: true, proposal: res.data as Proposal };
    }
    directErr = res?.error;
  } catch (err) {
    directErr = err;
  }

  if (isProposalAuthError(directErr)) {
    return { ok: false, reason: "auth", message: "Sua sessão expirou. Confirme seu login para salvar." };
  }

  const msg = directErr?.message || rpcErr?.message || "Não foi possível salvar o orçamento. Tente novamente.";
  return { ok: false, reason: "error", message: msg };
}

export function saveProposalDraft(key: string, payload: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), payload }));
  } catch (_) {}
}

export function loadProposalDraft<T>(key: string, maxAgeMs = 2 * 60 * 60 * 1000): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > maxAgeMs) {
      sessionStorage.removeItem(key);
      return null;
    }
    return (parsed.payload as T) ?? null;
  } catch {
    return null;
  }
}

export function clearProposalDraft(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch (_) {}
}

/** Atualiza imediatamente os caches L1/L2 da lista, editor e CRM após salvar um orçamento. */
export function syncSavedProposalCaches(
  enrichedSaved: Proposal,
  activeLeadId: string | null,
  effectiveClientName: string,
) {
  try {
    setLiveCache(`quark_proposal_edit_${enrichedSaved.id}`, enrichedSaved);
    const existingList = getLiveCache<any[]>("quark_proposals_list");
    if (Array.isArray(existingList)) {
      const idx = existingList.findIndex(
        (item: any) => item.id === enrichedSaved.id || String(item.number) === String(enrichedSaved.number),
      );
      const updatedList =
        idx >= 0 ? [enrichedSaved, ...existingList.filter((_, i) => i !== idx)] : [enrichedSaved, ...existingList];
      setLiveCache("quark_proposals_list", updatedList);
    }
  } catch (_) {}

  try {
    const crmKey = "quark_crm_kanban_v4";
    const rawCrm = localStorage.getItem(crmKey);
    if (rawCrm) {
      const crmData = JSON.parse(rawCrm);
      if (crmData && Array.isArray(crmData.proposals)) {
        const oppProp = {
          id: enrichedSaved.id,
          number: enrichedSaved.number,
          lead_id: enrichedSaved.lead_id || enrichedSaved.opportunity_id || activeLeadId,
          opportunity_id: enrichedSaved.opportunity_id || activeLeadId,
          client_name: effectiveClientName,
          title: enrichedSaved.title,
          status: enrichedSaved.status || "enviada",
          final_price: Number(enrichedSaved.final_price) || 0,
          power_kwp: Number(enrichedSaved.power_kwp) || 0,
          public_token: enrichedSaved.public_token || "",
          created_at: enrichedSaved.created_at || new Date().toISOString(),
          updated_at: enrichedSaved.updated_at || new Date().toISOString(),
        };
        const pIdx = crmData.proposals.findIndex(
          (p: any) => p.id === enrichedSaved.id || String(p.number) === String(enrichedSaved.number),
        );
        crmData.proposals =
          pIdx >= 0
            ? [oppProp, ...crmData.proposals.filter((_: any, i: number) => i !== pIdx)]
            : [oppProp, ...crmData.proposals];

        if (crmData.opps && Array.isArray(crmData.opps)) {
          const oppIdx = crmData.opps.findIndex(
            (o: any) =>
              o.id === activeLeadId ||
              o.id === enrichedSaved.lead_id ||
              o.id === enrichedSaved.opportunity_id ||
              (o.title && o.title.toLowerCase().trim() === effectiveClientName.toLowerCase().trim()),
          );
          if (oppIdx >= 0) {
            crmData.opps[oppIdx] = {
              ...crmData.opps[oppIdx],
              amount: Number(enrichedSaved.final_price) || crmData.opps[oppIdx].amount,
              system_power: Number(enrichedSaved.power_kwp) || crmData.opps[oppIdx].system_power,
            };
          }
        }
        localStorage.setItem(crmKey, JSON.stringify(crmData));
      }
    }
  } catch (_) {}
}


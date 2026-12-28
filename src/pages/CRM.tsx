import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { CalendarClock, Check, CheckSquare, Copy, Eye, EyeOff, FileText, Flame, LayoutGrid, Link2, List, MapPin, MessageCircle, Phone, Plus, Receipt, Search, Snowflake, Trash2, X, Zap } from "lucide-react";
import { toast } from "react-hot-toast";
import { OpportunityDetailsPanel } from "../components/OpportunityDetailsPanel";
import { NewOpportunityModal } from "../components/crm/NewOpportunityModal";
import { ServiceBadges } from "../components/crm/ServiceBadges";
import { cx } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { LOSS_REASONS, OPPORTUNITY_STAGES, convertToClient, formatCurrencyShort, isCold, leadScore, type OppProposal, type Opportunity } from "../lib/crm";
import { formatDateOnlyBR, formatPhone, onlyDigits, relativeTime, whatsappUrl } from "../lib/format";
import { useLive } from "../lib/live";
import { brl, fmtNum } from "../lib/pricing";
import type { ProposalView } from "../lib/proposal-tracking";
import { QUEUES, inQueue, isLate, isOpenDeal, suggestNextStep, type QueueId } from "../lib/next-step";
import { SERVICES, servicesOf, type ServiceId } from "../lib/services";
import { withTimeout } from "../hooks/useProjectTracking";
import { supabase } from "../lib/supabaseClient";
import { DEFAULT_CADENCE, renderCopy } from "../lib/cadence";
import { recordXpEvent } from "../lib/gamification";

const PROPOSAL_LABEL: Record<string, string> = { rascunho: "Rascunho", enviada: "Enviada", visualizada: "Visualizada", aceita: "Aceita", recusada: "Recusada" };

interface CrmData {
  opps: Opportunity[];
  proposals: OppProposal[];
  views: ProposalView[];
}

const SESSION_EXPIRED = "session-expired";

/** Etapa que não é coluna do quadro (ex.: "Novo", de importação) aparece em Lead, para o negócio não sumir. */
const stageOf = (o: Pick<Opportunity, "status">) => (OPPORTUNITY_STAGES.some((s) => s.id === o.status) ? o.status : "Lead");

/** O banco é a única fonte: falha vira estado de erro na tela, nunca cache do navegador. */
async function loadCrm(): Promise<CrmData> {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) throw new Error(SESSION_EXPIRED);

  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("Supabase query timeout")), 6000)
  );

  const queryPromise = Promise.all([
    Promise.resolve(
      supabase
        .from("opportunities")
        .select("id, title, client_name, status, pipeline_stage, amount, value, phone, email, city, cpf_cnpj, segment, source, temperature, notes, loss_reason, created_at, updated_at, services, system_power, consumption_kwh, address, birth_date, latitude, longitude, avg_bill, roof_type, connection_type, installation_date, next_action_date, next_action_text")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
    ),
    Promise.resolve(
      supabase
        .from("proposals")
        .select("id, number, lead_id, opportunity_id, client_name, title, status, final_price, power_kwp, public_token, created_at, updated_at")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(100)
    ),
    Promise.resolve(
      supabase
        .from("proposal_views")
        .select("id, proposal_id, viewed_at")
        .order("viewed_at", { ascending: false })
        .limit(300)
    ),
  ]);

  const [oppRes, propRes, viewRes] = await Promise.race([queryPromise, timeoutPromise]);

  if (oppRes.error) {
    const expired = oppRes.status === 401 || /jwt/i.test(oppRes.error.message);
    throw new Error(expired ? SESSION_EXPIRED : oppRes.error.message);
  }

  return {
    opps: ((oppRes.data ?? []) as Opportunity[]).filter((o) => o && !o.deleted_at),
    proposals: ((propRes.data ?? []) as any[]) as OppProposal[],
    views: ((viewRes.data ?? []) as any[]) as ProposalView[],
  };
}

/** Grava e devolve os ids que o banco confirmou. A RLS pode recusar sem erro (0 linhas). */
async function writeOpps(ids: string[], patch: Record<string, unknown>): Promise<Set<string>> {
  try {
    const { data, error } = await withTimeout(supabase.from("opportunities").update(patch).in("id", ids).is("deleted_at", null).select("id"), 10_000);
    if (error) console.warn("[CRM] Banco recusou a gravação:", error.message);
    return new Set((data ?? []).map((r) => r.id as string));
  } catch (e) {
    console.warn("[CRM] Falha ao gravar:", e);
    return new Set();
  }
}

const CRM: React.FC = () => {
  const queryClient = useQueryClient();
  const { data, setData, loading, error, reload } = useLive(
    loadCrm,
    [],
    ["opportunities", "proposals"],
    { fresh: true, persist: false }
  );
  const loaded = data?.opps ?? [];
  // Com erro, o quadro não mostra o que já estava na memória. O painel aberto continua, para não perder o que está sendo digitado.
  const opportunities = error ? [] : loaded;
  const { logout } = useAuth();
  const savingIds = useRef(new Set<string>());
  const [retrying, setRetrying] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [serviceFilter, setServiceFilter] = useState<ServiceId | "todos">("todos");
  const [showOnlyHot, setShowOnlyHot] = useState(false);
  const [queue, setQueue] = useState<QueueId | null>(null);
  const [mobileStage, setMobileStage] = useState<string>("Lead");
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Outras abas (ex.: Faturas do site) abrem uma oportunidade direto, via state do router (fora da URL).
  const openId = (useLocation().state as { openId?: string } | null)?.openId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(openId);
  const [draggedOpp, setDraggedOpp] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [lossModal, setLossModal] = useState<string | null>(null);
  const [lossReason, setLossReason] = useState("");
  const [linksOpen, setLinksOpen] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());

  const handleToggleSelectLead = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedLeadIds(new Set(filtered.map((o) => o.id)));
  };

  const handleClearSelection = () => {
    setSelectedLeadIds(new Set());
  };

  const handleToggleSelectColumn = (columnOpps: Opportunity[], e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      const allSelected = columnOpps.length > 0 && columnOpps.every((o) => next.has(o.id));
      if (allSelected) {
        columnOpps.forEach((o) => next.delete(o.id));
      } else {
        columnOpps.forEach((o) => next.add(o.id));
      }
      return next;
    });
  };

  const handleBulkMove = async (newStage: string) => {
    if (selectedLeadIds.size === 0) return;
    const targetStage = OPPORTUNITY_STAGES.find((s) => s.id === newStage);
    const stageName = targetStage?.name || newStage;
    const count = selectedLeadIds.size;
    const ids = Array.from(selectedLeadIds);

    const previous = new Map(opportunities.filter((o) => selectedLeadIds.has(o.id)).map((o) => [o.id, o.status]));
    setOpps((prev) => prev.map((o) => (previous.has(o.id) ? { ...o, status: newStage } : o)));
    setSelectedLeadIds(new Set());

    // Quem já tem passo de hoje em diante só muda de etapa.
    const steps = new Map(opportunities.filter((o) => previous.has(o.id)).map((o) => [o.id, suggestNextStep(o, newStage)]));
    const suggested = ids.filter((id) => steps.get(id)?.next_action_date);
    const kept = ids.filter((id) => !suggested.includes(id));
    const saved = new Set(
      (
        await Promise.all([
          suggested.length ? writeOpps(suggested, { status: newStage, ...steps.get(suggested[0]) }) : new Set<string>(),
          kept.length ? writeOpps(kept, { status: newStage }) : new Set<string>(),
        ])
      ).flatMap((s) => [...s]),
    );
    setOpps((prev) => prev.map((o) => (saved.has(o.id) ? { ...o, ...steps.get(o.id) } : o)));
    const failed = count - saved.size;
    if (failed > 0) {
      setOpps((prev) => prev.map((o) => (previous.has(o.id) && !saved.has(o.id) ? { ...o, status: previous.get(o.id)! } : o)));
      toast.error(`${failed} ${failed === 1 ? "lead não foi movido e voltou" : "leads não foram movidos e voltaram"} para a etapa anterior.`);
      reload();
    }
    if (saved.size > 0) toast.success(`✅ ${saved.size} ${saved.size === 1 ? "lead movido" : "leads movidos"} para "${stageName}"!`);
  };

  const handleBulkDelete = async () => {
    if (selectedLeadIds.size === 0) return;
    const count = selectedLeadIds.size;
    if (!confirm(`Excluir definitivamente os ${count} leads selecionados? Esta ação não pode ser desfeita.`)) return;

    const ids = Array.from(selectedLeadIds);

    const saved = await writeOpps(ids, { deleted_at: new Date().toISOString() });
    setOpps((prev) => prev.filter((o) => !saved.has(o.id)));
    setSelectedLeadIds(new Set(ids.filter((id) => !saved.has(id))));
    if (selectedId && saved.has(selectedId)) setSelectedId(null);

    const failed = count - saved.size;
    if (failed > 0) {
      toast.error(`${failed} ${failed === 1 ? "lead não foi excluído" : "leads não foram excluídos"}. Tente de novo.`);
      reload();
    }
    if (saved.size > 0) toast.success(`🗑️ ${saved.size} ${saved.size === 1 ? "lead excluído" : "leads excluídos"} com sucesso!`);
  };

  const setOpps = (fn: (o: Opportunity[]) => Opportunity[]) => setData((d) => (d ? { ...d, opps: fn(Array.isArray(d.opps) ? d.opps : []) } : d));

  // Proposta mais recente + visualizações por cliente.
  const byLead = useMemo(() => {
    const map = new Map<string, { proposal: OppProposal; count: number; views: ProposalView[] }>();
    for (const p of data?.proposals ?? []) {
      const keys = new Set<string>();
      if (p.lead_id) keys.add(String(p.lead_id));
      if (p.opportunity_id) keys.add(String(p.opportunity_id));
      if (p.client_name) keys.add(String(p.client_name).trim().toLowerCase());
      if (p.title) {
        const cleanTitle = String(p.title).replace(/^Proposta Solar\s*—\s*/i, "").replace(/^Proposta S\.A\.V\.E\s*—\s*/i, "").trim().toLowerCase();
        if (cleanTitle) keys.add(cleanTitle);
      }
      if (keys.size === 0) continue;
      const views = (data?.views ?? []).filter((v) => v.proposal_id === String(p.id));
      for (const k of keys) {
        const cur = map.get(k);
        if (!cur) {
          map.set(k, { proposal: p, count: 1, views });
        } else {
          cur.count += 1;
          cur.views = [...cur.views, ...views].sort((a, b) => b.viewed_at.localeCompare(a.viewed_at));
        }
      }
    }
    return map;
  }, [data]);

  const getOppProposalInfo = (opp: Opportunity) => {
    return (
      byLead.get(opp.id) ||
      (opp.title ? byLead.get(opp.title.trim().toLowerCase()) : undefined) ||
      (opp.client_name ? byLead.get(opp.client_name.trim().toLowerCase()) : undefined)
    );
  };

  const viewsOf = (opp: Opportunity) => getOppProposalInfo(opp)?.views.length ?? 0;

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return opportunities.filter((opp) => {
      const matchesSearch =
        !q ||
        opp.title?.toLowerCase().includes(q) ||
        (opp.phone ?? "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "§") ||
        (opp.city ?? "").toLowerCase().includes(q) ||
        (opp.source ?? "").toLowerCase().includes(q);
      const matchesService = serviceFilter === "todos" || servicesOf(opp).some((s) => s.id === serviceFilter);
      const matchesHot = !showOnlyHot || leadScore(opp, viewsOf(opp)) >= 75;
      const matchesQueue = !queue || inQueue(queue, opp, viewsOf(opp));
      return matchesSearch && matchesService && matchesHot && matchesQueue;
    });
  }, [opportunities, searchTerm, serviceFilter, showOnlyHot, queue, byLead]);

  // No celular aparece uma etapa por vez: ao filtrar, vai para a primeira que tem resultado.
  useEffect(() => {
    const has = (id: string) => filtered.some((o) => stageOf(o) === id);
    const next = !has(mobileStage) && OPPORTUNITY_STAGES.find((s) => has(s.id));
    if (next) setMobileStage(next.id);
  }, [searchTerm, serviceFilter, showOnlyHot, queue]);

  const queueCounts = useMemo(
    () => QUEUES.map((q) => ({ ...q, count: opportunities.filter((o) => inQueue(q.id, o, viewsOf(o))).length })),
    [opportunities, byLead],
  );

  const serviceStats = useMemo(
    () =>
      SERVICES.map((s) => {
        const list = opportunities.filter((o) => o.status !== "Perdido" && servicesOf(o).some((x) => x.id === s.id));
        return { ...s, count: list.length, value: list.reduce((acc, o) => acc + (o.amount || 0), 0) };
      }),
    [opportunities],
  );

  const metrics = useMemo(() => {
    const isWon = (status: string) => {
      const s = (status || "").toLowerCase().trim();
      return s === "ganho" || s === "fechado" || s === "fechado / ganho" || s === "venda fechada" || s === "won";
    };
    const isLost = (status: string) => {
      const s = (status || "").toLowerCase().trim();
      return s === "perdido" || s === "cancelado" || s === "lost";
    };
    const isProposal = (status: string) => {
      const s = (status || "").toLowerCase().trim();
      return s === "proposta" || s === "proposta enviada" || s === "proposal";
    };
    const isQual = (status: string) => {
      const s = (status || "").toLowerCase().trim();
      return s === "qualificado" || s === "qualificacao" || s === "qualificação" || s === "em qualificacao";
    };

    const won = opportunities.filter((o) => isWon(o.status));
    const lost = opportunities.filter((o) => isLost(o.status));
    const proposals = opportunities.filter((o) => isProposal(o.status));
    const qual = opportunities.filter((o) => isQual(o.status));

    // Oportunidades no funil comercial qualificado (Qualificado + Proposta + Ganho)
    const openOpportunitiesCount = qual.length + proposals.length;
    const opportunityCount = openOpportunitiesCount + won.length;

    const closed = won.length + lost.length;
    const open = opportunities.filter((o) => !isWon(o.status) && !isLost(o.status));
    const weighted = open.reduce((acc, o) => acc + (o.amount || 0) * (OPPORTUNITY_STAGES.find((s) => s.id === o.status)?.weight ?? 0.1), 0);
    const viewedNotClosed = open.filter((o) => (getOppProposalInfo(o)?.views.length ?? 0) > 0).length;
    const totalCount = opportunities.length;

    // Taxa de conversão considerando oportunidades qualificadas (Qualificado + Proposta -> Ganho como venda fechada)
    const conversionRate = opportunityCount ? Number(((won.length / opportunityCount) * 100).toFixed(1)) : 0;
    const winRate = closed ? Math.round((won.length / closed) * 100) : 0;

    return {
      weighted,
      conversionRate,
      winRate,
      wonCount: won.length,
      closedCount: closed,
      opportunityCount,
      openOpportunitiesCount,
      proposalsCount: proposals.length,
      qualCount: qual.length,
      totalCount,
      wonValue: won.reduce((a, o) => a + (o.amount || 0), 0),
      open: open.length,
      viewedNotClosed,
    };
  }, [opportunities, byLead]);

  const executeStatusChange = async (opp: Opportunity, status: string, reason?: string) => {
    if (opp.status === status || savingIds.current.has(opp.id)) return;
    savingIds.current.add(opp.id); // clique duplo não grava duas vezes

    let resolvedAmount = Number(opp.amount || (opp as any).value || 0);
    let resolvedPower = Number(opp.system_power || 0);

    // Se o negócio estiver sendo ganho e não tiver valor, busca o valor na proposta anexada (priorizando propostas aceitas)
    if (status === "Ganho" && (!resolvedAmount || resolvedAmount <= 0)) {
      const linkedProps = data?.proposals?.filter((p) => p.lead_id === opp.id || (p as any).opportunity_id === opp.id) || [];
      const acceptedProp = linkedProps.find(p => p.status === 'aceita');
      const linkedProp = acceptedProp || getOppProposalInfo(opp)?.proposal || linkedProps[0];

      if (linkedProp && linkedProp.final_price) {
        resolvedAmount = Number(linkedProp.final_price);
        if (linkedProp.power_kwp && !resolvedPower) resolvedPower = Number(linkedProp.power_kwp);
      } else {
        try {
          const { data: propRows } = await supabase
            .from("proposals")
            .select("final_price, power_kwp, status")
            .or(`opportunity_id.eq.${opp.id},lead_id.eq.${opp.id}`)
            .order("created_at", { ascending: false });

          if (propRows && propRows.length > 0) {
            const best = propRows.find(p => p.status === 'aceita') || propRows[0];
            resolvedAmount = Number(best.final_price);
            if (best.power_kwp && !resolvedPower) resolvedPower = Number(best.power_kwp);
          }
        } catch (_) {}
      }
    }

    const nextStep = suggestNextStep(opp, status);
    const updatedOpp: Opportunity = {
      ...opp,
      ...nextStep,
      status,
      amount: resolvedAmount > 0 ? resolvedAmount : opp.amount,
      system_power: resolvedPower > 0 ? resolvedPower : opp.system_power,
      loss_reason: reason || opp.loss_reason,
    };

    setOpps((prev) => prev.map((o) => (o.id === opp.id ? updatedOpp : o)));

    const updatePayload: Partial<Opportunity> = {
      status,
      ...nextStep,
      ...(resolvedAmount > 0 ? { amount: resolvedAmount } : {}),
      ...(resolvedPower > 0 ? { system_power: resolvedPower } : {})
    };
    if (reason) updatePayload.loss_reason = reason;

    const saved = await writeOpps([opp.id], updatePayload);
    savingIds.current.delete(opp.id);
    // Nada de cliente, financeiro, nota, XP ou tarefa sem o banco confirmar a etapa.
    if (!saved.has(opp.id)) {
      const { status: oldStatus, amount, system_power, loss_reason, next_action_date, next_action_text } = opp;
      setOpps((prev) => prev.map((o) => (o.id === opp.id ? { ...o, status: oldStatus, amount, system_power, loss_reason, next_action_date, next_action_text } : o)));
      toast.error(`Não foi possível mudar a etapa de "${opp.title}". O cartão voltou para a etapa anterior.`);
      reload();
      return;
    }

    // Atualiza imediatamente o cache L2 do Dashboard para resposta em 0ms
    try {
      const cachedDashboardRaw = localStorage.getItem('quark_dashboard_crm_v4');
      if (cachedDashboardRaw) {
        const cachedDashboard = JSON.parse(cachedDashboardRaw);
        if (Array.isArray(cachedDashboard)) {
          const idx = cachedDashboard.findIndex((o: any) => o.id === opp.id);
          if (idx >= 0) cachedDashboard[idx] = { ...cachedDashboard[idx], ...updatedOpp };
          else cachedDashboard.unshift(updatedOpp);
          localStorage.setItem('quark_dashboard_crm_v4', JSON.stringify(cachedDashboard));
        }
      }
    } catch (_) {}

    // Notifica instantaneamente o Dashboard e outras abas
    window.dispatchEvent(new CustomEvent('quark_crm_updated', { detail: updatedOpp }));

    if (status === "Ganho") {
      await convertToClient(updatedOpp).catch(() => {});
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      window.dispatchEvent(new CustomEvent('quark_financial_updated'));
      window.dispatchEvent(new CustomEvent('quark_clients_updated'));
      window.dispatchEvent(new CustomEvent('quark_prolabore_updated'));
    }

    try {
      await supabase.from("agent_notes").insert({
        entity_type: "opportunity",
        entity_id: opp.id,
        note: `Fase alterada de '${opp.status || "Lead"}' para '${status}'.${reason ? " Motivo: " + reason : ""}`,
        created_by_ai: false,
      });
    } catch (_) {}

    // 1. Gamificação: Pontuar vendedor
    try {
      const userRes = await supabase.auth.getUser();
      const currentUserId = userRes.data.user?.id;
      if (currentUserId) {
        if (status === "Ganho") {
          recordXpEvent(currentUserId, "venda", { opp_id: opp.id, title: opp.title });
        } else {
          recordXpEvent(currentUserId, "followup", { opp_id: opp.id, status });
        }
      }
    } catch (_) {}

    if (status === "Ganho") toast.success(`🎉 ${opp.title} virou cliente! (+100 XP)`);
    else if (nextStep.next_action_date) toast.success(`Próximo passo em ${formatDateOnlyBR(nextStep.next_action_date)}: ${nextStep.next_action_text}`);

    // 2. Cadência Automática de Vendas: Criar tarefa inteligente com copy
    const stageMap: Record<string, import("../lib/types").LeadStatus> = {
      Lead: "novo",
      Contato: "contato",
      Qualificado: "visita",
      Proposta: "proposta",
      Negociacao: "negociacao",
      Ganho: "ganho",
    };
    const cadenceKey = stageMap[status];
    const steps = cadenceKey ? DEFAULT_CADENCE.stages[cadenceKey] : undefined;
    if (steps && steps.length > 0) {
      const step = steps[0];
      const copy = renderCopy(step.copy, {
        name: opp.title,
        company: "Quark Energia",
        city: opp.city || "Maceió",
      });

      const taskDate = new Date();
      if (step.day > 0) taskDate.setDate(taskDate.getDate() + step.day);
      const deadline = taskDate.toISOString().split("T")[0];

      const cadenceTask = {
        id: crypto.randomUUID(),
        title: `${step.title}: ${opp.title}`,
        assignee: "Consultor Quark",
        deadline,
        priority: (step.priority === "alta" ? "High" : step.priority === "media" ? "Medium" : "Low") as "High" | "Medium" | "Low",
        completed: false,
        copy,
        lead_id: opp.id,
        lead_name: opp.title,
        lead_phone: opp.phone || undefined,
        action: step.action || undefined,
      };

      try {
        const stored = JSON.parse(localStorage.getItem("quark_tasks") || "[]");
        localStorage.setItem("quark_tasks", JSON.stringify([...stored, cadenceTask]));
        window.dispatchEvent(new Event("quark_tasks_updated"));

        supabase.from("tasks").insert([{
          id: cadenceTask.id,
          title: cadenceTask.title,
          assignee: cadenceTask.assignee,
          deadline: cadenceTask.deadline,
          priority: cadenceTask.priority,
          completed: false,
          data: {
            copy: cadenceTask.copy,
            lead_id: cadenceTask.lead_id,
            lead_name: cadenceTask.lead_name,
            lead_phone: cadenceTask.lead_phone,
            action: cadenceTask.action
          }
        }]).then(() => {});
      } catch (err) {}
    }
  };

  const handleDrop = async (e: React.DragEvent, status: string) => {
    e.preventDefault();
    setDragOver(null);
    const opp = opportunities.find((o) => o.id === draggedOpp);
    setDraggedOpp(null);
    if (!opp || opp.status === status) return;
    if (status === "Perdido") return setLossModal(opp.id);
    await executeStatusChange(opp, status);
  };

  const confirmLoss = async () => {
    const opp = loaded.find((o) => o.id === lossModal);
    const reason = lossReason;
    setLossModal(null);
    setLossReason("");
    if (opp) await executeStatusChange(opp, "Perdido", reason);
  };

  const handleSaveEdit = async (id: string, updates: Partial<Opportunity>) => {
    const before = loaded.find((o) => o.id === id);
    if (!before) return;
    if (updates.status === "Perdido" && before.status !== "Perdido" && !updates.loss_reason) return setLossModal(id);
    if (updates.status && updates.status !== before.status) return executeStatusChange(before, updates.status);
    // Clicar na etapa atual (ou o 2º clique de um clique duplo) não grava de novo.
    if (updates.status && Object.keys(updates).length === 1) return;
    // Anotação só entra na lista depois do banco: desfazer apagaria o texto que a pessoa acabou de digitar.
    setOpps((prev) => prev.map((o) => (o.id === id ? { ...o, ...updates, notes: o.notes } : o)));
    const { value, client_name, pipeline_stage, ...safeUpdates } = updates as any;
    const saved = await writeOpps([id], safeUpdates);
    if (!saved.has(id)) {
      const previous = Object.fromEntries(Object.keys(updates).map((k) => [k, (before as any)[k]]));
      setOpps((prev) => prev.map((o) => (o.id === id ? { ...o, ...previous } : o)));
      toast.error("notes" in updates ? "A anotação não foi salva. O texto continua aqui: clique nele e saia do campo para tentar de novo." : "Não foi possível salvar. O valor anterior foi restaurado.");
      reload();
      return;
    }
    if ("notes" in updates) setOpps((prev) => prev.map((o) => (o.id === id ? { ...o, notes: updates.notes } : o)));
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Excluir esta oportunidade? Esta ação não pode ser desfeita.")) return;
    const saved = await writeOpps([id], { deleted_at: new Date().toISOString() });
    if (!saved.has(id)) {
      toast.error("Não foi possível excluir a oportunidade. Tente de novo.");
      reload();
      return;
    }
    setOpps((prev) => prev.filter((o) => o.id !== id));
    setSelectedId(null);
    toast.success("Oportunidade excluída com sucesso!");
  };

  const selected = loaded.find((o) => o.id === selectedId) ?? null;

  return (
    <div className="animate-enter relative flex min-h-[calc(100dvh-8rem)] flex-col lg:h-[calc(100dvh-5rem)]">
      {/* Cabeçalho */}
      <div className="mb-4 flex items-center justify-between gap-3 sm:mb-5 lg:items-end">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-[28px]">Leads & CRM</h1>
          <p className="mt-1 text-sm text-zinc-400 max-sm:hidden">Cada negócio com o serviço vendido, a conta de luz e o engajamento com a proposta.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative">
            <button
              onClick={() => setLinksOpen((o) => !o)}
              aria-label="Links de captura"
              className="flex h-10 items-center gap-2 rounded-xl bg-zinc-900/70 px-3.5 text-sm font-semibold text-zinc-300 ring-1 ring-white/10 transition hover:text-white max-sm:h-11"
            >
              <Link2 className="h-4 w-4" /> <span className="max-sm:hidden">Links de captura</span>
            </button>
            {linksOpen && <CaptureLinks onClose={() => setLinksOpen(false)} />}
          </div>
          <button onClick={() => setIsFormOpen(true)} aria-label="Nova oportunidade" className="btn-primary flex h-10 items-center gap-2 rounded-xl px-4 text-sm active:scale-95 max-sm:h-11">
            <Plus size={18} strokeWidth={2.5} /> Nova <span className="max-sm:hidden">oportunidade</span>
          </button>
        </div>
      </div>

      {error ? (
        <CrmNotice
          role="alert"
          title={error === SESSION_EXPIRED ? "Sessão expirada" : "Não foi possível carregar o CRM"}
          text={error === SESSION_EXPIRED ? "Entre de novo para ver as oportunidades." : "Verifique a conexão e tente de novo."}
          action={error === SESSION_EXPIRED ? "Entrar de novo" : retrying ? "Carregando…" : "Tentar de novo"}
          disabled={retrying}
          onAction={async () => {
            if (error === SESSION_EXPIRED) return logout();
            setRetrying(true);
            await reload();
            setRetrying(false);
          }}
        />
      ) : (
      <>
      {/* Métricas */}
      <div className="scrollbar-none mb-3 grid shrink-0 gap-3 max-sm:-mx-4 max-sm:auto-cols-[44%] max-sm:grid-flow-col max-sm:gap-2 max-sm:overflow-x-auto max-sm:px-4 sm:mb-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Pipeline ponderado" value={brl(metrics.weighted, 0)} sub={`${metrics.open} negócios abertos`} />
        <Metric 
          label="Taxa de conversão" 
          value={`${metrics.conversionRate}%`} 
          sub={`${metrics.wonCount} de ${metrics.opportunityCount} oportunidades • ${metrics.winRate}% win rate`} 
          title={`${metrics.wonCount} fechamentos sobre ${metrics.opportunityCount} oportunidades qualificadas (${metrics.openOpportunitiesCount} ativas: ${metrics.proposalsCount} propostas + ${metrics.qualCount} qualificados)`}
          accent 
        />
        <Metric label="Receita ganha" value={formatCurrencyShort(metrics.wonValue)} sub="negócios na etapa Ganho" />
        <Metric label="Viram a proposta" value={String(metrics.viewedNotClosed)} sub="abertos e já visualizaram — ligue!" icon={<Eye className="h-3.5 w-3.5 text-violet-300" />} />
      </div>

      {/* Fila do dia */}
      <div className="scrollbar-none -mx-4 mb-3 flex shrink-0 gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0" role="group" aria-label="Fila do dia">
        {queueCounts.map((q) => (
          <button
            key={q.id}
            aria-pressed={queue === q.id}
            onClick={() => setQueue(queue === q.id ? null : q.id)}
            className={cx(
              "flex h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[13px] font-semibold ring-1 transition sm:h-9",
              queue === q.id ? "bg-lime-400 text-zinc-950 ring-lime-400" : "bg-zinc-900/60 text-zinc-300 ring-white/10 hover:ring-white/20",
            )}
          >
            {q.label}
            <span className={cx("tnum rounded-full px-1.5 text-[11px] font-bold", queue === q.id ? "bg-zinc-950/15" : q.id === "hoje" && q.count ? "bg-red-500/20 text-red-300" : "bg-white/5 text-zinc-400")}>{q.count}</span>
          </button>
        ))}
      </div>

      {/* Serviços (filtro) */}
      <div className="scrollbar-none mb-4 flex shrink-0 gap-2 overflow-x-auto max-sm:hidden">
        <ServiceChip active={serviceFilter === "todos"} onClick={() => setServiceFilter("todos")} label="Todos" count={opportunities.length} />
        {serviceStats.map((s) => (
          <ServiceChip
            key={s.id}
            active={serviceFilter === s.id}
            onClick={() => setServiceFilter(serviceFilter === s.id ? "todos" : s.id)}
            label={s.short}
            count={s.count}
            value={s.value}
            icon={<s.icon className="h-3.5 w-3.5" style={{ color: s.color }} />}
          />
        ))}
      </div>

      {/* Busca e visualização */}
      <div className="mb-3 flex shrink-0 flex-col gap-2 sm:mb-4 sm:flex-row sm:items-center sm:gap-3">
        <div className="relative flex-1">
          <Search size={17} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            placeholder="Buscar por nome, telefone, cidade ou origem…"
            className="h-10 w-full rounded-xl bg-zinc-900/60 pr-4 pl-10 max-sm:h-11 text-sm text-zinc-100 ring-1 ring-white/10 transition outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-lime-400"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Serviço"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value as ServiceId | "todos")}
            className="h-11 min-w-0 flex-1 rounded-xl bg-zinc-900/60 px-3 text-sm font-semibold text-zinc-300 ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-lime-400 sm:hidden"
          >
            <option value="todos">Todos os serviços</option>
            {serviceStats.map((s) => (
              <option key={s.id} value={s.id}>
                {s.short} ({s.count})
              </option>
            ))}
          </select>
          <button
            aria-pressed={showOnlyHot}
            onClick={() => setShowOnlyHot(!showOnlyHot)}
            className={cx(
              "flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold ring-1 transition max-sm:h-11 max-sm:px-3",
              showOnlyHot ? "bg-orange-500/15 text-orange-300 ring-orange-500/30" : "bg-zinc-900/60 text-zinc-400 ring-white/10 hover:text-white",
            )}
          >
            <Flame size={15} /> <span className="max-sm:sr-only">Quentes</span>
          </button>
          {viewMode === "board" && (
            <button
              onClick={(e) => handleToggleSelectColumn(filtered.filter((o) => stageOf(o) === mobileStage), e)}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-900/60 text-zinc-400 ring-1 ring-white/10 sm:hidden"
              title="Selecionar todos da etapa"
              aria-label="Selecionar todos da etapa"
            >
              <CheckSquare size={16} />
            </button>
          )}
          <div className="flex rounded-xl bg-zinc-900/60 p-1 ring-1 ring-white/10 max-sm:p-0">
            <button onClick={() => setViewMode("board")} className={cx("grid h-8 w-9 place-items-center rounded-lg transition max-sm:h-11 max-sm:w-11", viewMode === "board" ? "bg-zinc-800 text-lime-300" : "text-zinc-500 hover:text-zinc-300")} title="Quadro" aria-label="Quadro">
              <LayoutGrid size={16} />
            </button>
            <button onClick={() => setViewMode("list")} className={cx("grid h-8 w-9 place-items-center rounded-lg transition max-sm:h-11 max-sm:w-11", viewMode === "list" ? "bg-zinc-800 text-lime-300" : "text-zinc-500 hover:text-zinc-300")} title="Lista" aria-label="Lista">
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {loading && (!data || !data.opps || data.opps.length === 0) ? (
        <div className="grid flex-1 grid-cols-1 md:grid-cols-5 gap-4 overflow-hidden py-2">
          {OPPORTUNITY_STAGES.map((col) => (
            <div key={col.id} className="h-[520px] rounded-2xl bg-zinc-950/40 border border-white/5 p-4 space-y-3 animate-pulse">
              <div className="flex items-center justify-between">
                <div className="h-4 w-20 bg-zinc-800/80 rounded" />
                <div className="h-4 w-6 bg-zinc-800/80 rounded-full" />
              </div>
              <div className="h-28 rounded-xl bg-zinc-900/60 border border-white/5" />
              <div className="h-28 rounded-xl bg-zinc-900/60 border border-white/5" />
            </div>
          ))}
        </div>
      ) : opportunities.length === 0 ? (
        <CrmNotice title="Ainda não há oportunidades" text="Cadastre a primeira para começar o funil." action="Nova oportunidade" onAction={() => setIsFormOpen(true)} />
      ) : filtered.length === 0 ? (
        <CrmNotice
          title="Nenhum resultado para este filtro"
          text="Mude a busca ou limpe os filtros."
          action="Limpar filtros"
          onAction={() => {
            setSearchTerm("");
            setServiceFilter("todos");
            setShowOnlyHot(false);
            setQueue(null);
          }}
        />
      ) : viewMode === "board" ? (
        <>
        <div className="scrollbar-none -mx-4 mb-3 flex shrink-0 gap-1.5 overflow-x-auto px-4 sm:hidden" role="tablist" aria-label="Etapas">
          {OPPORTUNITY_STAGES.map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={mobileStage === s.id}
              onClick={() => setMobileStage(s.id)}
              className={cx(
                "flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition",
                mobileStage === s.id ? "bg-white/10 text-white ring-1 ring-white/15" : "text-zinc-400",
              )}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              {s.name}
              <span className="tnum text-xs text-zinc-400">{filtered.filter((o) => stageOf(o) === s.id).length}</span>
            </button>
          ))}
        </div>
        <div className="custom-scrollbar -mx-4 flex-1 px-4 pb-4 sm:overflow-x-auto sm:overflow-y-hidden lg:mx-0 lg:px-0">
          <div className="flex h-full flex-row items-start gap-4 sm:min-w-max">
            {OPPORTUNITY_STAGES.map((column) => {
              const columnOpps = filtered.filter((o) => stageOf(o) === column.id);
              const total = columnOpps.reduce((acc, o) => acc + (o.amount || 0), 0);
              return (
                <div
                  key={column.id}
                  className={cx(
                    "flex w-full shrink-0 flex-col rounded-2xl transition sm:h-full sm:max-h-[75dvh] sm:w-[300px] sm:overflow-hidden sm:bg-zinc-950/70 sm:ring-1 lg:max-h-none",
                    column.id !== mobileStage && "max-sm:hidden",
                    dragOver === column.id ? "ring-2 ring-lime-400/50" : "ring-white/5",
                  )}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(column.id);
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => handleDrop(e, column.id)}
                >
                  <div className="shrink-0 border-b border-white/5 px-4 pt-3.5 pb-3 max-sm:hidden">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ background: column.color, boxShadow: `0 0 10px ${column.color}` }} />
                        <h3 className="font-display text-sm font-semibold text-zinc-100">{column.name}</h3>
                        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-bold text-zinc-400">{columnOpps.length}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {columnOpps.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => handleToggleSelectColumn(columnOpps, e)}
                            className={cx(
                              "flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer",
                              columnOpps.every((o) => selectedLeadIds.has(o.id))
                                ? "bg-lime-500/20 text-lime-300 ring-1 ring-lime-500/40"
                                : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                            )}
                            title={columnOpps.every((o) => selectedLeadIds.has(o.id)) ? "Desmarcar coluna" : "Selecionar todos da coluna"}
                          >
                            <CheckSquare className="h-3 w-3" />
                            <span>Todos</span>
                          </button>
                        )}
                        <span className="tnum text-xs font-semibold text-zinc-400">{formatCurrencyShort(total)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="custom-scrollbar flex-1 space-y-2.5 sm:overflow-y-auto sm:p-2.5">
                    {columnOpps.length === 0 && (
                      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-white/10 text-[11px] font-semibold tracking-wider text-zinc-600 uppercase">
                        <span className="sm:hidden">Nenhum negócio nesta etapa</span>
                        <span className="max-sm:hidden">Arraste para cá</span>
                      </div>
                    )}
                    {columnOpps.map((opp) => (
                      <OppCard
                        key={opp.id}
                        opp={opp}
                        info={getOppProposalInfo(opp)}
                        dragging={draggedOpp === opp.id}
                        isSelected={selectedLeadIds.has(opp.id)}
                        selecting={selectedLeadIds.size > 0}
                        onToggleSelect={handleToggleSelectLead}
                        onDragStart={(e) => {
                          setDraggedOpp(opp.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={() => setSelectedId(opp.id)}
                        onStage={(status) => handleSaveEdit(opp.id, { status })}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </>
      ) : (
        <OppTable 
          opps={filtered} 
          byLead={byLead} 
          selectedLeadIds={selectedLeadIds}
          onToggleSelect={handleToggleSelectLead}
          onSelectAllVisible={handleSelectAllFiltered}
          onOpen={setSelectedId} 
        />
      )}
      </>
      )}

      {selected && (
        <OpportunityDetailsPanel
          opportunity={selected}
          stages={OPPORTUNITY_STAGES as unknown as { id: string; name: string }[]}
          proposals={(data?.proposals ?? []).filter((p) => {
            const pLead = String(p.lead_id);
            const pOpp = String(p.opportunity_id || "");
            const pClient = p.client_name?.trim().toLowerCase();
            const oppTitle = selected.title?.trim().toLowerCase();
            const oppClient = selected.client_name?.trim().toLowerCase();
            return (
              pLead === selected.id ||
              pOpp === selected.id ||
              (Boolean(pClient) && (pClient === oppTitle || pClient === oppClient))
            );
          })}
          views={data?.views ?? []}
          onClose={() => setSelectedId(null)}
          onSave={(u) => handleSaveEdit(selected.id, u)}
          onDelete={handleDelete}
        />
      )}

      {isFormOpen && (
        <NewOpportunityModal
          existingOpps={error || !data ? undefined : opportunities}
          onClose={() => setIsFormOpen(false)}
          onSaved={(o, merged) => {
            setOpps((prev) => (merged ? prev.map((x) => (x.id === o.id ? o : x)) : [o, ...prev]));
            setSelectedId(o.id);
          }}
        />
      )}

      {lossModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
          <div className="animate-enter w-full max-w-md rounded-3xl bg-zinc-950 p-7 shadow-[0_0_50px_rgba(239,68,68,0.15)] ring-1 ring-red-500/30">
            <h2 className="font-display text-xl font-semibold text-white">Motivo da perda</h2>
            <p className="mt-1 mb-5 text-sm text-zinc-400">Isso ajuda a entender onde o funil está vazando.</p>
            <div className="mb-6 space-y-2">
              {LOSS_REASONS.map((reason) => (
                <button
                  key={reason}
                  onClick={() => setLossReason(reason)}
                  className={cx(
                    "flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium ring-1 transition",
                    lossReason === reason ? "bg-red-500/10 text-white ring-red-500/50" : "bg-zinc-900/60 text-zinc-400 ring-white/5 hover:ring-white/10",
                  )}
                >
                  <span className={cx("grid h-4 w-4 place-items-center rounded-full ring-1", lossReason === reason ? "ring-red-500" : "ring-zinc-600")}>
                    {lossReason === reason && <span className="h-2 w-2 rounded-full bg-red-500" />}
                  </span>
                  {reason}
                </button>
              ))}
            </div>
            <div className="flex gap-3">
              <button onClick={() => { setLossModal(null); setLossReason(""); }} className="flex-1 py-3 font-medium text-zinc-400 transition hover:text-white">
                Cancelar
              </button>
              <button onClick={confirmLoss} disabled={!lossReason} className="flex-1 rounded-xl bg-red-500 py-3 font-bold text-white shadow-lg shadow-red-500/20 transition hover:bg-red-600 disabled:opacity-50">
                Confirmar perda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── BARRA FLUTUANTE DE AÇÕES EM LOTE ─── */}
      {selectedLeadIds.size > 0 && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100vw-2rem)] sm:w-auto max-w-full flex flex-wrap items-center justify-center sm:justify-start gap-2.5 sm:gap-3 rounded-2xl bg-zinc-950/95 px-4 sm:px-5 py-3 shadow-2xl shadow-black ring-1 ring-lime-500/40 backdrop-blur-xl animate-fade-up border border-lime-500/20">
          <div className="flex items-center gap-2 pr-3 border-r border-zinc-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-lime-500 text-xs font-bold text-zinc-950">
              {selectedLeadIds.size}
            </span>
            <span className="text-xs font-semibold text-white whitespace-nowrap">
              {selectedLeadIds.size === 1 ? "1 selecionado" : `${selectedLeadIds.size} selecionados`}
            </span>
          </div>

          {selectedLeadIds.size < filtered.length && (
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="text-xs text-lime-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
            >
              Selecionar todos ({filtered.length})
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-zinc-400 whitespace-nowrap">Mover para:</span>
            <select
              onChange={(e) => {
                if (e.target.value) {
                  handleBulkMove(e.target.value);
                  e.target.value = "";
                }
              }}
              defaultValue=""
              className="rounded-lg bg-zinc-900 border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-white focus:outline-none focus:ring-1 focus:ring-lime-400 cursor-pointer"
            >
              <option value="" disabled>Escolha a etapa...</option>
              {OPPORTUNITY_STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleBulkDelete}
            className="flex items-center gap-1.5 rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500 hover:text-white transition active:scale-95 whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir selecionados
          </button>

          <button
            type="button"
            onClick={handleClearSelection}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
            title="Desmarcar todos"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default CRM;

/* ------------------------------------------------------------------ peças */

function CrmNotice({ title, text, action, onAction, disabled, role }: { title: string; text: string; action: string; onAction: () => void; disabled?: boolean; role?: "alert" }) {
  return (
    <div role={role} className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-6 py-16 text-center">
      <p className="font-semibold text-zinc-100">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-zinc-500">{text}</p>
      <button onClick={onAction} disabled={disabled} className="btn-primary mt-4 h-11 rounded-xl px-5 text-sm disabled:opacity-50">
        {action}
      </button>
    </div>
  );
}

function Metric({ label, value, sub, accent, icon, title }: { label: string; value: string; sub: string; accent?: boolean; icon?: React.ReactNode; title?: string }) {
  return (
    <div title={title} className="rounded-2xl bg-zinc-900/50 p-4 ring-1 ring-white/5 backdrop-blur-sm max-sm:px-3 max-sm:py-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
        {icon}
        {label}
      </p>
      <p className={cx("tnum truncate font-display text-lg font-bold sm:mt-1 sm:text-2xl", accent ? "text-lime-300" : "text-white")}>{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-zinc-500">{sub}</p>
    </div>
  );
}

function ServiceChip({ active, onClick, label, count, value, icon }: { active: boolean; onClick: () => void; label: string; count: number; value?: number; icon?: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left ring-1 transition",
        active ? "bg-white text-zinc-950 ring-white" : "bg-zinc-900/60 text-zinc-300 ring-white/10 hover:ring-white/20",
      )}
    >
      {icon}
      <span className="text-[13px] font-semibold">{label}</span>
      <span className={cx("rounded-full px-1.5 text-[11px] font-bold", active ? "bg-zinc-950/10" : "bg-white/5 text-zinc-400")}>{count}</span>
      {!!value && <span className={cx("tnum hidden text-[11px] sm:inline", active ? "text-zinc-600" : "text-zinc-500")}>{formatCurrencyShort(value)}</span>}
    </button>
  );
}

function ProposalLine({ info }: { info?: { proposal: OppProposal; count: number; views: ProposalView[] } }) {
  if (!info) return null;
  const { proposal: p, views } = info;
  const draft = p.status === "rascunho";
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 ring-1 ring-white/5">
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-400">
        <FileText className="h-3 w-3 shrink-0" />
        <span className="truncate">
          #{p.number} · {PROPOSAL_LABEL[p.status] ?? p.status}
          {info.count > 1 && ` · ${info.count} propostas`}
        </span>
      </span>
      {!draft &&
        (views.length ? (
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-violet-300" title={`Última visualização ${relativeTime(views[0].viewed_at)}`}>
            <Eye className="h-3 w-3" /> {views.length}× · {relativeTime(views[0].viewed_at)}
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-500">
            <EyeOff className="h-3 w-3" /> não abriu
          </span>
        ))}
    </div>
  );
}

function OppCard({
  opp,
  info,
  dragging,
  isSelected,
  selecting,
  onToggleSelect,
  onDragStart,
  onClick,
  onStage,
}: {
  opp: Opportunity;
  info?: { proposal: OppProposal; count: number; views: ProposalView[] };
  dragging: boolean;
  isSelected?: boolean;
  /** Há seleção em andamento: no celular, a caixa só aparece nesse caso. */
  selecting: boolean;
  onToggleSelect?: (id: string, e: React.MouseEvent) => void;
  onDragStart: (e: React.DragEvent) => void;
  onClick: () => void;
  onStage: (status: string) => void;
}) {
  const score = leadScore(opp, info?.views.length ?? 0);
  const lost = opp.status === "Perdido";
  const facts = [
    opp.avg_bill ? { icon: <Receipt className="h-3 w-3" />, text: `Conta ${brl(opp.avg_bill, 0)}` } : null,
    opp.system_power ? { icon: <Zap className="h-3 w-3" />, text: `${fmtNum(opp.system_power, 2)} kWp` } : info?.proposal?.power_kwp ? { icon: <Zap className="h-3 w-3" />, text: `${fmtNum(info.proposal.power_kwp, 2)} kWp` } : null,
  ].filter(Boolean) as { icon: React.ReactNode; text: string }[];

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onClick={onClick}
      className={cx(
        "group relative cursor-pointer touch-manipulation rounded-xl p-3.5 ring-1 transition hover:-translate-y-0.5",
        isSelected
          ? "bg-zinc-900 ring-2 ring-lime-400 shadow-md shadow-lime-500/10"
          : "bg-zinc-900/90 ring-white/5 hover:ring-white/15",
        lost && !isSelected && "opacity-55 ring-red-900/40",
        dragging && "opacity-40",
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect?.(opp.id, e);
            }}
            className={cx(
              "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-all cursor-pointer max-sm:h-6 max-sm:w-6",
              !selecting && "max-sm:hidden",
              isSelected
                ? "bg-lime-500 border-lime-400 text-zinc-950 shadow-sm shadow-lime-500/50 opacity-100"
                : "border-zinc-700 bg-zinc-800/80 text-transparent opacity-60 sm:opacity-0 sm:group-hover:opacity-100 hover:border-lime-500"
            )}
            title={isSelected ? "Desmarcar lead" : "Selecionar lead"}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h4 className={cx("truncate text-sm font-semibold transition-colors", isSelected ? "text-lime-300" : "text-zinc-100")}>{opp.title}</h4>
              {score >= 75 && <Flame size={13} className="shrink-0 text-orange-400" aria-label="Lead quente" />}
              {isCold(opp) && <Snowflake size={13} className="shrink-0 text-sky-400" aria-label="Parado há mais de 7 dias" />}
            </div>
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-zinc-500">
              <MapPin size={11} /> {opp.city || "Cidade não informada"}
              {opp.source && <span className="truncate"> · {opp.source}</span>}
            </p>
          </div>
        </div>
        <p className={cx("tnum shrink-0 text-sm font-bold", opp.amount ? "text-lime-300" : "text-zinc-600")}>{opp.amount ? formatCurrencyShort(opp.amount) : "sem valor"}</p>
      </div>

      <ServiceBadges opp={opp} max={3} size="xs" className="mb-2" />

      {facts.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400">
          {facts.map((f) => (
            <span key={f.text} className="tnum flex items-center gap-1">
              {f.icon} {f.text}
            </span>
          ))}
        </div>
      )}

      <ProposalLine info={info} />

      {isOpenDeal(opp) && <NextStepLine opp={opp} />}

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/5 pt-2.5">
        <div className="flex items-center gap-1.5 max-sm:hidden">
          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-white/5" title={`Score ${score}`}>
            <div className="h-full rounded-full" style={{ width: `${score}%`, background: score >= 75 ? "#fb923c" : score >= 50 ? "#facc15" : "#60a5fa" }} />
          </div>
          <span className="text-[10px] font-semibold text-zinc-500">{score}</span>
        </div>
        <select
          aria-label={`Etapa de ${opp.title}`}
          value={stageOf(opp)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onStage(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-lg bg-black/30 px-3 text-sm font-semibold text-zinc-200 ring-1 ring-white/10 outline-none focus:ring-2 focus:ring-lime-400 sm:hidden"
        >
          {OPPORTUNITY_STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {opp.phone && (
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={`tel:${onlyDigits(opp.phone)}`}
              onClick={(e) => e.stopPropagation()}
              className="grid h-11 w-11 place-items-center rounded-lg bg-white/5 text-zinc-200 ring-1 ring-white/10 sm:hidden"
              aria-label={`Ligar para ${opp.title}`}
            >
              <Phone size={18} />
            </a>
            <a
              href={whatsappUrl(opp.phone, `Olá ${(opp.title ?? "").split(" ")[0] || "Cliente"}! Aqui é da Quark Energia.`)}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-center gap-1 rounded-lg bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500 hover:text-white max-sm:h-11 max-sm:w-11"
              title={`WhatsApp ${formatPhone(opp.phone)}`}
              aria-label={`WhatsApp de ${opp.title}`}
            >
              <MessageCircle className="h-[18px] w-[18px] sm:h-3 sm:w-3" /> <span className="max-sm:hidden">WhatsApp</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function NextStepLine({ opp }: { opp: Opportunity }) {
  const late = isLate(opp);
  return (
    <p className={cx("mt-2 flex items-center gap-1.5 text-xs", late ? "font-semibold text-red-300" : opp.next_action_date ? "text-zinc-300" : "text-zinc-500")}>
      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">
        {opp.next_action_date
          ? `${late ? "Atrasado desde " : ""}${formatDateOnlyBR(opp.next_action_date)}${opp.next_action_text ? ` · ${opp.next_action_text}` : ""}`
          : opp.next_action_text || "Sem próximo passo"}
      </span>
    </p>
  );
}

function OppTable({
  opps,
  byLead,
  selectedLeadIds,
  onToggleSelect,
  onSelectAllVisible,
  onOpen,
}: {
  opps: Opportunity[];
  byLead: Map<string, { proposal: OppProposal; count: number; views: ProposalView[] }>;
  selectedLeadIds: Set<string>;
  onToggleSelect: (id: string, e: React.MouseEvent) => void;
  onSelectAllVisible: () => void;
  onOpen: (id: string) => void;
}) {
  if (!opps.length) return <div className="rounded-2xl py-16 text-center text-sm text-zinc-500 ring-1 ring-white/5">Nenhuma oportunidade encontrada.</div>;
  const allVisibleSelected = opps.length > 0 && opps.every((o) => selectedLeadIds.has(o.id));

  return (
    <div className="custom-scrollbar flex-1 overflow-auto rounded-2xl bg-zinc-900/40 ring-1 ring-white/5">
      <table className="w-full min-w-[1040px] text-left text-sm">
        <thead className="sticky top-0 z-10 bg-zinc-950/95 text-[10px] font-bold tracking-wider text-zinc-500 uppercase backdrop-blur">
          <tr>
            <th className="w-12 px-3 py-3 text-center">
              <button
                type="button"
                onClick={onSelectAllVisible}
                className={cx(
                  "flex h-4 w-4 mx-auto items-center justify-center rounded border transition cursor-pointer",
                  allVisibleSelected
                    ? "bg-lime-500 border-lime-400 text-zinc-950"
                    : "border-zinc-700 bg-zinc-800 text-transparent hover:border-zinc-500"
                )}
                title={allVisibleSelected ? "Desmarcar todos" : "Selecionar todos"}
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </button>
            </th>
            <th className="px-4 py-3">Cliente</th>
            <th className="px-3 py-3">Serviços</th>
            <th className="px-3 py-3">Etapa</th>
            <th className="px-3 py-3">Conta / sistema</th>
            <th className="px-3 py-3">Proposta</th>
            <th className="px-3 py-3">Próximo passo</th>
            <th className="px-4 py-3 text-right">Valor</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {opps.map((o) => {
            const stage = OPPORTUNITY_STAGES.find((s) => s.id === o.status) ?? OPPORTUNITY_STAGES[0];
            const info = byLead.get(o.id) || (o.title ? byLead.get(o.title.trim().toLowerCase()) : undefined) || (o.client_name ? byLead.get(o.client_name.trim().toLowerCase()) : undefined);
            const isSelected = selectedLeadIds.has(o.id);
            return (
              <tr 
                key={o.id} 
                onClick={() => onOpen(o.id)} 
                className={cx(
                  "cursor-pointer transition",
                  isSelected ? "bg-lime-500/10 hover:bg-lime-500/15" : "hover:bg-white/[0.03]"
                )}
              >
                <td className="w-12 px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={(e) => onToggleSelect(o.id, e)}
                    className={cx(
                      "flex h-4 w-4 mx-auto items-center justify-center rounded border transition cursor-pointer",
                      isSelected
                        ? "bg-lime-500 border-lime-400 text-zinc-950"
                        : "border-zinc-700 bg-zinc-800 text-transparent hover:border-lime-500"
                    )}
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </button>
                </td>
                <td className="px-4 py-3">
                  <p className={cx("font-semibold", isSelected ? "text-lime-300" : "text-white")}>{o.title}</p>
                  <p className="text-xs text-zinc-500">{[o.city, formatPhone(o.phone), o.source].filter(Boolean).join(" · ") || "—"}</p>
                </td>
                <td className="px-3 py-3">
                  <ServiceBadges opp={o} max={2} size="xs" />
                </td>
                <td className="px-3 py-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: stage.color }} /> {stage.name}
                  </span>
                </td>
                <td className="tnum px-3 py-3 text-xs text-zinc-400">
                  {[o.avg_bill ? `${brl(o.avg_bill, 0)}/mês` : null, o.system_power ? `${fmtNum(o.system_power, 2)} kWp` : null].filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="px-3 py-3 text-xs">
                  {info ? (
                    <span className="flex items-center gap-2 text-zinc-300">
                      #{info.proposal.number} · {PROPOSAL_LABEL[info.proposal.status] ?? info.proposal.status}
                      {info.views.length > 0 && (
                        <span className="flex items-center gap-1 font-semibold text-violet-300">
                          <Eye className="h-3 w-3" /> {info.views.length}×
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-zinc-600">—</span>
                  )}
                </td>
                <td className="max-w-52 px-3 py-3">{isOpenDeal(o) ? <NextStepLine opp={o} /> : <span className="text-xs text-zinc-600">—</span>}</td>
                <td className="tnum px-4 py-3 text-right font-semibold text-lime-300">{o.amount ? brl(o.amount, 0) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CaptureLinks({ onClose }: { onClose: () => void }) {
  const origin = window.location.origin;
  const links = [
    { label: "Link da bio (Instagram)", sub: "Landing page com todos os serviços", url: `${origin}/bio` },
    { label: "Anamnese do cliente", sub: "Questionário completo, já cadastra no CRM", url: `${origin}/anamnese` },
    { label: "Simulador de economia", sub: "Funil de captura com simulação", url: `${origin}/captura` },
  ];
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="animate-fade-up absolute top-full right-0 z-40 mt-2 w-[min(92vw,360px)] rounded-2xl bg-zinc-900/95 p-2 shadow-2xl shadow-black/50 ring-1 ring-white/10 backdrop-blur-xl lg:left-0 lg:right-auto">
        <div className="flex items-center justify-between px-2 py-1.5">
          <p className="text-[11px] font-bold tracking-wider text-zinc-500 uppercase">Leads entram direto no CRM</p>
          <button onClick={onClose} className="text-zinc-500 hover:text-white" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>
        {links.map((l) => (
          <div key={l.url} className="flex items-center gap-2 rounded-xl px-2 py-2 hover:bg-white/5">
            <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white">{l.label}</p>
              <p className="truncate text-xs text-zinc-500">{l.sub}</p>
            </a>
            <button
              onClick={() => {
                navigator.clipboard.writeText(l.url).then(() => toast.success("Link copiado"), () => toast.error("Não foi possível copiar"));
              }}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/5 text-zinc-300 hover:bg-lime-400 hover:text-zinc-950"
              aria-label={`Copiar ${l.label}`}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

"use client";

import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  CopyPlus,
  ExternalLink,
  FileSignature,
  FileText,
  Hammer,
  Loader2,
  MessageCircle,
  Percent,
  Plus,
  Receipt,
  Search,
  Settings2,
  Sparkles,
  SunMedium,
  Trash2,
  User,
  Wallet,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "react-hot-toast";
import { GenerateContractModal } from "@/components/contracts/GenerateContractModal";
import { useApp } from "@/components/app/app-context";
import { useReward } from "@/components/app/rewards";
import { Badge, Button, Card, CardHeader, Field, ImageField, Input, MoneyInput, NumberInput, Segmented, Select, Textarea, cx } from "@/components/ui";
import { PROPOSAL_STATUS, ROOF_TYPES } from "@/lib/constants";
import { useCrmLeads, findLead, logCrmNote, saveQuickLead, getLocalLeadById, type CrmLead } from "@/lib/crm-leads";
import { servicesOf } from "@/lib/services";
import { ViewStatus } from "@/components/proposal/ViewStatus";
import { TrackingCard } from "@/components/proposal/TrackingCard";
import { MACEIO_TARIFF, effectiveTariff, mergeInputs, toStoredSettings, type KitPreset } from "@/lib/defaults";
import { addDays, formatPhone, whatsappUrl } from "@/lib/format";
import {
  brl,
  calcEnergy,
  calcPricing,
  fmtNum,
  getInverterTotalKw,
  isEquatorialConnectionValid,
  requiresTrifasicoEquatorial,
  type AmountMode,
  type PriceComponent,
  type ProposalInputs,
} from "@/lib/pricing";
import { clearProposalDraft, duplicateProposal, loadProposalDraft, persistProposal, saveProposalDraft, syncOpportunityAmount, syncSavedProposalCaches } from "@/lib/proposal-actions";
import { supabase } from "@/lib/supabase/client";
import type { Proposal } from "@/lib/types";
import { BillPreview, Checkout, StepNav } from "./checkout";
import { NewLeadModal } from "./NewLeadModal";
import { ReauthModal } from "./ReauthModal";

const MODULE_BRANDS = ["Jinko Solar", "Canadian Solar", "Trina Solar", "JA Solar", "LONGi", "Risen", "DAH Solar", "BYD", "Sunova", "Osda", "Znshine", "TW Solar", "AE Solar", "DMEGC"];
const INVERTER_BRANDS = ["Sungrow", "Huawei", "Growatt", "Deye", "Solis", "GoodWe", "Fronius", "SolarEdge", "SAJ", "WEG", "Hoymiles", "APsystems", "Enphase", "Livoltek"];
const TERMS = [12, 18, 24, 36, 48, 60, 72, 84, 96, 120];
const MODULE_POWERS = [450, 460, 500, 545, 550, 555, 575, 580, 585, 600, 610, 620, 630, 650, 660, 690, 700];
const INVERTER_POWERS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 36, 40, 50, 60, 75, 100, 110, 125, 250];
const SIMULTANEITY = [
  { value: 20, emoji: "🌙", label: "Fica fora o dia todo" },
  { value: 30, emoji: "🏠", label: "Residência comum" },
  { value: 45, emoji: "☀️", label: "Alguém em casa de dia" },
  { value: 60, emoji: "🏪", label: "Comércio / empresa" },
];

export function ProposalEditor({ proposal, initialLeadId }: { proposal?: Proposal; initialLeadId?: string | null }) {
  const navigate = useNavigate();
  const { settings, settingsLoaded, user } = useApp();
  const { data: leads, error: leadsError } = useCrmLeads();
  const { reward } = useReward();

  const [inputs, setInputs] = useState<ProposalInputs | null>(() => {
    if (!proposal) return null;
    const rawInputs = proposal.inputs || (proposal as any).data?.inputs;
    return mergeInputs(rawInputs);
  });
  const [leadId, setLeadId] = useState<string | null>(proposal?.lead_id ?? initialLeadId ?? null);
  const [typedClientName, setTypedClientName] = useState("");
  const [title, setTitle] = useState(proposal?.title ?? "");
  const [saving, setSaving] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [showNewLead, setShowNewLead] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const isSavingRef = useRef(false);
  const inFlightSaveRef = useRef<Promise<Proposal | null> | null>(null);
  const shareLockRef = useRef(false);
  const inverterTotalKw = inputs ? getInverterTotalKw(inputs.inverterPowerKw, inputs.inverterQty) : 0;
  const equatorialInvalid = inputs ? !isEquatorialConnectionValid(inputs) : false;

  function applyTrifasicoEquatorial() {
    if (!inputs || inputs.connectionType === "tri") return;
    set("connectionType", "tri");
    toast.success("Ligação ajustada para Trifásica (100 kWh de disponibilidade).", {
      id: "equatorial-tri-applied",
    });
  }

  function ensureEquatorialValidForSend(): boolean {
    if (!inputs || isEquatorialConnectionValid(inputs)) return true;
    toast.error("Regra Equatorial: inversor acima de 10 kW exige ligação trifásica antes de enviar.", {
      id: "equatorial-tri-required",
    });
    document.getElementById("sec-conta")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  }
  const pendingSaveOptsRef = useRef<{ silent?: boolean; extra?: Partial<Proposal> } | null>(null);
  const current = useRef(proposal);
  useEffect(() => {
    current.current = proposal;
  }, [proposal]);

  const draftKey = proposal?.id ? `quark_draft_solar_${proposal.id}` : "quark_draft_solar_new";
  
  const lead = findLead(leads, leadId) ?? getLocalLeadById(leadId) ?? null;

  const leadAppliedFor = useRef<string | null>(proposal?.lead_id ?? null);

  // Novo orçamento: parte dos padrões configurados (ou recupera rascunho não salvo após reautenticação).
  useEffect(() => {
    if (proposal || inputs || !settingsLoaded) return;
    const savedDraft = loadProposalDraft<{
      inputs?: ProposalInputs;
      leadId?: string | null;
      typedClientName?: string;
      title?: string;
    }>(draftKey);
    const sameTarget = !initialLeadId || savedDraft?.leadId === initialLeadId;
    if (savedDraft?.inputs && sameTarget) {
      if (savedDraft.leadId) leadAppliedFor.current = savedDraft.leadId;
      setInputs(mergeInputs(savedDraft.inputs));
      if (savedDraft.leadId && !initialLeadId) setLeadId(savedDraft.leadId);
      if (savedDraft.typedClientName) setTypedClientName(savedDraft.typedClientName);
      if (savedDraft.title) setTitle(savedDraft.title);
      setDirty(true);
      toast("Rascunho recuperado automaticamente", { icon: "💾" });
      return;
    }
    const base = mergeInputs(settings.defaults);
    setInputs({ ...base, tariff: effectiveTariff(base.tariff) });
  }, [proposal, inputs, settingsLoaded, settings.defaults, draftKey, initialLeadId]);

  useEffect(() => {
    if (!lead || !inputs) return;
    if (leadAppliedFor.current === lead.id && inputs.consumptionKwh > 0) return;
    leadAppliedFor.current = lead.id;
    setInputs((i) => {
      if (!i) return i;
      const tariff = lead.tariff ?? i.tariff;
      // Consumo informado no CRM; sem ele, deriva da conta média: (conta − iluminação pública) ÷ tarifa.
      const fromBill = lead.avg_bill && tariff > 0 ? Math.round(Math.max(0, lead.avg_bill - i.publicLighting) / tariff) : 0;
      const consumptionKwh = i.consumptionKwh > 0 ? i.consumptionKwh : (lead.consumption_kwh || fromBill || i.consumptionKwh);
      return {
        ...i,
        consumptionKwh,
        tariff,
        connectionType: lead.connection_type ?? i.connectionType,
        structureType: lead.roof_type && ROOF_TYPES.includes(lead.roof_type) ? lead.roof_type : i.structureType,
      };
    });
  }, [lead, inputs]);

  const pricing = useMemo(() => (inputs ? calcPricing(inputs) : null), [inputs]);
  const energy = useMemo(() => (inputs && pricing ? calcEnergy(inputs, pricing.finalPrice) : null), [inputs, pricing]);

  
  const set = <K extends keyof ProposalInputs>(k: K, v: ProposalInputs[K]) => {
    setInputs((i) => {
      if (!i) return i;
      const next = { ...i, [k]: v };
      
      // Auto-preenche imagens das marcas cadastradas se a marca mudar
      if (k === 'moduleBrand' && settings.equipment_brands) {
        const mb = settings.equipment_brands.find(x => x.type === 'module' && x.brand.toLowerCase() === String(v).toLowerCase());
        if (mb && mb.imageUrl) next.moduleImage = mb.imageUrl;
      }
      if (k === 'inverterBrand' && settings.equipment_brands) {
        const ib = settings.equipment_brands.find(x => x.type === 'inverter' && x.brand.toLowerCase() === String(v).toLowerCase());
        if (ib && ib.imageUrl) next.inverterImage = ib.imageUrl;
      }
      
      return next;
    });
    setDirty(true);
  };


  // O editor recalcula com a tabela de preços atual. Se o resultado difere do que está gravado
  // (preço, potência ou geração), sincroniza em segundo plano sem alarmar o usuário.
  const staleChecked = useRef(false);
  useEffect(() => {
    if (staleChecked.current || !proposal || !pricing?.valid || !energy) return;
    staleChecked.current = true;
    if (proposal.status === "aceita") return; // preço aceito pelo cliente não muda sozinho
    const differs = (a: unknown, b: number, tol: number) => Math.abs(Number(a || 0) - b) > tol;
    if (
      differs(proposal.final_price, pricing.finalPrice, 0.5) ||
      differs(proposal.power_kwp, pricing.powerKwp, 0.005) ||
      differs(proposal.monthly_generation, Math.round(energy.monthlyGeneration), 0.5)
    ) {
      if (!isSavingRef.current) {
        save({ silent: true });
      }
    }
  }, [proposal, pricing, energy]);

  // Autosave para orçamentos já existentes com proteção contra execução concorrente
  useEffect(() => {
    if (!dirty || !proposal) return;
    const t = setTimeout(() => {
      if (!isSavingRef.current) {
        save({ silent: true });
      }
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, title, leadId, dirty]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!inputs || !pricing || !energy) {
    return (
      <div className="grid h-[60vh] place-items-center text-zinc-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  

  async function exportPdf() {
    if (!ensureEquatorialValidForSend()) return;
    setExporting(true);
    try {
      const win = window.open("about:blank", "_blank");
      const draft = !current.current || current.current.status === "rascunho";
      const saved = await save({ silent: true, extra: draft ? { status: "enviada", sent_at: new Date().toISOString(), valid_until: addDays(inputs!.validityDays) } : {} });
      if (!saved) {
        win?.close();
        toast.error("Preencha e selecione o cliente antes de exportar o PDF");
        return;
      }
      const url = `${window.location.origin}/p/${saved.public_token}?print=1`;
      if (win) win.location.href = url;
    } finally {
      setExporting(false);
    }
  }

  async function save(opts: { silent?: boolean; extra?: Partial<Proposal> } = {}): Promise<Proposal | null> {
    if (!inputs || !pricing || !energy) return null;
    if (opts.extra?.status === "enviada" && !ensureEquatorialValidForSend()) return null;
    if (isSavingRef.current) {
      // Se o usuário clicou manualmente enquanto um autosave rodava, aguarda terminar em vez de ignorar o clique.
      if (!opts.silent && inFlightSaveRef.current) {
        const prev = await inFlightSaveRef.current;
        if (prev && !opts.extra) {
          toast.success("Orçamento salvo com sucesso!", { id: "save-proposal-status" });
          return prev;
        }
      } else {
        return null;
      }
    }

    let activeLeadId = leadId;
    if (!activeLeadId && typedClientName.trim()) {
      const match = leads?.find((l) => l.name.toLowerCase().trim() === typedClientName.trim().toLowerCase());
      if (match) {
        activeLeadId = match.id;
        setLeadId(match.id);
      } else {
        const quickLead: CrmLead = {
          id: `lead_quick_${Date.now()}`,
          name: typedClientName.trim(),
          phone: null,
          email: null,
          city: "Maceió",
          state: "AL",
          address: null,
          document: null,
          status: "Lead",
          amount: 0,
          avg_bill: 450,
          consumption_kwh: 400,
          tariff: 1.10,
          connection_type: "bi",
          roof_type: "Telhado cerâmico",
          segment: "residencial",
          services: ["solar"],
        };
        saveQuickLead(quickLead);
        activeLeadId = quickLead.id;
        setLeadId(quickLead.id);
      }
    }

    if (!activeLeadId) {
      toast.error("Por favor, digite ou selecione o cliente do orçamento antes de salvar");
      focusSection("sec-cliente");
      return null;
    }
    if (!pricing.valid) {
      toast.error(pricing.error ?? "Revise os valores do kit e formação de preço");
      focusSection(inputs.kitPrice > 0 && inputs.moduleQty > 0 ? "sec-preco" : "sec-kit");
      return null;
    }

    // Preserva rascunho em sessionStorage antes de tentar gravar no banco
    saveProposalDraft(draftKey, { inputs, leadId: activeLeadId, typedClientName, title });

    isSavingRef.current = true;
    setSaving(true);
    if (!opts.silent) {
      toast.loading("Salvando orçamento...", { id: "save-proposal-status" });
    }

    const runSave = async (): Promise<Proposal | null> => {
      try {
        const isUuid = (val?: string | null): val is string =>
          typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        const oppId = activeLeadId && isUuid(activeLeadId) ? activeLeadId : null;
        const validUserId = isUuid(user?.id) ? user.id : (isUuid(current.current?.user_id) ? current.current.user_id : "7dacc88f-9ebd-4710-a1be-0647841db24a");
        const nFinite = (v: number) => (Number.isFinite(v) ? v : 0);

        const effectiveClientName = lead?.name || typedClientName.trim() || "Cliente";
        const row = {
          lead_id: activeLeadId,
          opportunity_id: oppId,
          user_id: validUserId,
          created_by: validUserId,
          title: title || (effectiveClientName ? `Proposta Solar — ${effectiveClientName}` : null),
          client_name: effectiveClientName,
          city: lead?.city || null,
          phone: lead?.phone || null,
          inputs,
          data: {
            ...((current.current as any)?.data || {}),
            inputs,
            title: title || (effectiveClientName ? `Proposta Solar — ${effectiveClientName}` : null),
            lead: lead ? { id: lead.id, name: lead.name, city: lead.city, phone: lead.phone } : { id: activeLeadId, name: effectiveClientName },
          },
          power_kwp: nFinite(pricing.powerKwp),
          system_size_kw: nFinite(pricing.powerKwp),
          monthly_generation: nFinite(Math.round(energy.monthlyGeneration)),
          direct_cost: nFinite(pricing.directCost),
          commission_value: nFinite(pricing.commissionValue),
          tax_value: nFinite(pricing.taxValue),
          profit_value: nFinite(pricing.profitValue),
          final_price: nFinite(pricing.finalPrice),
          valid_until: current.current?.valid_until && current.current.status !== "rascunho" ? current.current.valid_until : addDays(inputs.validityDays),
          updated_at: new Date().toISOString(),
          ...opts.extra,
        };

        const sb = supabase();
        const persisted = await persistProposal({ existingId: current.current?.id, row });
        if (!persisted.ok) {
          if (persisted.reason === "auth") {
            pendingSaveOptsRef.current = opts;
            if (!opts.silent) {
              toast.error(persisted.message, { id: "save-proposal-status" });
              setReauthOpen(true);
            } else {
              toast.dismiss("save-proposal-status");
            }
            return null;
          }
          if (!opts.silent) {
            toast.error(persisted.message, { id: "save-proposal-status" });
          } else {
            toast.dismiss("save-proposal-status");
          }
          return null;
        }
        const saved = persisted.proposal;

        clearProposalDraft(draftKey);

      const enrichedSaved: Proposal = {
        ...saved,
        client_name: saved.client_name || effectiveClientName,
        lead: {
          id: saved.lead_id || saved.opportunity_id || activeLeadId || "",
          name: effectiveClientName,
          city: lead?.city || (saved as any).city || null,
          phone: lead?.phone || (saved as any).phone || null,
        },
      };

      syncSavedProposalCaches(enrichedSaved, activeLeadId, effectiveClientName);

      setDirty(false);
      const wasNew = !current.current;
      const priceChanged = wasNew || Number(current.current?.final_price) !== Number(saved.final_price);
      current.current = saved;
      if (saved.lead_id && saved.lead_id !== leadId) {
        setLeadId(saved.lead_id);
      }
      if (priceChanged) syncOpportunityAmount(saved).catch(() => {});

      if (wasNew) {
        // Dispara efeitos secundários de histórico em background com timeout, sem travar o usuário
        Promise.resolve().then(async () => {
          const isUuid = (val?: string | null) => typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
          const targetOppId = saved?.opportunity_id || (isUuid(saved?.lead_id) ? saved.lead_id : (isUuid(leadId) ? leadId : undefined));
          try {
            await Promise.race([
              sb.from("activities").insert({ 
                opportunity_id: targetOppId, 
                type: "proposta", 
                content: `Orçamento #${saved?.number} criado — ${brl(saved?.final_price || 0)}`, 
                created_by: isUuid(validUserId) ? validUserId : undefined 
              }),
              new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 1200))
            ]);
          } catch (_) {}
          try {
            await Promise.race([
              logCrmNote(saved?.lead_id || leadId, `📝 Orçamento solar #${saved?.number} criado — ${fmtNum(saved?.power_kwp || 0, 2)} kWp · ${brl(saved?.final_price || 0)}`),
              new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 1200))
            ]);
          } catch (_) {}
        });

        toast.success(`Orçamento #${saved.number} salvo com sucesso!`, { id: "save-proposal-status" });
        navigate(`/propostas/${saved.id}`, { replace: true });
        reward("proposta", saved.id);
      } else if (!opts.silent) {
        toast.success("Orçamento salvo com sucesso!", { id: "save-proposal-status" });
      }
      return saved;
    } catch (err: any) {
      console.error("Erro ao salvar proposta:", err);
      if (!opts.silent) {
        toast.error(err?.message || "Erro inesperado ao salvar orçamento", { id: "save-proposal-status" });
      } else {
        toast.dismiss("save-proposal-status");
      }
      return null;
    } finally {
      isSavingRef.current = false;
      inFlightSaveRef.current = null;
      setSaving(false);
      if (opts.silent) {
        toast.dismiss("save-proposal-status");
      }
    }
    };

    const p = runSave();
    inFlightSaveRef.current = p;
    return p;
  }

  async function share(kind: "copy" | "whatsapp" | "open") {
    if (!ensureEquatorialValidForSend()) return;
    if (shareLockRef.current) return;
    shareLockRef.current = true;
    setTimeout(() => {
      shareLockRef.current = false;
    }, 600);
    const token = current.current?.public_token || (proposal as any)?.public_token || `tok_${Math.random().toString(36).substring(2, 12)}`;
    const url = `${window.location.origin}/p/${token}`;
    const draft = !current.current || current.current.status === "rascunho";

    if (kind === "open") {
      // Abre imediatamente no clique com a URL real (zero about:blank, zero bloqueio de popup)
      window.open(url, "_blank");
      // Salva silenciosamente e atualiza status em background
      save({
        silent: true,
        extra: {
          public_token: token,
          ...(draft ? { status: "enviada", sent_at: new Date().toISOString(), valid_until: addDays(inputs!.validityDays) } : {})
        }
      }).then((saved) => {
        if (saved && draft) {
          reward("envio", saved.id);
          const sb = supabase();
          const isUuid = (val?: string | null) => typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
          const validUserId = isUuid(user?.id) ? (user?.id as string) : "7dacc88f-9ebd-4710-a1be-0647841db24a";
          try {
            Promise.resolve(sb.from("activities").insert({ opportunity_id: saved.lead_id, type: "proposta", content: `Proposta #${saved.number} enviada`, created_by: validUserId })).catch(() => {});
          } catch (_) {}
          logCrmNote(saved.lead_id, `📤 Proposta solar #${saved.number} aberta / visualizada.`);
          if (lead && ["Lead", "Qualificado"].includes(lead.status)) {
            Promise.resolve(sb.from("opportunities").update({ status: "Proposta" }).eq("id", lead.id)).catch(() => {});
          }
        }
      });
      return;
    }

    if (kind === "copy") {
      await navigator.clipboard.writeText(url).catch(() => {});
      toast.success("Link da proposta copiado!");
      save({
        silent: true,
        extra: {
          public_token: token,
          ...(draft ? { status: "enviada", sent_at: new Date().toISOString(), valid_until: addDays(inputs!.validityDays) } : {})
        }
      });
      return;
    }

    if (kind === "whatsapp") {
      const first = lead?.name.split(" ")[0] ?? "";
      const msg = `Olá${first ? `, ${first}` : ""}! ☀️\n\nPreparei sua proposta de energia solar: sistema de ${fmtNum(pricing!.powerKwp, 2)} kWp, com economia estimada de ${brl(energy!.monthlySavings)} por mês.\n\nConfira todos os detalhes aqui:\n${url}`;
      const wa = whatsappUrl(lead?.phone, msg);
      window.open(wa, "_blank");
      save({
        silent: true,
        extra: {
          public_token: token,
          ...(draft ? { status: "enviada", sent_at: new Date().toISOString(), valid_until: addDays(inputs!.validityDays) } : {})
        }
      }).then((saved) => {
        if (saved && draft) {
          reward("envio", saved.id);
          const sb = supabase();
          const isUuid = (val?: string | null) => typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
          const validUserId = isUuid(user?.id) ? (user?.id as string) : "7dacc88f-9ebd-4710-a1be-0647841db24a";
          try {
            Promise.resolve(sb.from("activities").insert({ opportunity_id: saved.lead_id, type: "proposta", content: `Proposta #${saved.number} enviada via WhatsApp`, created_by: validUserId })).catch(() => {});
          } catch (_) {}
          logCrmNote(saved.lead_id, `📤 Proposta solar #${saved.number} enviada ao cliente via WhatsApp.`);
          if (lead && ["Lead", "Qualificado"].includes(lead.status)) {
            Promise.resolve(sb.from("opportunities").update({ status: "Proposta" }).eq("id", lead.id)).catch(() => {});
          }
        }
      });
      return;
    }
  }

  async function saveAsKit() {
    if (!inputs) return;
    const name = prompt("Nome do kit", `${fmtNum(pricing!.powerKwp, 2)} kWp ${inputs.moduleBrand} + ${inputs.inverterBrand}`.trim());
    if (!name) return;
    const kit: KitPreset = {
      id: crypto.randomUUID(),
      name,
      kitPrice: inputs.kitPrice,
      moduleBrand: inputs.moduleBrand,
      moduleModel: inputs.moduleModel,
      modulePowerW: inputs.modulePowerW,
      moduleQty: inputs.moduleQty,
      inverterBrand: inputs.inverterBrand,
      inverterModel: inputs.inverterModel,
      inverterPowerKw: inputs.inverterPowerKw,
      inverterQty: inputs.inverterQty,
      structureType: inputs.structureType,
      moduleImage: inputs.moduleImage,
      inverterImage: inputs.inverterImage,
    };
    const { error } = await supabase().from("settings").upsert({ id: 1, data: toStoredSettings({ ...settings, kits: [kit, ...settings.kits] }) });
    if (error) toast.error(error.message);
    else toast.success("Kit salvo! Ele aparece em “Usar um kit salvo”.");
  }

  // A conta é sempre derivada do consumo: consumo × tarifa + iluminação pública (fonte única da verdade).
  const billValue = inputs.consumptionKwh > 0 && inputs.tariff > 0 ? Math.round(inputs.consumptionKwh * inputs.tariff + inputs.publicLighting) : 0;
  const status = proposal ? PROPOSAL_STATUS[proposal.status] : null;
  const suggested = energy.requiredModulesForConsumption;
  const inverterHint =
    pricing.powerKwp > 0
      ? `Para ${fmtNum(pricing.powerKwp, 2)} kWp, um inversor entre ${fmtNum(pricing.powerKwp / 1.35, 1)} e ${fmtNum(pricing.powerKwp / 1.05, 1)} kW é o ideal (relação CC/CA 1,05–1,35).`
      : "";

  return (
    <div className="animate-fade-up pb-[calc(9rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Cabeçalho */}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link to="/propostas" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-900 text-zinc-400 shadow-xl shadow-black/20 ring-1 ring-white/10 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-xl font-semibold tracking-tight sm:text-2xl">{proposal ? `Orçamento #${proposal.number}` : "Novo orçamento"}</h1>
              {status && <Badge className={status.cls}>{status.label}</Badge>}
              {proposal && <ViewStatus id={proposal.id} />}
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-zinc-400">
              {saving ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-lime-400" /> Salvando…
                </>
              ) : dirty ? (
                proposal ? (
                  <span className="text-amber-400/90 flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                    Salvando alterações…
                  </span>
                ) : (
                  <span className="text-zinc-300">
                    Clique em <b className="text-lime-400 font-medium">Salvar orçamento</b> para gerar a proposta
                  </span>
                )
              ) : proposal ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" /> Salvo automaticamente
                </>
              ) : (
                "Preencha os dados e clique em Salvar orçamento"
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {proposal && (
            <>
              <Button variant="secondary" onClick={() => share("open")}>
                <ExternalLink className="h-4 w-4" /> Ver proposta
              </Button>
              <Button variant="secondary" onClick={() => share("copy")}>
                <Copy className="h-4 w-4" /> Copiar link
              </Button>
              <Button
                variant="secondary"
                title="Criar uma cópia deste orçamento (ex.: opção B para o cliente)"
                onClick={async () => {
                  if (dirty) await save({ silent: true });
                  try {
                    const copy = await duplicateProposal(proposal.id, user?.id || "usr_admin_arthur");
                    toast.success(`Cópia criada: #${copy.number}`);
                    navigate(`/propostas/${copy.id}`);
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Não foi possível duplicar");
                  }
                }}
              >
                <CopyPlus className="h-4 w-4" /> Duplicar
              </Button>
              <Button variant="secondary" onClick={() => share("whatsapp")} className="text-emerald-300">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </Button>
              {proposal.status === "aceita" && (
                <Button onClick={() => setContractOpen(true)} data-testid="abrir-gerar-contrato">
                  <FileSignature className="h-4 w-4" /> Gerar contrato
                </Button>
              )}
            </>
          )}
          {proposal && <GenerateContractModal proposalId={proposal.id} open={contractOpen} onClose={() => setContractOpen(false)} />}
          
          <Button variant="secondary" onClick={exportPdf} loading={exporting} className="hidden lg:inline-flex">
            <FileText className="h-4 w-4" /> Exportar PDF
          </Button>

          <Button onClick={() => save()} loading={saving} className="hidden lg:inline-flex">
            {proposal ? "Salvar" : "Salvar orçamento"}
          </Button>
        </div>
      </div>

      <StepNav
        steps={[
          { id: "sec-cliente", label: "Cliente", done: !!leadId },
          { id: "sec-conta", label: "Conta de luz", done: inputs.consumptionKwh > 0 && inputs.tariff > 0 },
          { id: "sec-kit", label: "Kit", done: inputs.kitPrice > 0 && inputs.moduleQty > 0 && inputs.modulePowerW > 0 },
          { id: "sec-instalacao", label: "Instalação", done: inputs.laborPerModule > 0 },
          { id: "sec-preco", label: "Preço", done: pricing.valid && pricing.finalPrice > 0 },
          { id: "sec-condicoes", label: "Condições", done: inputs.financingTerms.length > 0 },
        ]}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="grid gap-5">
          {/* Cliente */}
          <Card id="sec-cliente" className="scroll-mt-28 relative z-30">
            <CardHeader icon={<User className="h-[18px] w-[18px]" />} title="1. Cliente" subtitle="Quem vai receber a proposta" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Cliente *" className="sm:col-span-2">
                <LeadPicker
                  leads={leads ?? []}
                  failed={!!leadsError}
                  value={leadId}
                  onChange={(id: string) => {
                    // Em orçamento novo, os dados de consumo do novo cliente substituem os anteriores.
                    if (!proposal) leadAppliedFor.current = null;
                    setLeadId(id);
                    setDirty(true);
                  }}
                  onTypedNameChange={setTypedClientName}
                  onNew={() => setShowNewLead(true)}
                />
              </Field>
              {lead && <LeadFacts lead={lead} />}
              <Field label="Título da proposta (opcional)" className="sm:col-span-2">
                <Input value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} placeholder="Ex.: Residência — Telhado principal" />
              </Field>
            </div>
          </Card>

          {/* Conta de luz */}
          <Card id="sec-conta" className="scroll-mt-28">
            <CardHeader icon={<Receipt className="h-[18px] w-[18px]" />} title="2. Conta de luz" subtitle="Base da economia real — já considera fio B (Lei 14.300), taxa mínima e iluminação pública" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field
                label="Valor médio da conta de luz"
                hint={lead?.avg_bill ? <>Conta informada no CRM: <b className="text-zinc-200">{brl(lead.avg_bill)}</b></> : "Total da fatura, já com iluminação pública"}
              >
                <MoneyInput
                  value={billValue || null}
                  digits={0}
                  placeholder="Ex.: 450"
                  onChange={(v) => {
                    if (inputs.tariff > 0) set("consumptionKwh", Math.round(Math.max(0, v - inputs.publicLighting) / inputs.tariff));
                  }}
                />
              </Field>
              <Field label="Consumo médio mensal" hint="Média dos últimos 12 meses da fatura">
                <NumberInput value={inputs.consumptionKwh} onChange={(v) => set("consumptionKwh", v)} suffix="kWh" digits={0} />
              </Field>
              <Field
                label="Tarifa cheia (com impostos)"
                hint={
                  Math.abs(inputs.tariff - MACEIO_TARIFF) > 0.005 ? (
                    <button type="button" onClick={() => set("tariff", MACEIO_TARIFF)} className="font-semibold text-lime-300 hover:text-lime-200">
                      Usar Equatorial AL (Maceió): {brl(MACEIO_TARIFF)}/kWh
                    </button>
                  ) : (
                    "Equatorial Alagoas · Maceió (TE + TUSD + impostos)"
                  )
                }
              >
                <NumberInput value={inputs.tariff} onChange={(v) => set("tariff", v)} prefix="R$" suffix="/kWh" digits={2} />
              </Field>
              <Field label="Iluminação pública (CIP)" hint="Valor da CIP na fatura — continua na conta mesmo com solar">
                <MoneyInput value={inputs.publicLighting} onChange={(v) => set("publicLighting", v)} />
              </Field>
              <BillMath consumption={inputs.consumptionKwh} tariff={inputs.tariff} lighting={inputs.publicLighting} />
              <Field label="Fio B da distribuidora" hint={`Em ${new Date().getFullYear()} o cliente paga ${fmtNum(energy.fioBPct * 100)}% do fio B sobre a energia compensada`}>
                <NumberInput value={inputs.fioBTariff} onChange={(v) => set("fioBTariff", v)} prefix="R$" suffix="/kWh" digits={3} />
              </Field>
              <Field label="Tipo de ligação" hint={`Taxa mínima: ${energy.availabilityKwh} kWh (${brl(energy.availabilityKwh * inputs.tariff)})`}>
                <Segmented
                  className="w-full [&>button]:flex-1"
                  value={inputs.connectionType}
                  onChange={(v) => set("connectionType", v)}
                  options={[
                    { value: "mono", label: "Mono" },
                    { value: "bi", label: "Bifásica" },
                    { value: "tri", label: "Trifásica" },
                  ]}
                />
              </Field>
              {equatorialInvalid && (
                <div className="sm:col-span-2">
                  <EquatorialAlert inverterTotalKw={inverterTotalKw} onApply={applyTrifasicoEquatorial} />
                </div>
              )}
              <Field label="Consumo durante o dia (simultaneidade)" hint="Energia usada na hora em que é gerada não paga fio B" className="sm:col-span-2">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SIMULTANEITY.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => set("selfConsumption", o.value)}
                      className={cx(
                        "rounded-xl px-3 py-2.5 text-left ring-1 transition",
                        inputs.selfConsumption === o.value ? "bg-lime-400 text-zinc-950 ring-lime-400" : "bg-zinc-900 text-zinc-200 ring-white/10 hover:ring-white/20",
                      )}
                    >
                      <p className="text-sm font-semibold">
                        {o.emoji} {o.value}%
                      </p>
                      <p className={cx("text-[11px]", inputs.selfConsumption === o.value ? "text-zinc-800" : "text-zinc-400")}>{o.label}</p>
                    </button>
                  ))}
                </div>
              </Field>
              <BillPreview energy={energy} inputs={inputs} />
            </div>
          </Card>

          {/* Equipamentos */}
          <Card id="sec-kit" className="scroll-mt-28">
            <CardHeader
              icon={<SunMedium className="h-[18px] w-[18px]" />}
              title="3. Kit fotovoltaico"
              subtitle="Equipamentos e preço do distribuidor"
              action={
                <Button size="sm" variant="ghost" onClick={saveAsKit} disabled={!inputs.moduleQty || !inputs.modulePowerW}>
                  <BookmarkPlus className="h-3.5 w-3.5" /> Salvar como kit
                </Button>
              }
            />
            <div className="grid gap-5 px-5 pb-5">
              {settings.kits.length > 0 && (
                <Field label="Usar um kit salvo">
                  <Select
                    value=""
                    onChange={(e) => {
                      const k = settings.kits.find((x) => x.id === e.target.value);
                      if (!k) return;
                      const needsTri = requiresTrifasicoEquatorial(k.inverterPowerKw, k.inverterQty);
                      setInputs((i) =>
                        i && {
                          ...i,
                          kitPrice: k.kitPrice,
                          moduleBrand: k.moduleBrand,
                          moduleModel: k.moduleModel,
                          modulePowerW: k.modulePowerW,
                          moduleQty: k.moduleQty,
                          inverterBrand: k.inverterBrand,
                          inverterModel: k.inverterModel,
                          inverterPowerKw: k.inverterPowerKw,
                          inverterQty: k.inverterQty,
                          structureType: k.structureType,
                          moduleImage: k.moduleImage || i.moduleImage,
                          inverterImage: k.inverterImage || i.inverterImage,
                          ...(needsTri ? { connectionType: "tri" as const } : {}),
                        },
                      );
                      setDirty(true);
                      toast.success(
                        needsTri && inputs.connectionType !== "tri"
                          ? `Kit “${k.name || "sem nome"}” aplicado (ligação ajustada para Trifásica >10 kW)`
                          : `Kit “${k.name || "sem nome"}” aplicado`,
                      );
                    }}
                  >
                    <option value="">Escolha um kit para preencher tudo…</option>
                    {settings.kits.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name || "Kit sem nome"} · {fmtNum((k.modulePowerW * k.moduleQty) / 1000, 2)} kWp · {brl(k.kitPrice, 0)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Preço do kit">
                <MoneyInput value={inputs.kitPrice} onChange={(v) => set("kitPrice", v)} className="[&_input]:h-12 [&_input]:text-lg [&_input]:font-semibold" />
              </Field>

              <div className="rounded-2xl bg-black/20 p-4 ring-1 ring-white/5">
                <p className="mb-3 text-xs font-bold tracking-wider text-zinc-400 uppercase">Módulos (placas)</p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Marca" className="sm:col-span-2">
                    <Input list="module-brands" value={inputs.moduleBrand} onChange={(e) => set("moduleBrand", e.target.value)} placeholder="Ex.: JA Solar" />
                  </Field>
                  <Field label="Potência">
                    <NumberInput value={inputs.modulePowerW} onChange={(v) => set("modulePowerW", v)} suffix="W" digits={0} />
                  </Field>
                  <Field label="Quantidade">
                    <Stepper value={inputs.moduleQty} onChange={(v) => set("moduleQty", v)} />
                  </Field>
                  <div className="flex flex-wrap items-center gap-1.5 sm:col-span-4">
                    <span className="mr-1 text-xs text-zinc-400">Potências comuns:</span>
                    {MODULE_POWERS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => set("modulePowerW", w)}
                        className={cx(
                          "h-7 rounded-lg px-2.5 text-xs font-semibold ring-1 transition max-sm:h-11",
                          inputs.modulePowerW === w ? "bg-lime-400 text-zinc-950 ring-lime-400" : "bg-zinc-900 text-zinc-300 ring-white/10 hover:ring-white/20",
                        )}
                      >
                        {w} W
                      </button>
                    ))}
                  </div>
                  <Field label="Modelo (opcional)" className="sm:col-span-4">
                    <Input value={inputs.moduleModel} onChange={(e) => set("moduleModel", e.target.value)} placeholder="Ex.: JAM72D40 Bifacial" />
                  </Field>
                </div>
                {suggested > 0 && inputs.modulePowerW > 0 && suggested !== inputs.moduleQty && (
                  <button
                    type="button"
                    onClick={() => set("moduleQty", suggested)}
                    className="mt-3 flex w-full items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2.5 text-left text-[13px] text-zinc-300 ring-1 ring-lime-400/30 transition hover:ring-lime-400/50"
                  >
                    <Sparkles className="h-4 w-4 shrink-0 text-lime-300" />
                    <span>
                      Para compensar {fmtNum(inputs.consumptionKwh)} kWh/mês, o ideal são <b className="text-white">{suggested} placas</b> (
                      {fmtNum((suggested * inputs.modulePowerW) / 1000, 2)} kWp).
                    </span>
                    <span className="ml-auto font-semibold text-lime-400">Aplicar</span>
                  </button>
                )}
              </div>

              <div className="rounded-2xl bg-black/20 p-4 ring-1 ring-white/5">
                <p className="mb-3 text-xs font-bold tracking-wider text-zinc-400 uppercase">Inversor</p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Marca" className="sm:col-span-2">
                    <Input list="inverter-brands" value={inputs.inverterBrand} onChange={(e) => set("inverterBrand", e.target.value)} placeholder="Ex.: Growatt" />
                  </Field>
                  <Field label="Potência">
                    <Select value={inputs.inverterPowerKw || ""} onChange={(e) => set("inverterPowerKw", Number(e.target.value))}>
    <option value="" disabled>Selecione</option>
    {INVERTER_POWERS.map(p => <option key={p} value={p}>{p} kW</option>)}
  </Select>
                  </Field>
                  <Field label="Quantidade">
                    <Stepper value={inputs.inverterQty} min={1} onChange={(v) => set("inverterQty", v)} />
                  </Field>
                  <Field label="Modelo (opcional)" className="sm:col-span-2">
                    <Input value={inputs.inverterModel} onChange={(e) => set("inverterModel", e.target.value)} placeholder="Ex.: MIN 6000TL-X" />
                  </Field>
                  {inverterHint && (
                    <p className="flex items-center gap-1.5 text-xs text-zinc-400 sm:col-span-4">
                      <Sparkles className="h-3.5 w-3.5 text-lime-300" /> {inverterHint}
                    </p>
                  )}
                  {equatorialInvalid && (
                    <div className="sm:col-span-4">
                      <EquatorialAlert inverterTotalKw={inverterTotalKw} onApply={applyTrifasicoEquatorial} />
                    </div>
                  )}
                  <Field label="Estrutura / telhado" className="sm:col-span-2">
                    <Select value={inputs.structureType} onChange={(e) => set("structureType", e.target.value)}>
                      {ROOF_TYPES.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </div>

              <div className="rounded-2xl bg-black/20 p-4 ring-1 ring-white/5">
                <p className="mb-1 text-xs font-bold tracking-wider text-zinc-400 uppercase">Fotos reais dos equipamentos</p>
                <p className="mb-3 text-xs text-zinc-400">Aparecem na proposta. Sem foto, usamos uma imagem ilustrativa do produto.</p>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Placas">
                    <ImageField value={inputs.moduleImage} onChange={(v) => set("moduleImage", v)} folder="equipamentos" label="Foto das placas" aspect="aspect-[16/10]" />
                  </Field>
                  <Field label="Inversor">
                    <ImageField value={inputs.inverterImage} onChange={(v) => set("inverterImage", v)} folder="equipamentos" label="Foto do inversor" aspect="aspect-[16/10]" />
                  </Field>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Pill label="Potência do sistema" value={`${fmtNum(pricing.powerKwp, 2)} kWp`} />
                <Pill label="Geração média" value={`${fmtNum(energy.monthlyGeneration)} kWh/mês`} />
                <Pill label="Inversor total" value={`${fmtNum(pricing.inverterTotalKw, 1)} kW`} />
              </div>
            </div>
            <datalist id="module-brands">{MODULE_BRANDS.map((b) => <option key={b} value={b} />)}</datalist>
            <datalist id="inverter-brands">{INVERTER_BRANDS.map((b) => <option key={b} value={b} />)}</datalist>
          </Card>

          {/* Custos */}
          <Card id="sec-instalacao" className="scroll-mt-28">
            <CardHeader icon={<Hammer className="h-[18px] w-[18px]" />} title="4. Instalação" subtitle="Mão de obra, material elétrico e outros custos" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Mão de obra por placa" hint={<Calc>{fmtNum(inputs.moduleQty)} placas × {brl(inputs.laborPerModule)} = <b>{brl(inputs.laborPerModule * inputs.moduleQty)}</b></Calc>}>
                <MoneyInput value={inputs.laborPerModule} onChange={(v) => set("laborPerModule", v)} />
              </Field>
              <Field label="Material elétrico por kWp" hint={<Calc>{fmtNum(pricing.powerKwp, 2)} kWp × {brl(inputs.electricalPerKwp)} = <b>{brl(inputs.electricalPerKwp * pricing.powerKwp)}</b></Calc>}>
                <MoneyInput value={inputs.electricalPerKwp} onChange={(v) => set("electricalPerKwp", v)} />
              </Field>
              <div className="sm:col-span-2">
                <p className="mb-2 text-[13px] font-medium text-zinc-300">Outros custos</p>
                <div className="grid gap-2">
                  {inputs.extraCosts.map((c, idx) => (
                    <div key={c.id} className="flex gap-2">
                      <Input
                        value={c.label}
                        placeholder="Descrição (ex.: projeto e homologação)"
                        onChange={(e) => set("extraCosts", inputs.extraCosts.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                      />
                      <MoneyInput className="w-44 shrink-0" value={c.value} onChange={(v) => set("extraCosts", inputs.extraCosts.map((x, i) => (i === idx ? { ...x, value: v } : x)))} />
                      <Button variant="ghost" size="icon" type="button" onClick={() => set("extraCosts", inputs.extraCosts.filter((_, i) => i !== idx))} aria-label="Remover">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" type="button" onClick={() => set("extraCosts", [...inputs.extraCosts, { id: crypto.randomUUID(), label: "", value: 0 }])}>
                      <Plus className="h-3.5 w-3.5" /> Adicionar custo
                    </Button>
                    {["Projeto e homologação", "Frete", "Deslocamento", "Estrutura adicional"]
                      .filter((s) => !inputs.extraCosts.some((c) => c.label === s))
                      .slice(0, 3)
                      .map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => set("extraCosts", [...inputs.extraCosts, { id: crypto.randomUUID(), label: s, value: 0 }])}
                          className="h-8 rounded-lg px-2.5 max-sm:h-11 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          + {s}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Preço */}
          <Card id="sec-preco" className="scroll-mt-28">
            <CardHeader icon={<Percent className="h-[18px] w-[18px]" />} title="5. Formação de preço" subtitle="Percentuais incidem sobre o preço final de venda" />
            <div className="grid gap-4 px-5 pb-5">
              <PriceComp label="Comissão" value={inputs.commission} amount={pricing.commissionValue} onChange={(v) => set("commission", v)} />
              <PriceComp label="Impostos" value={inputs.tax} amount={pricing.taxValue} onChange={(v) => set("tax", v)} />
              <PriceComp label="Lucro" value={inputs.profit} amount={pricing.profitValue} onChange={(v) => set("profit", v)} />
              <div className="grid gap-4 border-t border-white/5 pt-4 sm:grid-cols-2">
                <Field label="Desconto ao cliente" hint="Sai do lucro">
                  <MoneyInput value={inputs.discount} onChange={(v) => set("discount", v)} />
                </Field>
              </div>
            </div>
          </Card>

          {/* Condições */}
          <Card id="sec-condicoes" className="scroll-mt-28">
            <CardHeader icon={<Wallet className="h-[18px] w-[18px]" />} title="6. Condições comerciais" subtitle="Aparecem na proposta do cliente" />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <Field label="Validade da proposta">
                <NumberInput value={inputs.validityDays} onChange={(v) => set("validityDays", v)} suffix="dias" digits={0} />
              </Field>
              <Field label="Do pagamento à homologação" hint="Cronograma da obra na proposta">
                <NumberInput value={inputs.installationDays} onChange={(v) => set("installationDays", v)} suffix="dias" digits={0} />
              </Field>
              <Field label="Taxa do financiamento">
                <NumberInput value={inputs.financingRate} onChange={(v) => set("financingRate", v)} suffix="% a.m." />
              </Field>
              <Field label="Cartão de crédito">
                <div className="flex gap-2">
                  <NumberInput className="flex-1" value={inputs.cardInstallments} onChange={(v) => set("cardInstallments", v)} suffix="x" digits={0} />
                  <NumberInput className="flex-1" value={inputs.cardRate} onChange={(v) => set("cardRate", v)} suffix="% a.m." />
                </div>
              </Field>
              <Field label="Prazos do financiamento" className="sm:col-span-2">
                <div className="flex flex-wrap gap-2">
                  {TERMS.map((t) => {
                    const on = inputs.financingTerms.includes(t);
                    return (
                      <button
                        type="button"
                        key={t}
                        onClick={() => set("financingTerms", on ? inputs.financingTerms.filter((x) => x !== t) : [...inputs.financingTerms, t].sort((a, b) => a - b))}
                        className={cx("h-8 rounded-lg px-3 text-[13px] font-semibold ring-1 transition max-sm:h-11", on ? "bg-lime-400 text-zinc-950 ring-lime-400" : "bg-zinc-900 text-zinc-400 ring-white/10 hover:ring-white/20")}
                      >
                        {t}x
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Observações de pagamento (aparece na proposta)" className="sm:col-span-2">
                <Textarea value={inputs.paymentNotes} onChange={(e) => set("paymentNotes", e.target.value)} placeholder="Ex.: 50% de entrada e 50% na instalação. Aceitamos PIX, boleto e cartão." />
              </Field>
              <Field label="Anotações internas (não aparece na proposta)" className="sm:col-span-2">
                <Textarea value={inputs.notes} onChange={(e) => set("notes", e.target.value)} />
              </Field>
            </div>
          </Card>

          {/* Premissas */}
          <Collapsible icon={<Settings2 className="h-[18px] w-[18px]" />} title="Premissas técnicas" subtitle="Irradiação, perdas e projeções financeiras">
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-3">
              <Field label="Fator de geração" hint="Geração média (kWh/kWp/mês)">
    <NumberInput value={inputs.generationFactor} onChange={(v) => set("generationFactor", v)} suffix="kWh/kWp" />
  </Field>
              
              <Field label="Reajuste da tarifa">
                <NumberInput value={inputs.tariffIncrease} onChange={(v) => set("tariffIncrease", v)} suffix="% a.a." digits={1} />
              </Field>
              <Field label="Degradação dos módulos">
                <NumberInput value={inputs.degradation} onChange={(v) => set("degradation", v)} suffix="% a.a." digits={1} />
              </Field>
            </div>
          </Collapsible>
        </div>

        {/* Checkout desktop */}
        <aside className="hidden lg:block">
          <div className="sticky top-8 grid gap-4">
            <Checkout inputs={inputs} pricing={pricing} energy={energy} />
            {proposal && <TrackingCard proposalId={proposal.id} />}
            <p className="px-2 text-center text-xs text-zinc-400">
              <Receipt className="mr-1 inline h-3.5 w-3.5" />
              Na proposta do cliente aparece somente o <b>preço final</b>.
            </p>
          </div>
        </aside>
      </div>

      {/* Barra mobile */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-white/10 bg-zinc-900/95 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => setSheet(true)} className="min-w-0 flex-1 text-left">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-zinc-400">
              Preço final <ChevronDown className="h-3 w-3 rotate-180" />
            </p>
            <p className="tnum font-display text-xl font-semibold tracking-tight">{pricing.valid ? brl(pricing.finalPrice) : "—"}</p>
          </button>
          
          <Button variant="secondary" onClick={exportPdf} loading={exporting}>
            PDF
          </Button>

          <Button variant="secondary" onClick={() => setSheet(true)}>
            <FileText className="h-4 w-4" /> Detalhes
          </Button>
          <Button onClick={() => save()} loading={saving}>
            Salvar
          </Button>
        </div>
      </div>

      {showNewLead && (
        <NewLeadModal
          onClose={() => setShowNewLead(false)}
          onCreated={(id) => {
            leadAppliedFor.current = null;
            setLeadId(id);
            setDirty(true);
          }}
        />
      )}

      <ReauthModal
        open={reauthOpen}
        defaultEmail={user?.email}
        onClose={() => setReauthOpen(false)}
        onSuccess={() => {
          setReauthOpen(false);
          const pending = pendingSaveOptsRef.current ?? {};
          pendingSaveOptsRef.current = null;
          setTimeout(() => {
            save(pending);
          }, 50);
        }}
      />

      {sheet && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-zinc-950/60 backdrop-blur-sm" onClick={() => setSheet(false)} />
          <div className="animate-sheet-up absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-zinc-950 pb-[env(safe-area-inset-bottom)]">
            <button onClick={() => setSheet(false)} className="absolute top-4 right-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white" aria-label="Fechar">
              <X className="h-4 w-4" />
            </button>
            <Checkout inputs={inputs} pricing={pricing} energy={energy} />
            {proposal && (
              <div className="p-4">
                <TrackingCard proposalId={proposal.id} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ subcomponentes */

function Calc({ children }: { children: ReactNode }) {
  return <span className="tnum [&_b]:font-semibold [&_b]:text-zinc-200">{children}</span>;
}

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-lime-400/[0.07] px-3 py-2.5 ring-1 ring-lime-400/20">
      <p className="text-[11px] font-medium text-lime-200/70">{label}</p>
      <p className="tnum mt-0.5 text-sm font-semibold text-white">{value}</p>
    </div>
  );
}

export function Stepper({ value, onChange, min = 0 }: { value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <div className="flex h-11 items-center rounded-xl bg-zinc-900 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-lime-400 sm:h-10">
      <button type="button" className="h-full w-9 shrink-0 text-lg text-zinc-500 hover:text-white" onClick={() => onChange(Math.max(min, (value || 0) - 1))} aria-label="Menos">
        −
      </button>
      <input
        inputMode="numeric"
        className="tnum h-full w-full min-w-0 bg-transparent text-center text-[15px] font-semibold focus:outline-none sm:text-sm"
        value={value || ""}
        placeholder="0"
        onChange={(e) => onChange(Math.max(min, parseInt(e.target.value.replace(/\D/g, "") || "0", 10)))}
      />
      <button type="button" className="h-full w-9 shrink-0 text-lg text-zinc-500 hover:text-white" onClick={() => onChange((value || 0) + 1)} aria-label="Mais">
        +
      </button>
    </div>
  );
}

export function PriceComp({ label, value, amount, onChange }: { label: string; value: PriceComponent; amount: number; onChange: (v: PriceComponent) => void }) {
  return (
    <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
      <Field label={label}>
        {value.mode === "percent" ? (
          <NumberInput value={value.value} onChange={(v) => onChange({ ...value, value: v })} suffix="%" />
        ) : (
          <MoneyInput value={value.value} onChange={(v) => onChange({ ...value, value: v })} />
        )}
      </Field>
      <Segmented<AmountMode>
        size="sm"
        className="h-10 items-center sm:h-10"
        value={value.mode}
        onChange={(mode) => onChange({ mode, value: mode === value.mode ? value.value : mode === "fixed" ? Math.round(amount) : 0 })}
        options={[
          { value: "percent", label: "%" },
          { value: "fixed", label: "R$" },
        ]}
      />
      <div className="flex h-10 items-center justify-between rounded-xl bg-zinc-800 px-3.5 ring-1 ring-white/5">
        <span className="text-xs text-zinc-400">Valor</span>
        <span className={cx("tnum text-sm font-semibold", amount < 0 ? "text-rose-600" : "text-white")}>{brl(amount)}</span>
      </div>
    </div>
  );
}

export function Collapsible({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button type="button" className="w-full text-left" onClick={() => setOpen((o) => !o)}>
        <CardHeader icon={icon} title={title} subtitle={subtitle} action={<ChevronDown className={cx("mt-2 h-5 w-5 text-zinc-500 transition", open && "rotate-180")} />} />
      </button>
      {open && children}
    </Card>
  );
}

export function LeadPicker({
  leads,
  failed,
  value,
  onChange,
  onTypedNameChange,
  onNew,
}: {
  leads: any[];
  /** A busca no banco falhou: lista vazia não quer dizer "sem clientes". */
  failed?: boolean;
  value: string | null;
  onChange: (id: string) => void;
  onTypedNameChange?: (name: string) => void;
  onNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = findLead(leads, value) ?? getLocalLeadById(value);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setIsSearching(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // Filtra por nome, cidade, telefone ou documento (CPF/CNPJ)
  const filtered = useMemo(() => {
    const query = q.toLowerCase().trim();
    if (!query) return leads.slice(0, 100);
    return leads
      .filter((l) => `${l.name} ${l.city ?? ""} ${l.phone ?? ""} ${l.document ?? ""}`.toLowerCase().includes(query))
      .slice(0, 100);
  }, [leads, q]);

  const exactMatch = useMemo(() => {
    if (!q.trim()) return true;
    return leads.some((l) => l.name.toLowerCase().trim() === q.toLowerCase().trim());
  }, [leads, q]);

  const handleSelect = (id: string) => {
    onChange(id);
    onTypedNameChange?.("");
    setOpen(false);
    setIsSearching(false);
    setQ("");
  };

  const handleQuickCreate = () => {
    const name = q.trim();
    if (!name) return;
    const newLead: CrmLead = {
      id: `lead_quick_${Date.now()}`,
      name,
      phone: null,
      email: null,
      city: "Maceió",
      state: "AL",
      address: null,
      document: null,
      status: "Lead",
      amount: 0,
      avg_bill: 450,
      consumption_kwh: 400,
      tariff: 1.10,
      connection_type: "bi",
      roof_type: "Telhado cerâmico",
      segment: "residencial",
      services: ["solar"],
    };
    saveQuickLead(newLead);
    onChange(newLead.id);
    onTypedNameChange?.(name);
    setOpen(false);
    setIsSearching(false);
    setQ("");
  };

  // Se já há cliente selecionado e não está em modo de busca ativa
  if (selected && !isSearching) {
    return (
      <div ref={ref} className="relative z-40">
        <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-900/90 p-3 ring-1 ring-white/10 hover:ring-white/20 transition">
          <div className="flex items-center gap-3 min-w-0">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime-400 font-bold text-zinc-950 text-sm shadow-md shadow-lime-400/20">
              {selected.name[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-semibold text-white">{selected.name}</p>
                <span className={cx(
                  "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider",
                  selected.isClient ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/20" : "bg-lime-500/15 text-lime-400 border border-lime-500/20"
                )}>
                  {selected.isClient ? "Cliente" : "Lead"}
                </span>
              </div>
              <p className="truncate text-xs text-zinc-400 mt-0.5">
                {[selected.city, selected.document, formatPhone(selected.phone)].filter(Boolean).join(" · ") || "Sem contato adicional"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIsSearching(true);
                setOpen(true);
                setTimeout(() => inputRef.current?.focus(), 50);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-800 transition ring-1 ring-white/10"
            >
              Trocar
            </button>
            <button
              type="button"
              onClick={() => {
                onChange("");
                onTypedNameChange?.("");
              }}
              title="Remover cliente"
              className="rounded-lg p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Modo de busca e seleção / digitação direta
  return (
    <div ref={ref} className="relative z-40">
      <div className="relative flex h-12 w-full items-center gap-2 rounded-xl bg-zinc-900 px-3.5 ring-1 ring-white/10 transition focus-within:ring-2 focus-within:ring-lime-400 focus-within:ring-offset-1 focus-within:ring-offset-zinc-950">
        <Search className="h-4 w-4 text-zinc-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={q}
          onChange={(e) => {
            const val = e.target.value;
            setQ(val);
            onTypedNameChange?.(val);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const query = q.trim();
              if (!query) return;
              const match = leads.find((l) => l.name.toLowerCase().trim() === query.toLowerCase());
              if (match) {
                handleSelect(match.id);
              } else {
                handleQuickCreate();
              }
            }
          }}
          onBlur={() => {
            if (q.trim()) {
              onTypedNameChange?.(q.trim());
            }
          }}
          onFocus={() => setOpen(true)}
          placeholder="Digite o nome do cliente ou selecione na lista..."
          className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
        />
        {q && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              onTypedNameChange?.("");
            }}
            className="grid place-items-center text-zinc-400 hover:text-white p-1 max-sm:-my-2 max-sm:h-11 max-sm:w-9"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="grid place-items-center text-zinc-400 hover:text-white p-1 max-sm:-my-2 max-sm:h-11 max-sm:w-9"
          aria-label="Abrir lista de clientes"
        >
          <ChevronDown className={cx("h-4 w-4 transition-transform duration-200", open && "rotate-180")} />
        </button>
      </div>

      {open && (
        <div className="animate-fade-up absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl bg-zinc-900 shadow-2xl shadow-black/60 ring-1 ring-white/10 backdrop-blur-md">
          {/* Header de contagem */}
          <div className="flex items-center justify-between border-b border-white/5 px-3.5 py-2 text-[11px] text-zinc-400 bg-zinc-950/40">
            <span>
              {q.trim()
                ? `${filtered.length} ${filtered.length === 1 ? "resultado" : "resultados"} para "${q.trim()}"`
                : `${leads.length} clientes e leads disponíveis (Ordem A-Z)`}
            </span>
            <span className="text-[10px] font-mono text-zinc-500 uppercase">Ordem A-Z</span>
          </div>

          {/* Opção de criação rápida com o nome digitado */}
          {q.trim() && !exactMatch && (
            <button
              type="button"
              onClick={handleQuickCreate}
              className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-semibold text-lime-400 bg-lime-400/10 hover:bg-lime-400/20 border-b border-white/5 transition"
            >
              <Sparkles className="h-4 w-4 text-lime-400 shrink-0" />
              <span className="truncate">
                Usar <b>"{q.trim()}"</b> nesta proposta (Criar na hora)
              </span>
            </button>
          )}

          {/* Lista de clientes */}
          <div className="max-h-72 overflow-y-auto p-1.5 custom-scrollbar">
            {filtered.map((l) => {
              const isCurr = l.id === value;
              return (
                <button
                  type="button"
                  key={l.id}
                  onClick={() => handleSelect(l.id)}
                  className={cx(
                    "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-zinc-800",
                    isCurr && "bg-lime-400/10 text-white"
                  )}
                >
                  <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-zinc-800 text-xs font-bold text-zinc-300">
                    {l.name[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-zinc-200">{l.name}</p>
                      <span className={cx(
                        "px-1 py-0.2 text-[9px] rounded font-semibold",
                        l.isClient ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-800 text-zinc-400"
                      )}>
                        {l.isClient ? "Cliente" : "Lead"}
                      </span>
                    </div>
                    <p className="truncate text-xs text-zinc-400">
                      {[l.city, formatPhone(l.phone), l.consumption_kwh ? `${fmtNum(l.consumption_kwh)} kWh/mês` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {isCurr && <Check className="h-4 w-4 text-lime-400 shrink-0" />}
                </button>
              );
            })}

            {!filtered.length && !q.trim() && (
              <p className="px-3 py-6 text-center text-sm text-zinc-400">{failed ? "Não foi possível carregar os clientes. Digite o nome para continuar." : "Nenhum cliente cadastrado no sistema"}</p>
            )}

            {!filtered.length && q.trim() && (
              <div className="px-3 py-5 text-center text-sm text-zinc-400">
                <p>{failed && !leads.length ? "Não foi possível carregar os clientes." : "Nenhum cliente cadastrado com esse nome."}</p>
                <p className="text-xs text-zinc-500 mt-1">Clique na opção acima para usar "{q.trim()}" diretamente.</p>
              </div>
            )}
          </div>

          {/* Ação de cadastro completo */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setIsSearching(false);
              onNew();
            }}
            className="flex w-full items-center justify-center gap-2 border-t border-white/5 bg-zinc-950/60 px-4 py-3 text-xs font-semibold text-lime-400 hover:bg-lime-400/10 transition"
          >
            <Plus className="h-4 w-4" /> Cadastrar novo lead completo no CRM
          </button>
        </div>
      )}
    </div>
  );
}

function focusSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Mostra a conta reconstruída a partir do consumo, para o vendedor conferir com a fatura. */
function BillMath({ consumption, tariff, lighting }: { consumption: number; tariff: number; lighting: number }) {
  if (!consumption || !tariff) return null;
  return (
    <div className="tnum flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-[13px] text-zinc-400 ring-1 ring-white/5 sm:col-span-2">
      <Receipt className="h-3.5 w-3.5 text-lime-300" />
      <span>
        {fmtNum(consumption)} kWh × {brl(tariff)} = <b className="text-zinc-200">{brl(consumption * tariff)}</b>
      </span>
      <span>+ iluminação pública {brl(lighting)}</span>
      <span className="ml-auto font-semibold text-white">= {brl(consumption * tariff + lighting)}/mês</span>
    </div>
  );
}

/** Resumo do cliente selecionado (dados que vieram do CRM). */
function LeadFacts({ lead }: { lead: CrmLead }) {
  const services = servicesOf(lead);
  const facts = [
    lead.avg_bill ? `Conta ${brl(lead.avg_bill, 0)}` : null,
    lead.consumption_kwh ? `${fmtNum(lead.consumption_kwh)} kWh/mês` : null,
    lead.roof_type,
    lead.city,
  ].filter(Boolean);
  if (!services.length && !facts.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
      {services.map((sv) => (
        <Badge key={sv.id} className={sv.badge}>
          <sv.icon className="h-3 w-3" /> {sv.short}
        </Badge>
      ))}
      {facts.map((f) => (
        <span key={f as string} className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-zinc-300 ring-1 ring-white/10">
          {f}
        </span>
      ))}
    </div>
  );
}

function EquatorialAlert({ inverterTotalKw, onApply }: { inverterTotalKw: number; onApply: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <p className="font-semibold text-amber-200">Regra Equatorial: ligação trifásica obrigatória</p>
          <p className="mt-0.5 text-amber-100/80">
            A potência total do inversor ({fmtNum(inverterTotalKw, 1)} kW) supera 10 kW e exige padrão trifásico (100 kWh de disponibilidade) antes de enviar a proposta.
          </p>
        </div>
      </div>
      <Button type="button" size="sm" onClick={onApply} className="shrink-0 self-start sm:self-center">
        Aplicar Trifásica
      </Button>
    </div>
  );
}

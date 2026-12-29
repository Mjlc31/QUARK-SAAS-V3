"use client";

import { Calculator, Download, PlugZap, Copy, FileText, MessageCircle, MoreHorizontal, Search, Trash2, Building2, TrendingUp, Wallet, Trophy, ArrowUpRight } from "lucide-react";
import { SettingsModal } from "../components/proposal/SettingsModal";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Badge, Button, Card, Empty, Input, PageHeader, Segmented, Skeleton, cx } from "@/components/ui";
import { PRODUCTS, PROPOSAL_STATUS, productOf } from "@/lib/constants";
import { SOLAR_SEND_ERROR, canSendProposal } from "@/lib/proposal-rules";
import { proposalSummary } from "@/lib/proposal-summary";
import { formatDate, formatDateTime, whatsappUrl } from "@/lib/format";
import { LoadError } from "@/components/LoadError";
import { must, useLive } from "@/lib/live";
import { brl, fmtNum } from "@/lib/pricing";
import { downloadCsv, today } from "@/lib/csv";
import { Mantra } from "@/components/app/mantra";
import { supabase, filterRealProposals } from "@/lib/supabase/client";
import { acimaDaBarra } from "@/lib/above-bar";
import { ViewsPill } from "@/components/ProposalViews";
import { ViewStatus } from "@/components/proposal/ViewStatus";
import { fetchProposalViews, type ProposalView } from "@/lib/proposal-tracking";
import type { Product, Proposal, ProposalStatus } from "@/lib/types";
import { useAuth } from "@/contexts/AuthContext";
import { duplicateProposal, isProposalAuthError, rescueLocalProposalEdits } from "@/lib/proposal-actions";

type Filter = "todas" | ProposalStatus;

export default function ProposalsPage() {
  return (
    <Suspense>
      <Proposals />
    </Suspense>
  );
}

function Proposals() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [params] = useSearchParams();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("todas");
  const [product, setProduct] = useState<"todos" | Product>(params.get("tipo") === "save" ? "save" : params.get("tipo") === "solar" ? "solar" : "todos");
  useEffect(() => {
    const t = params.get("tipo");
    setProduct(t === "save" ? "save" : t === "solar" ? "solar" : "todos");
  }, [params]);
  useEffect(() => {
    rescueLocalProposalEdits()
      .then((n) => n > 0 && toast.success(`${n} orçamento(s) com edição pendente gravado(s) no banco`))
      .catch(() => {});
  }, []);

  const { data: rawData, loading: liveLoading, error, reload } = useLive(
    async () => {
      // Última alteração primeiro: orçamento editado agora sobe para o topo
      let rawProposals: any[] = [];
      try {
        let { data: rpcData, error: rpcErr } = await supabase().rpc("get_proposals", { p_limit: 100 });
        if (rpcErr && isProposalAuthError(rpcErr)) {
          const { data: ref } = await supabase().auth.refreshSession();
          if (ref?.session?.access_token) {
            const retried = await supabase().rpc("get_proposals", { p_limit: 100 });
            rpcData = retried.data;
            rpcErr = retried.error;
          }
        }
        if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
          rawProposals = rpcData;
        }
      } catch (_) {}

      if (rawProposals.length === 0) {
        // Falha vira erro na tela; lista vazia só quando o banco respondeu vazio.
        rawProposals = must(await supabase().from("proposals").select("*").is("deleted_at", null).order("updated_at", { ascending: false }).limit(100)) ?? [];
      }
      const proposals = filterRealProposals(rawProposals);
      // Garante que o orçamento editado mais recentemente fique rigorosamente no topo
      proposals.sort((a, b) => {
        const timeA = new Date(a.updated_at || a.created_at || 0).getTime();
        const timeB = new Date(b.updated_at || b.created_at || 0).getTime();
        return timeB - timeA;
      });
      const leadIds = [...new Set(proposals.map((p) => p.lead_id || (p as any).opportunity_id).filter(Boolean))];
      
      let leadsData: any[] = [];
      if (leadIds.length > 0) {
        try {
          const res = await supabase().from("opportunities").select("id, title, client_name, city, phone").in("id", leadIds);
          if (res?.data) leadsData = res.data;
        } catch (_) {}
      }

      let views: ProposalView[] = [];
      try {
        views = await fetchProposalViews(proposals.map((p) => String(p.id)));
      } catch (_) {}

      const leadsMap = new Map((leadsData || []).map((l: any) => [l.id, l]));

      return proposals.map((p: any) => {
        const linkedLead = leadsMap.get(p.lead_id) || leadsMap.get(p.opportunity_id);
        const name =
          p.client_name ||
          p.lead?.name ||
          linkedLead?.title ||
          linkedLead?.client_name ||
          p.data?.lead?.name ||
          p.data?.clientName ||
          (p.title ? p.title.replace(/^Proposta Solar\s*—\s*/i, "") : "") ||
          'Cliente';
        const city = p.city || p.lead?.city || linkedLead?.city || p.data?.lead?.city || p.data?.city || null;
        const phone = p.phone || p.lead?.phone || linkedLead?.phone || p.data?.lead?.phone || p.data?.phone || null;
        return {
          ...p,
          client_name: name,
          views: views.filter((v) => v.proposal_id === String(p.id)),
          lead: { id: p.lead_id || p.opportunity_id || linkedLead?.id, name, city, phone }
        };
      }) as Proposal[];
    },
    [],
    ["proposals", "proposal_views"],
    { cacheKey: "quark_proposals_list" }
  );
  const data = rawData;
  const loading = liveLoading && !data;
  const scoped = useMemo(() => (data ?? []).filter((p) => product === "todos" || productOf(p.inputs) === product), [data, product]);

  const rows = useMemo(
    () =>
      scoped.filter(
        (p) =>
          // O status "visualizada" nunca é gravado: quem diz que o cliente viu são os acessos ao link.
          (filter === "todas" || (filter === "visualizada" ? !!(p as { views?: ProposalView[] }).views?.length : p.status === filter)) &&
          `${p.number} ${p.lead?.name ?? ""} ${p.client_name ?? ""} ${(p as any).data?.lead?.name ?? ""} ${p.title ?? ""} ${p.lead?.city ?? ""}`.toLowerCase().includes(q.toLowerCase()),
      ),
    [scoped, q, filter],
  );

  const totals = useMemo(() => {
    const all = scoped;
    const open = all.filter((p) => ["enviada", "visualizada"].includes(p.status));
    const won = all.filter((p) => p.status === "aceita");
    return {
      open: open.reduce((s, p) => s + Number(p.final_price), 0),
      openCount: open.length,
      won: won.reduce((s, p) => s + Number(p.final_price), 0),
      wonCount: won.length,
      profit: won.reduce((s, p) => s + Number(p.profit_value), 0),
    };
  }, [scoped]);

  const duplicate = async (p: Proposal & { views?: ProposalView[]; deleted_at?: string | null }) => {
    try {
      const copy = await duplicateProposal(p.id, user?.id || "7dacc88f-9ebd-4710-a1be-0647841db24a");
      toast.success(`Orçamento #${copy.number} duplicado com sucesso`);
      navigate(`/propostas/${copy.id}`);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível duplicar a proposta");
    }
  };

  const remove = async (p: Proposal) => {
    if (!confirm(`Excluir o orçamento #${p.number}? Esta ação não pode ser desfeita.`)) return;
    const { error } = await supabase().from("proposals").update({ deleted_at: new Date().toISOString() }).eq("id", p.id);
    if (error) return toast.error(error.message);
    toast.success("Orçamento excluído");
  };

  return (
    <div className="animate-enter">
      <PageHeader
        title={product === "save" ? "Propostas S.A.V.E" : product === "solar" ? "Propostas solares" : "Propostas"}
        subtitle={product === "save" ? "Sistemas de abastecimento de veículo elétrico" : "Todos os orçamentos gerados, com status de envio e visualização"}
        actions={
          <>
            
            <Button variant="secondary" onClick={() => setShowSettings(true)} aria-label="Configurações">
              <Building2 className="h-4 w-4" /> <span className="hidden sm:inline">Configurações</span>
            </Button>
            {product !== "save" && (
              <Link to="/propostas/nova">

                <Button variant="sun">
                  <Calculator className="h-4 w-4" /> <span className="hidden sm:inline">Orçamento</span> Solar
                </Button>
              </Link>
            )}
            {product !== "solar" && (
              <Link to="/propostas/nova?tipo=save">
                <Button>
                  <PlugZap className="h-4 w-4" /> <span className="hidden sm:inline">Orçamento</span> S.A.V.E
                </Button>
              </Link>
            )}
            <Button
              variant="secondary"
              title="Baixar planilha (Excel) com as propostas filtradas"
              aria-label="Exportar"
              onClick={() =>
                downloadCsv(
                  `propostas-${today()}.csv`,
                  ["Nº", "Tipo", "Cliente", "Resumo", "Status", "Valor final (R$)", "Custo direto (R$)", "Lucro (R$)", "Comissão (R$)", "Visualizações", "Criada em", "Aceita em"],
                  rows.map((p) => [
                    p.number,
                    PRODUCTS[productOf(p.inputs)].short,
                    p.client_name || p.lead?.name || "—",
                    proposalSummary(p),
                    PROPOSAL_STATUS[p.status]?.label,
                    Number(p.final_price),
                    Number(p.direct_cost),
                    Number(p.profit_value),
                    Number(p.commission_value),
                    p.view_count,
                    new Date(p.created_at).toLocaleDateString("pt-BR"),
                    p.accepted_at ? new Date(p.accepted_at).toLocaleDateString("pt-BR") : "",
                  ]),
                )
              }
            >
              <Download className="h-4 w-4" /> <span className="hidden sm:inline">Exportar</span>
            </Button>
          </>
        }
      />
      <div className="hidden sm:block">
        <Mantra seed={17} />
      </div>

      <Segmented<"todos" | Product>
        className="mb-4"
        value={product}
        onChange={(v) => {
          setProduct(v);
          navigate(v === "todos" ? "/propostas" : `/propostas?tipo=${v}`, { replace: true });
        }}
        options={[
          { value: "todos", label: "Todas" },
          { value: "solar", label: "☀️ Solar" },
          { value: "save", label: "⚡ S.A.V.E" },
        ]}
      />

      {/* ─── Stats Cards ─── */}
      <div className="mb-4 grid grid-cols-3 gap-2 sm:mb-5 sm:gap-3">
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Em aberto"
          value={brl(totals.open, 0)}
          sub={`${totals.openCount} proposta${totals.openCount !== 1 ? 's' : ''} enviada${totals.openCount !== 1 ? 's' : ''}`}
          gradient="from-amber-500/10 to-orange-500/10"
          iconColor="text-amber-500"
          borderColor="border-amber-500/20"
        />
        <StatCard
          icon={<Trophy className="h-5 w-5" />}
          label="Aceitas"
          value={brl(totals.won, 0)}
          sub={`${totals.wonCount} proposta${totals.wonCount !== 1 ? 's' : ''}`}
          gradient="from-emerald-500/10 to-green-500/10"
          iconColor="text-emerald-500"
          borderColor="border-emerald-500/20"
          accent
        />
        <StatCard
          icon={<TrendingUp className="h-5 w-5" />}
          label="Lucro nas aceitas"
          value={brl(totals.profit, 0)}
          sub="Soma do lucro previsto"
          gradient="from-violet-500/10 to-purple-500/10"
          iconColor="text-violet-500"
          borderColor="border-violet-500/20"
        />
      </div>

      {/* ─── Search + Filter ─── */}
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:gap-4">
        <div className="group relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500 transition-colors group-focus-within:text-white" />
          <Input 
            value={q} 
            onChange={(e) => setQ(e.target.value)} 
            placeholder="Buscar por cliente, número ou cidade" 
            className="pl-10 bg-zinc-900 border-zinc-800 transition-colors focus:border-zinc-700 focus:ring-1 focus:ring-zinc-700" 
          />
        </div>
        <div className="scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: "todas", label: "Todas" },
              { value: "rascunho", label: "Rascunhos" },
              { value: "enviada", label: "Enviadas" },
              { value: "visualizada", label: "Vistas" },
              { value: "aceita", label: "Aceitas" },
            ]}
          />
        </div>
      </div>

      {/* ─── Proposals List ─── */}
      {error && data && (
        <p role="alert" className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          Não foi possível atualizar agora. Esta é a última lista que chegou a este aparelho.{" "}
          <button onClick={() => reload()} className="font-bold underline">Tentar de novo</button>
        </p>
      )}
      <Card>
        {error && !data ? (
          <LoadError what="as propostas" onRetry={reload} />
        ) : loading ? (
          <div className="grid gap-3 p-5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : !rows.length ? (
          <Empty
            icon={<FileText className="h-6 w-6" />}
            title={data?.length ? "Nada encontrado" : "Nenhum orçamento ainda"}
            text={data?.length ? "Ajuste a busca ou o filtro." : "Crie o primeiro orçamento e envie uma proposta impecável ao seu cliente."}
            action={
              !data?.length && (
                <Link to="/propostas/nova">
                  <Button variant="sun">Criar orçamento</Button>
                </Link>
              )
            }
          />
        ) : (
          <ul className="divide-y divide-zinc-800">
            {rows.map((p, idx) => (
              <ProposalRow key={p.id} p={p} idx={idx} onDuplicate={() => duplicate(p)} onDelete={() => remove(p)} />
            ))}
          </ul>
        )}
      
      </Card>
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}

/* ─── Stat Card ─── */
function StatCard({
  icon,
  label,
  value,
  sub,
  gradient,
  iconColor,
  borderColor,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  gradient: string;
  iconColor: string;
  borderColor: string;
  accent?: boolean;
}) {
  return (
    <Card className={cx("group relative overflow-hidden border p-3 transition-all sm:p-5 duration-300 hover:shadow-lg hover:-translate-y-0.5", borderColor)}>
      {/* Gradient background */}
      <div className={cx("absolute inset-0 bg-gradient-to-br opacity-50 transition-opacity duration-300 group-hover:opacity-80", gradient)} />
      <div className="relative">
        <div className="hidden items-center justify-between sm:flex">
          <div className={cx("grid h-9 w-9 place-items-center rounded-xl bg-zinc-800/50", iconColor)}>
            {icon}
          </div>
          {accent && (
            <div className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
              <ArrowUpRight className="h-3 w-3" />
              Receita
            </div>
          )}
        </div>
        <p className="truncate text-xs font-semibold text-zinc-400 sm:mt-3">{label}</p>
        <p className={cx("tnum mt-1 font-display text-[15px] font-bold tracking-tight sm:text-2xl", accent && "text-sun-gradient")}>{value}</p>
        <p className="mt-0.5 truncate text-xs text-zinc-500 max-sm:hidden">{sub}</p>
      </div>
    </Card>
  );
}

/* ─── Proposal Row ─── */
function ProposalRow({ p, idx, onDuplicate, onDelete }: { p: Proposal; idx: number; onDuplicate: () => void; onDelete: () => void }) {
  const statusColors: Record<string, string> = {
    rascunho: "bg-zinc-500",
    enviada: "bg-blue-500",
    visualizada: "bg-violet-500",
    aceita: "bg-emerald-500",
    recusada: "bg-rose-500",
  };

  const clientName =
    p.lead?.name ||
    p.client_name ||
    (p as any).data?.lead?.name ||
    (p as any).data?.clientName ||
    (p.title ? p.title.replace(/^Proposta Solar\s*—\s*/i, "").replace(/^Proposta S\.A\.V\.E\s*—\s*/i, "") : "") ||
    "—";

  const initials = (clientName === "—" ? "?" : clientName)
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w: string) => w[0])
    .join("")
    .toUpperCase();

  const badges = (
    <>
      <Badge className={PROPOSAL_STATUS[p.status || "rascunho"]?.cls}>{PROPOSAL_STATUS[p.status || "rascunho"]?.label}</Badge>
      {productOf(p.inputs) === "save" && <Badge className={PRODUCTS.save?.cls}>⚡ S.A.V.E</Badge>}
    </>
  );
  const profit = (
    <span className={cx("tnum text-xs font-medium", Number(p.profit_value) < 0 ? "text-rose-500" : "text-emerald-500")}>
      {Number(p.profit_value) >= 0 ? "+" : ""}{brl(p.profit_value, 0)} lucro
    </span>
  );

  return (
    <li
      className="group relative flex items-center gap-2 px-3 py-3 transition-all sm:gap-4 sm:px-5 sm:py-4 duration-200 hover:bg-zinc-800/60 first:rounded-t-2xl last:rounded-b-2xl before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-violet-500 before:opacity-0 hover:before:opacity-100 before:transition-all"
      style={{ animationDelay: `${Math.min(idx * 40, 300)}ms` }}
    >
      <Link to={`/propostas/${p.id}`} className="absolute inset-0" aria-label={`Abrir orçamento ${p.number}`} />
      {/* Avatar com iniciais */}
      <div className="relative hidden h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-zinc-800 to-zinc-900 font-display text-xs font-bold text-white sm:grid">
        {initials}
        <span className={cx("absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-zinc-900", statusColors[p.status || "rascunho"])} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="tnum mr-1 text-[11px] font-bold text-zinc-500 sm:hidden">#{p.number}</span>
          <p className="truncate font-semibold text-white">{clientName}</p>
          <span className="hidden shrink-0 items-center gap-2 sm:flex">
            {badges}
            {p.status !== "rascunho" && <ViewStatus id={p.id} />}
          </span>
        </div>
        {/* No celular o nome fica com a linha inteira; valor e status descem. */}
        <p className="tnum mt-0.5 text-sm font-bold sm:hidden">{brl(p.final_price)} {profit}</p>
        <div className="mt-1 flex items-center gap-2 sm:mt-0.5">
          <span className="flex shrink-0 items-center gap-1 sm:hidden">{badges}</span>
          <p className="truncate text-[13px] text-zinc-400">
          <span className="hidden sm:inline tnum text-zinc-500 font-medium">#{p.number} · </span>
          {proposalSummary(p)} · {p.updated_at && p.updated_at.slice(0, 16) !== p.created_at?.slice(0, 16)
            ? `atualizada ${formatDateTime(p.updated_at)}`
            : formatDate(p.created_at)}
          </p>
        </div>
      </div>
      <div className="hidden text-right sm:block">
        <p className="tnum font-display text-base font-bold tracking-tight">{brl(p.final_price)}</p>
        <p>{profit}</p>
      </div>
      {p.public_token && p.status !== "rascunho" && p.lead?.phone && canSendProposal(p) && (
        <a
          href={whatsappUrl(p.lead.phone, `Olá, ${clientName.split(" ")[0]}! Aqui é da Quark Energia ☀️ Esta é a sua proposta: ${window.location.origin}/p/${p.public_token}`)}
          target="_blank"
          rel="noreferrer"
          className="relative z-[1] grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-300 transition hover:bg-emerald-500/20 sm:h-9 sm:w-9"
          aria-label={`Enviar proposta ${p.number} pelo WhatsApp`}
          title="Enviar pelo WhatsApp"
        >
          <MessageCircle className="h-[18px] w-[18px]" />
        </a>
      )}
      <RowMenu p={p} onDuplicate={onDuplicate} onDelete={onDelete} />
    </li>
  );
}

/* ─── Row Context Menu ─── */
function RowMenu({ p, onDuplicate, onDelete }: { p: Proposal; onDuplicate: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative z-10">
      <button onClick={() => setOpen((o) => !o)} className="grid h-11 w-9 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-700 sm:h-8 sm:w-8 hover:text-zinc-200" aria-label="Ações">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div ref={acimaDaBarra} className="animate-fade-scale absolute top-full right-0 z-20 mt-1 w-48 rounded-xl bg-zinc-900 p-1 shadow-2xl shadow-black/40 ring-1 ring-white/10">
            {p.public_token && !canSendProposal(p) && <p className="px-3 py-2 text-xs text-amber-400">{SOLAR_SEND_ERROR}</p>}
            {p.public_token && canSendProposal(p) && (
              <a
                href={`/p/${p.public_token}`}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 sm:min-h-0 sm:py-2 text-sm text-lime-400 transition-colors hover:bg-zinc-800 hover:text-lime-300"
              >
                <ArrowUpRight className="h-4 w-4" /> Ver proposta
              </a>
            )}
            {p.public_token && canSendProposal(p) && p.status === "rascunho" && (
              <Link to={`/propostas/${p.id}`} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white">
                <Copy className="h-4 w-4 text-zinc-400" /> Abrir para enviar
              </Link>
            )}
            {p.public_token && canSendProposal(p) && p.status !== "rascunho" && (
              <button
                onClick={async () => {
                  setOpen(false);
                  const url = `${window.location.origin}/p/${p.public_token}`;
                  await navigator.clipboard.writeText(url).catch(() => {});
                  toast.success("Link copiado!");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 sm:min-h-0 sm:py-2 text-sm text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
              >
                <Copy className="h-4 w-4 text-zinc-400" /> Copiar link
              </button>
            )}
            <button onClick={() => { setOpen(false); onDuplicate(); }} className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 sm:min-h-0 sm:py-2 text-sm text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white">
              <Copy className="h-4 w-4 text-zinc-400" /> Duplicar
            </button>
            <button onClick={() => { setOpen(false); onDelete(); }} className="flex w-full items-center gap-2 rounded-lg px-3 min-h-11 sm:min-h-0 sm:py-2 text-sm text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300">
              <Trash2 className="h-4 w-4" /> Excluir
            </button>
          </div>
        </>
      )}
    </div>
  );
}

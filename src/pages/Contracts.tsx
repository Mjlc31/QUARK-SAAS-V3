import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import {
  CheckCircle2, ChevronDown, Clock, Copy, Download, Eye, FilePlus2, FileSignature, FileText, History, MessageCircle, Pencil, Search, Send, X,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Segmented, Select, Skeleton, cx } from "@/components/ui";
import { DocumentView } from "@/components/docs/document-view";
import { useLeads } from "@/hooks/useLeads";
import { listarClientesParaContrato } from "@/lib/contractLeads";
import { GenerateContractModal, STATUS, api, download, type ContractStatus } from "@/components/contracts/GenerateContractModal";
import type { Block, ContratoData, SignerInfo } from "@/lib/documents";

/* ------------------------------------------------------------------ dados */

interface VersionRow {
  id: string;
  proposal_id: string;
  version: number;
  status: ContractStatus;
  created_at: string;
  created_by: string | null;
  docx_path: string | null;
  pdf_path: string | null;
  document_id: string | null;
  cliente: string | null;
  doc: string | null;
  kwp: string | null;
  valor: string | null;
}
interface ContractGroup { proposalId: string; number: number | null; latest: VersionRow; versions: VersionRow[]; signToken: string | null }

const TZ = "America/Maceio";
export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(", ", " às ");
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const signUrl = (token: string) => `${window.location.origin}/assinar/${token}`;

async function loadContracts() {
  const { data, error } = await supabase
    .from("generated_contracts")
    .select("id, proposal_id, version, status, created_at, created_by, docx_path, pdf_path, document_id, cliente:fields->>cliente_nome, doc:fields->>cliente_doc, kwp:fields->>potencia_kwp, valor:input_snapshot->>valor_total")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as VersionRow[];

  const ids = (k: keyof VersionRow) => [...new Set(rows.map((r) => r[k]).filter(Boolean))] as string[];
  const [props, people, signers] = await Promise.all([
    ids("proposal_id").length ? supabase.from("proposals").select("id, number").in("id", ids("proposal_id")) : { data: [] },
    ids("created_by").length ? supabase.from("profiles").select("id, name").in("id", ids("created_by")) : { data: [] },
    ids("document_id").length ? supabase.from("document_signers").select("document_id, token").eq("role", "contratante").in("document_id", ids("document_id")) : { data: [] },
  ]);
  const number = new Map((props.data ?? []).map((p: { id: string; number: number }) => [p.id, p.number]));
  const authors = new Map((people.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name]));
  const tokens = new Map((signers.data ?? []).map((s: { document_id: string; token: string }) => [s.document_id, s.token]));

  const groups = new Map<string, ContractGroup>();
  for (const r of rows) {
    const g = groups.get(r.proposal_id);
    if (g) g.versions.push(r);
    else groups.set(r.proposal_id, { proposalId: r.proposal_id, number: number.get(r.proposal_id) ?? null, latest: r, versions: [r], signToken: null });
  }
  for (const g of groups.values()) {
    const sent = g.versions.find((v) => v.document_id && tokens.has(v.document_id));
    g.signToken = sent ? tokens.get(sent.document_id!)! : null;
  }
  return { groups: [...groups.values()], authors };
}

type Filter = "todos" | "gerado" | "enviado_assinatura" | "assinado";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "gerado", label: "Para enviar" },
  { value: "enviado_assinatura", label: "Aguardando" },
  { value: "assinado", label: "Assinados" },
];

/* ------------------------------------------------------------------ página */

export default function ContractsPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["generated-contracts"], queryFn: loadContracts });
  const refresh = () => qc.invalidateQueries({ queryKey: ["generated-contracts"] });

  const [filter, setFilter] = useState<Filter>("todos");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ContractGroup | null>(null);
  const [picking, setPicking] = useState(false);

  const groups = data?.groups ?? [];
  const stats = useMemo(() => {
    const by = (s: ContractStatus) => groups.filter((g) => g.latest.status === s).length;
    return {
      total: groups.length,
      gerado: by("gerado"),
      aguardando: by("enviado_assinatura"),
      assinados: by("assinado"),
      valorAssinado: groups.filter((g) => g.latest.status === "assinado").reduce((a, g) => a + Number(g.latest.valor || 0), 0),
    };
  }, [groups]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter(
      (g) => (filter === "todos" || g.latest.status === filter) && (!q || `${g.latest.cliente} ${g.number ?? ""} ${g.latest.doc ?? ""}`.toLowerCase().includes(q)),
    );
  }, [groups, filter, search]);

  async function sendToSign(v: VersionRow) {
    try {
      const r = await api<{ sign_token: string }>(`/${v.id}/enviar-assinatura`, { method: "POST" });
      await navigator.clipboard?.writeText(signUrl(r.sign_token)).catch(() => undefined);
      toast.success("Enviado para assinatura. Link copiado.");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao enviar para assinatura");
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Contratos"
        subtitle="Gerados no modelo oficial da Quark. Cada alteração vira uma nova versão, com data e hora no histórico."
        actions={<Button onClick={() => setPicking(true)} data-testid="novo-contrato"><FilePlus2 className="h-4 w-4" /> Novo contrato</Button>}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={<FileText className="h-4 w-4" />} label="Contratos" value={stats.total} />
        <Stat icon={<FileSignature className="h-4 w-4" />} label="Para enviar" value={stats.gerado} tone="sky" />
        <Stat icon={<Clock className="h-4 w-4" />} label="Aguardando assinatura" value={stats.aguardando} tone="amber" />
        <Stat icon={<CheckCircle2 className="h-4 w-4" />} label="Assinados" value={stats.assinados} hint={stats.valorAssinado ? brl(stats.valorAssinado) : undefined} tone="emerald" />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <Input aria-label="Buscar contrato" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por cliente, CPF/CNPJ ou nº da proposta" className="pl-9" />
        </div>
        <Segmented value={filter} onChange={setFilter} options={FILTERS} size="sm" className="overflow-x-auto" />
      </div>

      {error ? (
        <Card className="p-6 text-sm text-rose-300">Não foi possível carregar os contratos: {(error as Error).message}</Card>
      ) : isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : visible.length === 0 ? (
        <Card>
          <Empty
            icon={<FileText className="h-6 w-6" />}
            title={groups.length ? "Nenhum contrato neste filtro" : "Nenhum contrato ainda"}
            text={groups.length ? "Ajuste a busca ou o filtro." : "Escolha um cliente do CRM e o contrato sai pronto no modelo oficial, só conferir e gerar."}
            action={!groups.length && <Button onClick={() => setPicking(true)}><FilePlus2 className="h-4 w-4" /> Novo contrato</Button>}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((g) => (
            <ContractCard
              key={g.proposalId}
              group={g}
              authors={data!.authors}
              onView={() => setViewing(g)}
              onEdit={() => setEditing(g.proposalId)}
              onSend={sendToSign}
            />
          ))}
        </div>
      )}

      {picking && <ClientPicker onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); setEditing(id); }} existing={new Set(groups.map((g) => g.proposalId))} />}
      {editing && <GenerateContractModal open proposalId={editing} onClose={() => { setEditing(null); refresh(); }} onChanged={refresh} />}
      {viewing && (
        <ContractViewer
          group={viewing}
          onClose={() => setViewing(null)}
          onEdit={() => { setViewing(null); setEditing(viewing.proposalId); }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ peças */

const TONES = {
  zinc: "bg-white/5 text-zinc-300 ring-white/10",
  sky: "bg-sky-500/10 text-sky-300 ring-sky-400/20",
  amber: "bg-amber-500/10 text-amber-300 ring-amber-400/20",
  emerald: "bg-emerald-500/10 text-emerald-300 ring-emerald-400/20",
};

function Stat({ icon, label, value, hint, tone = "zinc" }: { icon: React.ReactNode; label: string; value: number; hint?: string; tone?: keyof typeof TONES }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1", TONES[tone])}>{icon}</span>
      <div className="min-w-0">
        <p className="tnum font-display text-xl font-semibold text-white">{value}</p>
        <p className="truncate text-xs text-zinc-400">{label}{hint && <span className="text-zinc-500"> · {hint}</span>}</p>
      </div>
    </Card>
  );
}

function ContractCard({ group: g, authors, onView, onEdit, onSend }: {
  group: ContractGroup;
  authors: Map<string, string>;
  onView: () => void;
  onEdit: () => void;
  onSend: (v: VersionRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const v = g.latest;
  const st = STATUS[v.status];
  const author = v.created_by ? authors.get(v.created_by) : null;
  const link = g.signToken ? signUrl(g.signToken) : null;

  return (
    <Card className="overflow-hidden" data-testid="contrato">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
        <button onClick={onView} className="flex min-w-0 flex-1 items-start gap-3 text-left" aria-label={`Ver contrato de ${v.cliente}`}>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-lime-400/10 text-lime-300 ring-1 ring-lime-400/20"><FileText className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="truncate font-display font-semibold text-white">{v.cliente || "Cliente sem nome"}</span>
              <Badge className={st.cls}>{st.label}</Badge>
            </span>
            <span className="mt-1 block text-[13px] text-zinc-400">
              {[v.kwp && `${v.kwp} kWp`, v.valor && brl(Number(v.valor)), g.number != null && `Proposta #${g.number}`].filter(Boolean).join(" · ")}
            </span>
            <span className="mt-0.5 block text-xs text-zinc-500">
              v{v.version} · {v.version > 1 ? "alterado" : "gerado"} em {dataHora(v.created_at)}{author ? ` por ${author}` : ""}
            </span>
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Button size="sm" variant="secondary" onClick={onView}><Eye className="h-4 w-4" /> Ver</Button>
          <Button size="sm" variant="secondary" onClick={onEdit} disabled={v.status === "assinado"} title={v.status === "assinado" ? "Contrato assinado não pode ser alterado" : undefined}>
            <Pencil className="h-4 w-4" /> Editar
          </Button>
          <Button size="sm" variant="secondary" disabled={!v.docx_path} onClick={() => download(v.id, "docx")}><Download className="h-4 w-4" /> DOCX</Button>
          {v.status === "gerado" && <Button size="sm" onClick={() => onSend(v)}><Send className="h-4 w-4" /> Enviar para assinatura</Button>}
          {v.status === "enviado_assinatura" && link && (
            <>
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copiado")).catch(() => toast.error("Não foi possível copiar o link"))}><Copy className="h-4 w-4" /> Link</Button>
              <Button size="sm" variant="secondary" className="text-emerald-300" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`Olá! Segue o contrato para assinatura digital: ${link}`)}`, "_blank")}>
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </Button>
            </>
          )}
        </div>
      </div>

      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 border-t border-white/5 px-5 py-2.5 text-xs font-semibold text-zinc-400 transition hover:bg-white/[0.02] hover:text-zinc-200"
      >
        <History className="h-3.5 w-3.5" /> Histórico ({g.versions.length} {g.versions.length === 1 ? "versão" : "versões"})
        <ChevronDown className={cx("ml-auto h-4 w-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="border-t border-white/5 px-5 py-3" data-testid="historico">
          {g.versions.map((h) => (
            <li key={h.id} className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-l border-white/10 py-2 pl-4">
              <span className={cx("absolute top-1/2 -left-[5px] h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-2 ring-zinc-950", h === v ? "bg-lime-400" : "bg-zinc-600")} />
              <span className="tnum w-8 font-semibold text-white">v{h.version}</span>
              <span className="tnum text-sm text-zinc-300">{dataHora(h.created_at)}</span>
              {h.created_by && authors.get(h.created_by) && <span className="text-xs text-zinc-500">por {authors.get(h.created_by)}</span>}
              <Badge className={STATUS[h.status].cls}>{STATUS[h.status].label}</Badge>
              <span className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" disabled={!h.docx_path} onClick={() => download(h.id, "docx")} aria-label={`Baixar v${h.version}`}><Download className="h-4 w-4" /></Button>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const PROPOSAL_STATUS: Record<string, string> = { aceita: "aprovada", enviada: "enviada", visualizada: "visualizada", rascunho: "rascunho", recusada: "recusada" };
interface ProposalLite { id: string; number: number | null; status: string; final_price: number | null; power_kwp: number | null; opportunity_id: string | null; lead_id: string | null }

/** Escolhe o cliente do CRM (qualquer fase, issue #26); o contrato sai da proposta dele, a aprovada primeiro. */
function ClientPicker({ onClose, onPick, existing }: { onClose: () => void; onPick: (proposalId: string) => void; existing: Set<string> }) {
  const [q, setQ] = useState("");
  const { data: leads = [], isLoading: loadingLeads } = useLeads();
  const { data: proposals = [], isLoading: loadingProps } = useQuery({
    queryKey: ["proposals-contrato"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("proposals")
        .select("id, number, status, final_price, power_kwp, opportunity_id, lead_id")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data as ProposalLite[];
    },
  });
  // Por cliente: proposta aprovada primeiro, depois a mais recente
  const byClient = useMemo(() => {
    const m = new Map<string, ProposalLite>();
    for (const p of proposals) {
      for (const key of [p.opportunity_id, p.lead_id]) {
        if (!key) continue;
        const cur = m.get(key);
        if (!cur || (p.status === "aceita" && cur.status !== "aceita")) m.set(key, p);
      }
    }
    return m;
  }, [proposals]);
  const list = listarClientesParaContrato(leads, q);
  const shown = list.slice(0, 100);

  return (
    <Modal open onClose={onClose} title="Novo contrato" subtitle="Escolha o cliente do CRM. Os dados do cliente, do sistema e do valor vêm da proposta dele.">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
        <Input autoFocus aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF/CNPJ, cidade ou telefone" className="pl-9" />
      </div>
      <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
        {(loadingLeads || loadingProps) && [0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
        {!loadingLeads && !list.length && <p className="py-8 text-center text-sm text-zinc-400">Nenhum cliente encontrado.</p>}
        {!loadingProps && shown.map((l) => {
          const p = byClient.get(l.id);
          return (
            <button
              key={l.id}
              onClick={() => (p ? onPick(p.id) : toast.error("Este cliente ainda não tem proposta. Crie a proposta e volte aqui."))}
              className={cx(
                "flex w-full items-center gap-3 rounded-2xl bg-zinc-900/60 px-4 py-3 text-left ring-1 ring-white/5 transition focus-visible:ring-lime-400/60 focus-visible:outline-none",
                p ? "hover:bg-zinc-900 hover:ring-lime-400/30" : "opacity-70",
              )}
              data-testid="cliente-crm"
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-white">{l.name || "Cliente sem nome"}</span>
                  {l.status && <Badge className={TONES.zinc}>{l.status}</Badge>}
                </span>
                <span className="mt-0.5 block text-xs text-zinc-400">
                  {p
                    ? [`Proposta #${p.number ?? "?"} · ${PROPOSAL_STATUS[p.status] ?? p.status}`, p.power_kwp && `${Number(p.power_kwp).toLocaleString("pt-BR")} kWp`, p.final_price && brl(Number(p.final_price))].filter(Boolean).join(" · ")
                    : "Sem proposta: crie a proposta antes do contrato"}
                  {l.city ? ` · ${l.city}` : ""}
                </span>
              </span>
              {p && existing.has(p.id) ? <Badge className={TONES.zinc}>já tem contrato</Badge> : p ? <FilePlus2 className="h-4 w-4 text-lime-300" /> : null}
            </button>
          );
        })}
        {list.length > shown.length && <p className="py-2 text-center text-xs text-zinc-500">Mostrando 100 de {list.length}. Refine a busca.</p>}
      </div>
    </Modal>
  );
}

/** O contrato como ele sai: papel timbrado, texto do .docx e assinaturas. Permite trocar de versão. */
function ContractViewer({ group, onClose, onEdit }: { group: ContractGroup; onClose: () => void; onEdit: () => void }) {
  const [id, setId] = useState(group.latest.id);
  const v = group.versions.find((x) => x.id === id)!;
  const { data, isLoading, error } = useQuery({
    queryKey: ["contrato-blocos", id],
    queryFn: async () => {
      const [{ blocos }, signers] = await Promise.all([
        api<{ blocos: Block[] }>(`/${id}/blocos`),
        v.document_id
          ? supabase.from("document_signers").select("role, name, signed_at, signed_name, signed_cpf, signature, ip, content_hash").eq("document_id", v.document_id).then((r) => r.data as SignerInfo[] | null)
          : null,
      ]);
      return { blocos, signers };
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const doc = {
    contractor: { name: "QUARK ENERGIA", doc: "55.138.256/0001-51" },
    client: { name: v.cliente ?? "", doc: v.doc ?? "" },
    generatedBlocks: data?.blocos,
  } as unknown as ContratoData;
  const signers: SignerInfo[] = data?.signers?.length
    ? data.signers
    : [{ role: "contratante", name: v.cliente ?? "" }, { role: "contratada", name: "QUARK ENERGIA", signature: "/brand/assinatura.png" }];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Contrato de ${v.cliente}`}>
      <header className="flex flex-wrap items-center gap-3 border-b border-white/10 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display font-semibold text-white">{v.cliente}</p>
          <p className="text-xs text-zinc-400">v{v.version} · {dataHora(v.created_at)}</p>
        </div>
        {group.versions.length > 1 && (
          <Select aria-label="Versão" value={id} onChange={(e) => setId(e.target.value)} className="w-auto">
            {group.versions.map((x) => <option key={x.id} value={x.id}>v{x.version} · {dataHora(x.created_at)}</option>)}
          </Select>
        )}
        <Badge className={STATUS[v.status].cls}>{STATUS[v.status].label}</Badge>
        <Button size="sm" variant="secondary" disabled={!v.docx_path} onClick={() => download(v.id, "docx")}><Download className="h-4 w-4" /> DOCX</Button>
        {group.latest.status !== "assinado" && <Button size="sm" onClick={onEdit}><Pencil className="h-4 w-4" /> Editar</Button>}
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Fechar"><X className="h-5 w-5" /></Button>
      </header>
      <div className="flex-1 overflow-y-auto bg-zinc-900/40 px-2 py-6 sm:px-6 sm:py-10">
        {error ? (
          <p className="mx-auto max-w-md rounded-xl bg-rose-500/10 p-4 text-sm text-rose-300 ring-1 ring-rose-500/20">Não foi possível abrir o contrato: {(error as Error).message}</p>
        ) : isLoading || !data ? (
          <Skeleton className="mx-auto h-[80vh] max-w-[820px]" />
        ) : (
          <DocumentView kind="contrato" data={doc} signers={signers} />
        )}
      </div>
    </div>
  );
}

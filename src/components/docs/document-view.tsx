import { ShieldCheck } from "lucide-react";
import { maskDoc, digits } from "@/lib/br";
import { ROLE_LABEL, documentBlocks, signersFor, type Block, type DocData, type DocKind, type SignerInfo, type ContratoData } from "@/lib/documents";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * O documento como uma folha de papel: texto jurídico, assinaturas e o registro
 * de auditoria (quem assinou, quando, de onde e o código de verificação).
 * Contrato gerado do modelo .docx sai no papel timbrado da Quark, como no Word.
 */
export function DocumentView({
  kind,
  data,
  signers,
  company,
  hash,
  semAssinaturas,
}: {
  kind: DocKind;
  data: DocData;
  /** Assinantes já cadastrados (com assinatura, se houver). Sem isso, usa as partes do documento. */
  signers?: SignerInfo[];
  company?: { company_name?: string | null; logo_url?: string | null } | null;
  hash?: string | null;
  /** Não deu para conferir quem assinou: não desenha linhas em branco. */
  semAssinaturas?: boolean;
}) {
  const blocks = documentBlocks(kind, data);
  let list: SignerInfo[] = signers?.length
    ? signers
    : signersFor(kind, data).map((s) => ({
        role: s.role,
        name: s.name,
        signed_cpf: s.cpf || null,
        signature: s.role === "contratada" && kind === "contrato" ? (data as ContratoData).contractorSignature || "/brand/assinatura.png" : undefined,
      }));
  if (semAssinaturas) list = [];
  const signed = list.filter((s) => s.signed_at);
  const audit = signed.length > 0 && <AuditTrail signed={signed} hash={hash} />;

  if (kind === "contrato" && (data as ContratoData).generatedBlocks?.length) {
    return <LetterheadContract blocks={blocks} data={data as ContratoData} signers={list} audit={audit} />;
  }

  return (
    <article className="doc-paper relative mx-auto w-full max-w-[800px] bg-white px-6 py-10 text-[14.5px] leading-[1.75] text-zinc-900 shadow-2xl ring-1 ring-zinc-200/70 sm:rounded-2xl sm:px-14 sm:py-14 print:max-w-none print:rounded-none print:px-0 print:py-0 print:shadow-none print:ring-0">
      {(company?.logo_url || company?.company_name) && (
        <header className="mb-8 flex items-center justify-between gap-4 border-b border-zinc-200 pb-5">
          {company?.logo_url ? (
            <img src={company.logo_url} alt={company.company_name ?? ""} className="h-9 w-auto max-w-[160px] object-contain" />
          ) : (
            <span className="font-display text-lg font-bold text-zinc-950">{company?.company_name || "Quark Energia"}</span>
          )}
          <span className="hidden text-[11px] font-semibold tracking-[0.18em] text-zinc-400 uppercase sm:inline print:inline">
            Documento eletrônico
          </span>
        </header>
      )}

      <div className="font-serif">
        {blocks.map((b, i) => {
          if (b.t === "title") return <h1 key={i} className="text-center font-display text-2xl font-bold tracking-[0.12em] uppercase sm:text-[28px] text-zinc-950">{b.text}</h1>;
          if (b.t === "sub") return <p key={i} className="mb-8 text-center font-sans text-[12px] font-semibold tracking-[0.2em] text-zinc-400 uppercase">{b.text}</p>;
          if (b.t === "h") return <h2 key={i} className="mt-6 mb-1.5 font-sans text-[12px] font-bold tracking-[0.14em] text-zinc-500 uppercase">{b.text}</h2>;
          if (b.t === "li") return <p key={i} className="my-1 pl-4 sm:pl-6 sm:text-justify print:text-justify">{b.text}</p>;
          if (b.t === "place") return <p key={i} className="mt-8 text-right font-sans text-sm text-zinc-600">{b.text}</p>;
          return <p key={i} className="my-2 hyphens-auto sm:text-justify print:text-justify">{b.text}</p>;
        })}
      </div>

      <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 print:grid-cols-2">
        {list.map((s) => (
          <div key={s.role} className="break-inside-avoid text-center">
            <div className="flex h-20 items-end justify-center">
              {s.signature ? (
                <img src={s.signature} alt={`Assinatura de ${s.signed_name ?? s.name}`} className="max-h-20 w-auto max-w-[260px] object-contain" />
              ) : (
                <span className="pb-2 text-xs text-zinc-400 italic">aguardando assinatura</span>
              )}
            </div>
            <div className="border-t border-zinc-400 pt-1.5">
              <p className="text-sm font-semibold text-zinc-900">{s.signed_name ?? s.name}</p>
              <p className="text-xs text-zinc-500">
                {ROLE_LABEL[s.role] ?? s.role}
                {s.signed_cpf ? ` · ${digits(s.signed_cpf).length > 11 ? "CNPJ" : "CPF"} ${maskDoc(s.signed_cpf)}` : ""}
              </p>
            </div>
          </div>
        ))}
      </div>

      {audit && <div className="mt-12">{audit}</div>}
    </article>
  );
}

/** Texto com os trechos em negrito do .docx. */
function Runs({ b }: { b: Block }) {
  if (!b.runs?.length) return <>{b.num ? b.text.slice(b.num.length + 1) : b.text}</>;
  return <>{b.runs.map((r, i) => (r.b ? <strong key={i} className="font-bold">{r.text}</strong> : <span key={i}>{r.text}</span>))}</>;
}

/** Contrato no papel timbrado da Quark: mesmo cabeçalho, rodapé, fonte e numeração do modelo em Word. */
function LetterheadContract({ blocks, data, signers, audit }: { blocks: Block[]; data: ContratoData; signers: SignerInfo[]; audit: React.ReactNode }) {
  const order = ["contratante", "contratada"];
  const parties = [...signers].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  const partyOf = (role: string) =>
    role === "contratada" ? { name: data.contractor.name, doc: data.contractor.doc } : role === "contratante" ? { name: data.client.name, doc: data.client.doc } : null;

  return (
    <article className="doc-paper relative mx-auto w-full max-w-[820px] overflow-hidden bg-white text-black shadow-2xl ring-1 ring-zinc-200/70 sm:rounded-sm print:max-w-none print:shadow-none print:ring-0">
      <img src="/brand/contrato-topo.png" alt="Quark Energia" className="block w-full select-none" draggable={false} />

      <div className="px-6 pt-2 pb-10 font-['Times_New_Roman',Times,serif] text-[15px] leading-[1.45] sm:px-[13%] sm:text-[16px]">
        {blocks.map((b, i) => {
          if (b.t === "title") return <h1 key={i} className="mb-6 text-justify text-[16px] font-bold uppercase sm:text-[17px]">{b.text}</h1>;
          if (b.t === "h") return <h2 key={i} className="mt-6 font-bold uppercase">{b.text}</h2>;
          if (b.t === "li")
            return (
              <p key={i} className="flex gap-3 text-justify hyphens-auto">
                <span className="w-9 shrink-0 sm:w-12">{b.num}</span>
                <span className="min-w-0 flex-1"><Runs b={b} /></span>
              </p>
            );
          if (b.t === "place") return <p key={i} className="mt-6 text-right">{b.text}</p>;
          if (b.t === "sub") return <p key={i} className="mb-4 font-bold">{b.text}</p>;
          return <p key={i} className="my-3 text-justify whitespace-pre-line hyphens-auto"><Runs b={b} /></p>;
        })}

        <div className="mt-14 space-y-12">
          {parties.map((s) => {
            const p = partyOf(s.role);
            const doc = p?.doc || s.signed_cpf || "";
            return (
              <div key={s.role} className="max-w-[360px] break-inside-avoid">
                <div className="flex h-16 items-end">
                  {s.signature ? (
                    <img src={s.signature} alt={`Assinatura de ${s.signed_name ?? s.name}`} className="max-h-16 w-auto max-w-[260px] object-contain" />
                  ) : (
                    <span className="pb-1 font-sans text-xs text-zinc-400 italic">aguardando assinatura</span>
                  )}
                </div>
                <div className="border-t border-black pt-1 leading-snug">
                  <p className="font-bold uppercase">{ROLE_LABEL[s.role] ?? s.role}</p>
                  <p className="font-bold">{p?.name || s.signed_name || s.name}</p>
                  {doc && <p>{digits(doc).length > 11 ? "CNPJ" : "CPF"}: <b>{maskDoc(doc)}</b></p>}
                </div>
              </div>
            );
          })}
        </div>

        {audit && <div className="mt-12">{audit}</div>}
      </div>

      <img src="/brand/contrato-rodape.png" alt="Contato: 82 98188-0170 · contato@quarkenergia.com.br · @quarkenergia" className="block w-full select-none" draggable={false} />
    </article>
  );
}

function AuditTrail({ signed, hash }: { signed: SignerInfo[]; hash?: string | null }) {
  return (
    <section className="break-inside-avoid rounded-xl bg-zinc-50 p-4 font-sans text-[11.5px] leading-relaxed text-zinc-600 ring-1 ring-zinc-200/70 sm:p-5">
      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold text-zinc-900">
        <ShieldCheck className="h-4 w-4 text-emerald-600" /> Registro de assinaturas eletrônicas
      </p>
      <ul className="grid gap-2">
        {signed.map((s) => (
          <li key={s.role} className="border-b border-zinc-200/70 pb-2 last:border-0 last:pb-0">
            <b className="text-zinc-800">{s.signed_name}</b> ({ROLE_LABEL[s.role] ?? s.role}){s.signed_cpf ? ` · CPF ${maskDoc(s.signed_cpf)}` : ""} · assinou em {fmt(s.signed_at!)} (horário de Brasília)
            {s.ip ? ` · IP ${s.ip}` : ""}
            {s.content_hash && <span className="block font-mono text-[10.5px] break-all text-zinc-400">Código de verificação: {s.content_hash}</span>}
          </li>
        ))}
      </ul>
      {hash && <p className="mt-2 font-mono text-[10.5px] break-all text-zinc-400">Hash do documento (SHA-256): {hash}</p>}
    </section>
  );
}

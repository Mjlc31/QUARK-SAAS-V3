import { useRef, useState } from "react";
import { AlertTriangle, Send } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { isValidDoc } from "@/lib/br";
import { api } from "@/components/contracts/api";
import { LoadError, sessaoExpirada } from "@/components/contracts/LoadError";

export interface ContratoParaEnviar { id: string; version: number; cliente: string; documento: string; valor: number; kwp: string }

/** Nada vai para o cliente com um clique só: mostra o que será enviado e trava o envio repetido. */
export function SendContractDialog({ contrato: c, aprovada, alteracoesPendentes, onClose, onReview, onSent }: {
  contrato: ContratoParaEnviar;
  /** null = não deu para conferir a proposta */
  aprovada: boolean | null;
  alteracoesPendentes?: boolean;
  onClose: () => void;
  onReview: () => void;
  onSent: (token: string) => void;
}) {
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<(Error & { status?: number }) | null>(null);
  const docOk = !c.documento || isValidDoc(c.documento);

  async function enviar() {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      const r = await api<{ sign_token: string }>(`/${c.id}/enviar-assinatura`, { method: "POST" });
      onSent(r.sign_token);
    } catch (e) {
      setError(e as Error);
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => !busy.current && onClose()}
      title="Enviar para assinatura?"
      footer={
        <>
          <Button variant="secondary" className="max-sm:h-11" disabled={sending} onClick={onReview}>Revisar contrato</Button>
          <Button className="max-sm:h-11" loading={sending} disabled={sending || !docOk} onClick={enviar} data-testid="confirmar-envio">
            {!sending && <Send className="h-4 w-4" />} {sending ? "Enviando..." : `Enviar v${c.version}`}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-zinc-300" data-testid="resumo-envio">
        <p className="font-semibold text-white">{c.cliente || "Cliente sem nome"}</p>
        <p className="tnum">{[c.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }), c.kwp && `${c.kwp} kWp`, `versão ${c.version}`].filter(Boolean).join(" · ")}</p>
        <p className="text-zinc-400">A assinatura da Quark vai junto.</p>
        {aprovada !== true && (
          <Aviso>{aprovada === false ? "A proposta ainda não foi aprovada: confira valores e equipamentos." : "Não foi possível conferir se a proposta foi aprovada."}</Aviso>
        )}
        {alteracoesPendentes && <Aviso>Você tem alterações não salvas. Elas não vão neste envio.</Aviso>}
        {!docOk && <Aviso>CPF/CNPJ inválido: corrija o contrato antes de enviar.</Aviso>}
        {error && (sessaoExpirada(error) || error.status === 403 ? <LoadError error={error} /> : <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-rose-300">{error.message}</p>)}
      </div>
    </Modal>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return <p className="flex gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-amber-200 ring-1 ring-amber-400/20"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{children}</p>;
}

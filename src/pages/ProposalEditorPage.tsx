import { useParams, useSearchParams } from "react-router-dom";
import { Loader2, FileText, RefreshCw, WifiOff } from "lucide-react";
import { ProposalEditor } from "@/components/proposal/editor";
import { SaveEditor } from "@/components/save/editor";
import { productOf } from "@/lib/constants";
import { Button, Empty } from "@/components/ui";
import { useLive } from "@/lib/live";
import { supabase } from "@/lib/supabase/client";
import type { Proposal } from "@/lib/types";

const RPC_TIMEOUT_MS = 4000;

export default function ProposalEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();

  const { data, error, loading, reload } = useLive(
    async () => {
      if (!id) return null;
      let p: any = null;
      let rpcFailed = false;

      // 1. Fonte única Supabase: busca rápida via RPC indexado
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) => {
          timer = setTimeout(() => resolve({ data: null, error: new Error("timeout") }), RPC_TIMEOUT_MS);
        });
        const rpcPromise = supabase().rpc("get_proposal_by_id", { p_id: id });
        const { data: rpcData, error: rpcErr } = await Promise.race([rpcPromise, timeoutPromise]);
        if (!rpcErr && rpcData && typeof rpcData === "object" && (rpcData as any).id) {
          p = rpcData;
        } else if (rpcErr) {
          rpcFailed = true;
        }
      } catch {
        rpcFailed = true;
      } finally {
        clearTimeout(timer);
      }

      // 2. Fallback autenticado direto na tabela proposals
      if (!p) {
        const { data: directData, error: directErr } = await supabase()
          .from("proposals")
          .select("*")
          .eq("id", id)
          .maybeSingle();

        if (directErr) {
          throw new Error(directErr.message || "Falha ao carregar proposta no Supabase.");
        }
        if (directData) {
          p = directData;
        } else if (rpcFailed) {
          // RPC falhou/expirou e a consulta direta retornou vazio sem erro:
          // se o registro realmente não existe, directData é null e mostramos Empty.
          return null;
        }
      }

      if (!p) return null;
      const inputs = p.inputs || p.data?.inputs || null;
      return {
        ...p,
        inputs,
        lead: p.lead || p.data?.lead || { name: p.client_name || p.data?.clientName || "Sem nome", city: p.city || p.data?.city, phone: p.phone },
      } as Proposal;
    },
    [id],
    ["proposals"],
    { fresh: true }
  );

  if (id) {
    if (loading && !data)
      return (
        <div className="grid h-[60vh] place-items-center text-ink-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      );
    if (error && !data)
      return (
        <Empty
          icon={<WifiOff className="h-6 w-6" />}
          title="Não foi possível carregar o orçamento"
          text="Verifique sua conexão e tente novamente."
          action={
            <Button onClick={() => void reload()} disabled={loading} loading={loading}>
              <RefreshCw className="h-4 w-4" /> Tentar novamente
            </Button>
          }
        />
      );
    if (!data) return <Empty icon={<FileText className="h-6 w-6" />} title="Orçamento não encontrado" />;
    if (productOf(data.inputs) === "save") return <SaveEditor key={data.id} proposal={data} />;
    return <ProposalEditor key={data.id} proposal={data} />;
  }

  // Novo orçamento
  const tipo = params.get("tipo") === "save" ? "save" : "solar";
  if (tipo === "save") return <SaveEditor key="new-save" />;
  return <ProposalEditor key="new-solar" initialLeadId={params.get("lead")} />;
}

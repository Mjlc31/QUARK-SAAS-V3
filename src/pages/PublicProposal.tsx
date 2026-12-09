import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, RefreshCw, WifiOff } from "lucide-react";
import { ProposalDocument, type PublicProposal } from "@/components/proposal/document";
import { SaveDocument } from "@/components/save/document";
import { productOf } from "@/lib/constants";
import { supabase } from "@/lib/supabase/client";

const WHATSAPP_FALLBACK_URL =
  "https://wa.me/5582994241835?text=Ol%C3%A1%2C%20gostaria%20de%20consultar%20minha%20proposta%20solar.";

export default function PublicProposalPage() {
  const { token } = useParams();
  const [data, setData] = useState<PublicProposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);

  const loadProposal = useCallback(async () => {
    if (!token) {
      setData(null);
      setError(false);
      setLoading(false);
      return;
    }

    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    setError(false);

    try {
      const { data: rpcData, error: rpcError } = await supabase().rpc("get_public_proposal", {
        p_token: token,
      });

      if (!isMountedRef.current) return;

      if (rpcError) {
        console.error("Erro ao carregar proposta pública:", rpcError);
        setData(null);
        setError(true);
        return;
      }

      setData((rpcData as PublicProposal | null) ?? null);
    } catch (err) {
      console.error("Falha de rede ao carregar proposta pública:", err);
      if (isMountedRef.current) {
        setData(null);
        setError(true);
      }
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    isMountedRef.current = true;
    inFlightRef.current = false;
    loadProposal();
    return () => {
      isMountedRef.current = false;
    };
  }, [loadProposal]);

  if (loading && !data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0d0f12] text-slate-400 px-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-lime-400" />
          <p className="text-sm font-medium tracking-wide">Carregando proposta comercial...</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0d0f12] text-slate-300 px-4">
        <div className="flex flex-col items-center max-w-md text-center p-8 rounded-2xl bg-zinc-900/80 border border-zinc-800 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-400 grid place-items-center mb-4">
            <WifiOff className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Não foi possível carregar a proposta</h2>
          <p className="text-sm text-zinc-400 mb-6">
            Houve uma falha temporária de conexão. Verifique sua internet e tente novamente.
          </p>
          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={loadProposal}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-lime-400 text-black font-semibold text-sm hover:bg-lime-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Tentar novamente
            </button>
            <a
              href={WHATSAPP_FALLBACK_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-zinc-800 text-zinc-200 font-semibold text-sm hover:bg-zinc-700 transition-colors"
            >
              Falar no WhatsApp
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0d0f12] text-slate-300 px-4">
        <div className="flex flex-col items-center max-w-md text-center p-8 rounded-2xl bg-zinc-900/80 border border-zinc-800 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-400 grid place-items-center mb-4 font-bold text-xl">!</div>
          <h2 className="text-xl font-bold text-white mb-2">Orçamento não encontrado</h2>
          <p className="text-sm text-zinc-400 mb-6">
            Este link pode ter expirado ou o orçamento foi atualizado pela equipe comercial da Quark Energia.
          </p>
          <a
            href={WHATSAPP_FALLBACK_URL}
            target="_blank"
            rel="noreferrer"
            className="px-5 py-2.5 rounded-xl bg-lime-400 text-black font-semibold text-sm hover:bg-lime-300 transition-colors"
          >
            Falar com a Quark no WhatsApp
          </a>
        </div>
      </div>
    );
  }

  if (productOf(data.proposal.inputs) === "save") return <SaveDocument data={data} token={token!} />;
  return <ProposalDocument data={data} token={token!} />;
}

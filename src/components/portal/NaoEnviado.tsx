import React from "react";
import { AlertTriangle, Loader2, MessageCircle, RotateCcw } from "lucide-react";
import { linkWhatsApp } from "../../lib/portalPendentes";

/** O envio não foi confirmado: diz isso, deixa tentar de novo e oferece o WhatsApp com a mensagem pronta. */
export function NaoEnviado({ titulo, detalhe, whatsapp, onRetry, enviando, retryLabel = "Tentar de novo" }: {
  titulo: string;
  detalhe?: React.ReactNode;
  whatsapp: string;
  onRetry?: () => void;
  enviando?: boolean;
  retryLabel?: string;
}) {
  return (
    <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-left">
      <p className="flex gap-2 text-xs font-semibold text-rose-200">
        <AlertTriangle size={16} className="shrink-0" /> <span>{titulo}</span>
      </p>
      {detalhe && <div className="mt-1.5 text-xs break-words text-zinc-300">{detalhe}</div>}
      <div className="mt-3 flex flex-wrap gap-2">
        {onRetry && (
          <button type="button" onClick={onRetry} disabled={enviando} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50">
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} {retryLabel}
          </button>
        )}
        <a href={linkWhatsApp(whatsapp)} target="_blank" rel="noreferrer" className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500">
          <MessageCircle size={14} /> Pedir pelo WhatsApp
        </a>
      </div>
    </div>
  );
}

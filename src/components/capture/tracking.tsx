import { useEffect, useRef, useState } from "react";
import { getConsent, setConsent, type ConsentValue } from "@/lib/consent";
import { applyConsent, validIds, type TrackingIds } from "@/lib/tracking";

type Ids = { metaPixelId?: string | null; gaId?: string | null };

const ESCOLHIDO = "quark-consent";

function Escolha({ ids, onDone, className }: { ids: TrackingIds; onDone?: () => void; className: string }) {
  const choose = (value: ConsentValue) => {
    setConsent(value);
    applyConsent(value === "accepted", ids);
    window.dispatchEvent(new Event(ESCOLHIDO));
    onDone?.();
  };
  const button = "min-h-11 flex-1 cursor-pointer rounded-full px-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300";
  return (
    <div role="region" aria-label="Aviso de cookies" className={className}>
      <div className="mx-auto max-w-[480px]">
        <p className="text-xs leading-relaxed text-zinc-300">Usamos cookies de medição (Google Analytics e Meta Pixel) para saber de onde vêm os visitantes. Só carregam se você aceitar.</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => choose("declined")} className={`${button} border border-white/20 font-medium text-zinc-200`}>
            Recusar
          </button>
          <button type="button" onClick={() => choose("accepted")} className={`${button} bg-lime-300 font-semibold text-zinc-950`}>
            Aceitar
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Aviso de cookies das páginas públicas. Google Analytics e Meta só carregam depois do aceite.
 * Fica no fluxo, no topo da página: aparece na abertura e não cobre botão nem campo.
 */
export function TrackingScripts({ metaPixelId, gaId }: Ids) {
  const [visible, setVisible] = useState(false);
  const { ga4, meta } = validIds(gaId, metaPixelId);

  useEffect(() => {
    if (!ga4 && !meta) return;
    const saved = getConsent();
    if (saved === "accepted") applyConsent(true, { ga4, meta });
    setVisible(saved === null);
    const fechar = () => setVisible(false);
    window.addEventListener(ESCOLHIDO, fechar);
    return () => window.removeEventListener(ESCOLHIDO, fechar);
  }, [ga4, meta]);

  if (!visible) return null;
  return <Escolha ids={{ ga4, meta }} className="relative z-30 border-b border-white/10 bg-[#0E0A1C] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white" />;
}

/** Trocar a escolha ali mesmo, sem recarregar: o que foi digitado continua na tela. */
export function CookiePrefs({ metaPixelId, gaId }: Ids) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const { ga4, meta } = validIds(gaId, metaPixelId);
  useEffect(() => {
    if (aberto) caixa.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [aberto]);
  if (!ga4 && !meta) return null;
  return (
    <div ref={caixa}>
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="mx-auto block min-h-11 cursor-pointer text-[12px] text-zinc-400 underline">
        Preferências de cookies
      </button>
      {aberto && <Escolha ids={{ ga4, meta }} onDone={() => setAberto(false)} className="rounded-2xl border border-white/10 bg-[#0E0A1C] p-3 text-left text-white" />}
    </div>
  );
}

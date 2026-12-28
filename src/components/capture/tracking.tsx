import { useEffect, useState } from "react";
import { clearConsent, getConsent, setConsent, type ConsentValue } from "@/lib/consent";
import { loadTracking, validIds } from "@/lib/tracking";

type Ids = { metaPixelId?: string | null; gaId?: string | null };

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
    if (saved === "accepted") loadTracking({ ga4, meta });
    setVisible(saved === null);
  }, [ga4, meta]);

  if (!visible) return null;

  const choose = (value: ConsentValue) => {
    setConsent(value);
    setVisible(false);
    if (value === "accepted") loadTracking({ ga4, meta });
  };
  const button = "min-h-11 flex-1 cursor-pointer rounded-full px-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-300";

  return (
    <div role="region" aria-label="Aviso de cookies" className="relative z-30 border-b border-white/10 bg-[#0E0A1C] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white">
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

/** Trocar a escolha: apaga a salva e recarrega, o que também para a medição. */
export function CookiePrefs({ metaPixelId, gaId }: Ids) {
  const { ga4, meta } = validIds(gaId, metaPixelId);
  if (!ga4 && !meta) return null;
  return (
    <button
      type="button"
      onClick={() => {
        clearConsent();
        window.location.reload();
      }}
      className="mx-auto block min-h-11 cursor-pointer text-[12px] text-zinc-400 underline"
    >
      Preferências de cookies
    </button>
  );
}

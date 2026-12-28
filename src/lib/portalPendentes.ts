// Pedidos do portal que ficaram só no navegador (issue #60): a tela antiga os guardava mesmo quando
// o banco recusava. Aqui eles são lidos para avisar o cliente; nada novo é gravado neste armazenamento.

export const WHATSAPP_QUARK = "5582994241835";
export const linkWhatsApp = (texto: string) => `https://wa.me/${WHATSAPP_QUARK}?text=${encodeURIComponent(texto)}`;

export function lerLista<T = any>(chave: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(chave) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function removerDaLista(chave: string, ids: string[]) {
  if (!ids.length) return;
  try {
    localStorage.setItem(chave, JSON.stringify(lerLista<{ id: string }>(chave).filter((x) => !ids.includes(x.id))));
  } catch {
    /* sem armazenamento: o aviso só volta a aparecer */
  }
}

/** Guardado que já está no banco: mesmo conteúdo, criado com poucos minutos de diferença. */
export const mesmoPedido = (a: { created_at?: string }, b: { created_at?: string }) =>
  Math.abs(Date.parse(a.created_at ?? "") - Date.parse(b.created_at ?? "")) < 10 * 60_000;

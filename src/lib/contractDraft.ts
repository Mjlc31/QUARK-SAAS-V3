// Rascunho do modal de contrato, só nesta aba (sessionStorage): existe para não perder o que foi
// digitado quando a sessão expira. Some ao salvar, ao descartar e ao fechar.
const KEY = "quark_contrato_rascunho";

function ler(): { proposalId: string; dados: unknown } | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}
export const propostaEmRascunho = () => ler()?.proposalId ?? null;
export function lerRascunho<T>(proposalId: string): T | null {
  const r = ler();
  return r?.proposalId === proposalId ? (r.dados as T) : null;
}
export function salvarRascunho(proposalId: string, dados: unknown) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ proposalId, dados }));
  } catch {
    /* sem armazenamento: só perde a recuperação */
  }
}
export function limparRascunho() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* idem */
  }
}

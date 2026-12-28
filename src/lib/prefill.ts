// Nome e telefone da bio para a anamnese: ficam só nesta aba e são apagados depois de lidos.
const KEY = "quark_prefill";

export function savePrefill(nome: string, tel: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ nome, tel }));
  } catch {
    // sem armazenamento a anamnese abre em branco
  }
}

export function readPrefill(): { nome?: string; tel?: string } {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function clearPrefill(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nada guardado
  }
}

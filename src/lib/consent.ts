// Escolha do visitante sobre cookies de medição. Guardada só no próprio navegador; não sai daqui.
export type ConsentValue = 'accepted' | 'declined';

const KEY = 'quark_cookie_consent';

export function getConsent(): ConsentValue | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === 'accepted' || value === 'declined' ? value : null;
  } catch {
    return null;
  }
}

export function setConsent(value: ConsentValue): void {
  try {
    window.localStorage.setItem(KEY, value);
  } catch {
    // navegador bloqueou o armazenamento: o aviso volta na próxima visita
  }
}

export function clearConsent(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // sem armazenamento não há escolha salva
  }
}

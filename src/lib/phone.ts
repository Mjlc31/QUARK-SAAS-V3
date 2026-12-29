/** Só os dígitos, sem 0 inicial e sem o +55. Com 10 ou 11 dígitos, 55 é o DDD e fica. */
export function phoneDigits(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length > 11 && digits.startsWith("55") ? digits.slice(2).replace(/^0+/, "") : digits;
}

export function phoneValid(value: string): boolean {
  const { length } = phoneDigits(value);
  return length === 10 || length === 11;
}

// Não corta o excesso: cortar gravaria um número errado. Quem passa de 11 é barrado antes do envio.
export function maskPhone(value: string): string {
  const d = phoneDigits(value);
  if (d.length <= 2) return d ? `(${d}` : "";
  const cut = d.length <= 10 ? 6 : 7;
  if (d.length <= cut) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}-${d.slice(cut)}`;
}

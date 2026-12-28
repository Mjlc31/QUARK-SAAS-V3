/**
 * "Hoje" é o dia de Maceió, não o de Londres: `toISOString()` vira o dia seguinte às 21h.
 */
export const TZ = "America/Maceio";

/** Dia de Maceió ('YYYY-MM-DD') de um instante. Data que já é só de dia volta como está. */
export function maceioDay(v = new Date()) {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return new Date(v).toLocaleDateString("sv-SE", { timeZone: TZ });
}

export const todayIso = () => maceioDay();

const shift = (day, months, days) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d + days)).toISOString().slice(0, 10);
};

/** Hoje (ou `from`) mais `n` dias. */
export const addDaysIso = (n, from = new Date()) => shift(maceioDay(from), 0, n);

/** Hoje (ou `from`) mais `n` meses; dia que não existe transborda, como no `setMonth`. */
export const addMonthsIso = (n, from = new Date()) => shift(maceioDay(from), n, 0);

/** Os últimos `n` meses no calendário de Maceió, do mais antigo ao atual, ao meio-dia UTC do dia 1º. */
export function lastMonths(n, now = new Date()) {
  const [y, m] = maceioDay(now).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - n + i, 1, 12)));
}

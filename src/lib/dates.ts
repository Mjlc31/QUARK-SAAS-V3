/**
 * "Hoje" é o dia de Maceió, não o de Londres: `toISOString()` vira o dia seguinte às 21h.
 */
export const TZ = "America/Maceio";

/** Dia de Maceió ('YYYY-MM-DD') de um instante. Data que já é só de dia volta como está. */
export function maceioDay(v: Date | string | number = new Date()): string {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return new Date(v).toLocaleDateString("sv-SE", { timeZone: TZ });
}

export const todayIso = () => maceioDay();

const shift = (day: string, months: number, days: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d + days)).toISOString().slice(0, 10);
};

/** Hoje (ou `from`) mais `n` dias. */
export const addDaysIso = (n: number, from: Date | string = new Date()) => shift(maceioDay(from), 0, n);

/** Hoje (ou `from`) mais `n` meses; dia que não existe transborda, como no `setMonth`. */
export const addMonthsIso = (n: number, from: Date | string = new Date()) => shift(maceioDay(from), n, 0);

/** Dia de um registro. Meia-noite UTC exata é data sem hora guardada como instante: vale o próprio dia. */
export const recordDay = (v: Date | string) =>
  typeof v === "string" && /T00:00:00(\.0+)?(Z|\+00:00)$/.test(v) ? v.slice(0, 10) : maceioDay(v);

// Horários do agendamento em lote. A tela (prévia) e o servidor (gravação) usam esta mesma função.
import { maceioDay } from './dates.js';

export const ERRO_DATA_LOTE = 'Data de início inválida. Escolha uma data no calendário.';

// Maceió não tem horário de verão: UTC-3 o ano todo.
const emMaceio = (dia, hh, mm) => new Date(`${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`);

/**
 * Instante de cada post do lote: o primeiro na data e hora escolhidas (de Maceió),
 * os seguintes um intervalo depois. Devolve null se a data de início for inválida.
 */
export function horariosDoLote(total, config, now = new Date()) {
  const { start_date: startDate, time_of_day: timeOfDay, interval_hours: intervalHours } = config || {};
  const [h, m] = String(timeOfDay || '').split(':').map((v) => (v === '' ? NaN : Number(v)));
  const hora = Number.isInteger(h) && h >= 0 && h <= 23 ? h : 18;
  const minuto = Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0;

  let base;
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    // 31/02 não existe: o Date "transbordaria" para março
    const meioDia = new Date(`${startDate}T12:00:00Z`);
    if (Number.isNaN(meioDia.getTime()) || !meioDia.toISOString().startsWith(startDate)) return null;
    base = emMaceio(startDate, hora, minuto);
  } else {
    const inicio = startDate === undefined || startDate === null ? now : new Date(startDate || NaN);
    if (Number.isNaN(inicio.getTime())) return null;
    base = timeOfDay ? emMaceio(maceioDay(inicio), hora, minuto) : inicio;
  }

  const passo = (Number(intervalHours) > 0 ? Number(intervalHours) : 24) * 60 * 60 * 1000;
  return Array.from({ length: total }, (_, i) => new Date(base.getTime() + i * passo).toISOString());
}

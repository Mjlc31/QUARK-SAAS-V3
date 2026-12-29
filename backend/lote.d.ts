export const ERRO_DATA_LOTE: string;
export function horariosDoLote(
  total: number,
  config: { start_date?: string | null; time_of_day?: string; interval_hours?: number } | null,
  now?: Date,
): string[] | null;

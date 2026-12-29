export const withTimeout = <T,>(p: PromiseLike<T>, ms = 2500): Promise<T> =>
  Promise.race([Promise.resolve(p), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

type Result<T> = { data: T[] | null; error: { message: string } | null };

/** Leitura que falha de verdade: erro ou demora viram exceção, nunca lista vazia nem exemplo. */
export async function readRows<T>(query: PromiseLike<Result<T>>): Promise<T[]> {
  const { data, error } = await withTimeout(query, 10_000);
  if (error) throw new Error(error.message);
  return data ?? [];
}

// shortcut: se a resposta se perder depois de o banco gravar, a pessoa vê erro e pode repetir o envio; usar id gerado no aparelho se isso duplicar registros.
/** Gravação confirmada. Use com `.select()`: a RLS pode recusar sem erro, e aí voltam 0 linhas. */
export async function confirmWrite<T>(query: PromiseLike<Result<T>>): Promise<T> {
  const rows = await readRows(query);
  if (!rows.length) throw new Error("O banco não confirmou a gravação.");
  return rows[0];
}

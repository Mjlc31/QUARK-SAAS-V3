/** Falha de leitura: nunca mostrar lista vazia nem exemplo no lugar do dado. */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => unknown }) {
  return (
    <div role="alert" className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-2xl border border-white/5 p-8 text-center">
      <div>
        <p className="font-semibold text-white">Não foi possível carregar {what}</p>
        <p className="mt-1 text-sm text-zinc-400">Verifique a conexão e tente de novo.</p>
      </div>
      <button onClick={() => onRetry()} className="min-h-11 rounded-xl bg-zinc-800 px-5 text-sm font-semibold text-white transition hover:bg-zinc-700">
        Tentar de novo
      </button>
    </div>
  );
}

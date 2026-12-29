import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui";

type Falha = { status?: number; code?: string; message?: string } | null | undefined;

export const sessaoExpirada = (e: Falha) => e?.status === 401 || e?.code === "PGRST301" || /JWT expired|Não autenticado/i.test(e?.message ?? "");
const semPermissao = (e: Falha) => e?.status === 403 || e?.code === "42501";

/** Volta para a tela de login sem sair da página: depois de entrar, o usuário cai onde estava. */
const entrarDeNovo = () => void supabase.auth.signOut({ scope: "local" });

export function LoadError({ error, onRetry, title = "Não foi possível carregar" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const e = error as Falha;
  const expirada = sessaoExpirada(e);
  const restrito = !expirada && semPermissao(e);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-500/20">
      <span className="min-w-0 flex-1">{expirada ? "Sessão expirada" : restrito ? "Acesso restrito à equipe" : title}</span>
      {expirada ? (
        <Button size="sm" variant="secondary" className="max-sm:h-11" onClick={entrarDeNovo}>Entrar de novo</Button>
      ) : !restrito && onRetry ? (
        <Button size="sm" variant="secondary" className="max-sm:h-11" onClick={onRetry}>Tentar de novo</Button>
      ) : null}
    </div>
  );
}

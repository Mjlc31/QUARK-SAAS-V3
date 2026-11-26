import { useEffect, useState } from "react";
import { Lock, ShieldAlert } from "lucide-react";
import { toast } from "react-hot-toast";
import { Button, Field, Input, Modal } from "@/components/ui";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabaseClient";

/**
 * Modal de reautenticação rápida dentro do editor:
 * permite renovar a sessão Supabase sem sair da página nem perder o orçamento preenchido.
 */
export function ReauthModal({
  open,
  defaultEmail,
  onClose,
  onSuccess,
}: {
  open: boolean;
  defaultEmail?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { login } = useAuth();
  const [email, setEmail] = useState(defaultEmail || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (open && defaultEmail && !email) {
      setEmail(defaultEmail);
    }
  }, [open, defaultEmail, email]);

  if (!open) return null;

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!email.trim() || !password) {
      setErrMsg("Informe seu e-mail e senha.");
      return;
    }
    setErrMsg("");
    setLoading(true);
    try {
      const loginResult = await Promise.race([
        login(email.trim(), password),
        new Promise<{ error: { message: string } }>((resolve) =>
          setTimeout(() => resolve({ error: { message: "Tempo limite excedido ao autenticar. Tente novamente." } }), 10_000)
        ),
      ]);
      if (loginResult.error) {
        setErrMsg(loginResult.error.message?.includes("Invalid login") ? "E-mail ou senha incorretos." : loginResult.error.message || "Falha ao autenticar.");
        return;
      }
      const { data: sess } = await supabase.auth.getSession();
      if (!sess?.session?.access_token) {
        setErrMsg("Não foi possível confirmar a sessão no servidor. Recarregue a página e faça login novamente.");
        return;
      }
      toast.success("Sessão renovada! Salvando...");
      setPassword("");
      onSuccess();
    } catch (err: any) {
      setErrMsg(err?.message || "Erro inesperado ao autenticar.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-400" /> Sessão expirada
        </span>
      }
      subtitle="Seu rascunho foi preservado nesta aba. Confirme sua senha para continuar e salvar no banco."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="button" loading={loading} onClick={() => handleSubmit()}>
            <Lock className="h-4 w-4" /> Entrar e salvar
          </Button>
        </>
      }
    >
      <form id="reauth-proposal-form" onSubmit={handleSubmit} className="grid gap-4">
        <Field label="E-mail">
          <Input
            type="email"
            autoFocus={!defaultEmail}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
          />
        </Field>
        <Field label="Senha">
          <Input
            type="password"
            autoFocus={!!defaultEmail}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </Field>
        {errMsg && (
          <p className="rounded-xl border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">
            {errMsg}
          </p>
        )}
      </form>
    </Modal>
  );
}

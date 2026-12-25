-- Aviso por e-mail para a equipe (issue #51). Fase 1: lead novo.
-- O banco só enfileira (sem dado pessoal: evento + id); a Edge Function email-notify monta e envia.
-- Fase 2 (outros eventos) usa a mesma fila: novo gatilho gravando outro `event` + um montador na função.
-- Antes de aplicar: segredo `email_notify_secret` no Vault (mesmo valor de EMAIL_NOTIFY_SECRET na função).
-- Depende de pg_net e pg_cron (já instalados).

CREATE TABLE IF NOT EXISTS public.email_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  entity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  batch_id uuid,                 -- leads enviados no mesmo e-mail; é a chave de idempotência no Resend
  claimed_at timestamptz,        -- última tentativa (também limita o ritmo de envio)
  attempts int NOT NULL DEFAULT 0,
  sent_at timestamptz,
  last_error text,               -- texto fixo, sem dado pessoal
  UNIQUE (event, entity_id)      -- um aviso por evento e registro
);
ALTER TABLE public.email_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.email_notifications TO service_role;
CREATE INDEX IF NOT EXISTS idx_email_notifications_pending ON public.email_notifications (created_at) WHERE sent_at IS NULL;

-- Reserva o próximo lote: no máximo 1 e-mail a cada 2 min e 80 por 24h; o que chegar no intervalo sai agrupado.
-- Falha repete o MESMO lote após 5, 20, 80 e 320 min (5 tentativas).
CREATE OR REPLACE FUNCTION public.claim_email_batch()
 RETURNS SETOF public.email_notifications
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_batch uuid;
  v_event text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('claim_email_batch'));

  IF EXISTS (SELECT 1 FROM email_notifications WHERE claimed_at > clock_timestamp() - interval '2 minutes') THEN
    RETURN;
  END IF;

  SELECT batch_id INTO v_batch FROM email_notifications
  WHERE sent_at IS NULL AND batch_id IS NOT NULL AND attempts < 5
    AND claimed_at < clock_timestamp() - (interval '5 minutes' * power(4, attempts - 1))
  ORDER BY created_at LIMIT 1;

  IF v_batch IS NULL THEN
    IF (SELECT count(DISTINCT batch_id) FROM email_notifications WHERE claimed_at > clock_timestamp() - interval '24 hours') >= 80 THEN
      RETURN;
    END IF;
    SELECT event INTO v_event FROM email_notifications
    WHERE sent_at IS NULL AND batch_id IS NULL ORDER BY created_at LIMIT 1;
    IF v_event IS NULL THEN
      RETURN;
    END IF;
    v_batch := gen_random_uuid();
    UPDATE email_notifications SET batch_id = v_batch WHERE id IN (
      SELECT id FROM email_notifications
      WHERE sent_at IS NULL AND batch_id IS NULL AND event = v_event
      ORDER BY created_at LIMIT 20);
  END IF;

  RETURN QUERY
    UPDATE email_notifications SET claimed_at = clock_timestamp(), attempts = attempts + 1
    WHERE batch_id = v_batch AND sent_at IS NULL
    RETURNING *;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_email_batch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_batch() TO service_role;

-- Gatilho próprio em opportunities. Quem gravou é decidido pela sessão, não por user_id
-- (o banco preenche um usuário padrão quando não há login):
--   anon                          -> formulários do site e cadastro público
--   authenticated fora da equipe  -> cadastro público de quem está logado como cliente
--   service_role com "Site - ..." -> captura por fatura/consumo do site (QUARKLP /api/fatura)
-- Equipe logada, backend local e SQL direto não geram aviso.
CREATE OR REPLACE FUNCTION public.enqueue_email_new_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_role text;
BEGIN
  -- Nada aqui pode impedir a gravação do lead.
  BEGIN
    v_role := auth.role();
    IF NEW.deleted_at IS NULL AND (
         v_role = 'anon'
      OR (v_role = 'authenticated' AND NOT public.is_team_member())
      OR (v_role = 'service_role' AND NEW.source LIKE 'Site - %')
    ) THEN
      INSERT INTO email_notifications (event, entity_id) VALUES ('lead_novo', NEW.id)
      ON CONFLICT (event, entity_id) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'aviso por e-mail não enfileirado: %', SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.enqueue_email_new_lead() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_email_new_lead ON public.opportunities;
CREATE TRIGGER trg_email_new_lead
  AFTER INSERT ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_email_new_lead();

-- pg_net só dispara depois do commit, então o lead não espera pelo e-mail.
CREATE OR REPLACE FUNCTION public.dispatch_email_notify()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'pg_temp'
AS $function$
DECLARE
  v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'email_notify_secret' LIMIT 1;
  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'email_notify_secret não configurado no Supabase Vault';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := 'https://sumydaewtszecrvdgoku.supabase.co/functions/v1/email-notify',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-email-notify-secret', v_secret)
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.dispatch_email_notify() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_email_notify() TO service_role;

CREATE OR REPLACE FUNCTION public.email_notifications_dispatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    PERFORM public.dispatch_email_notify();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'email-notify não chamada: %', SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.email_notifications_dispatch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS email_notifications_dispatch ON public.email_notifications;
CREATE TRIGGER email_notifications_dispatch
  AFTER INSERT ON public.email_notifications
  FOR EACH ROW EXECUTE FUNCTION public.email_notifications_dispatch();

-- Agrupados e novas tentativas.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'email-notify-retry';
SELECT cron.schedule('email-notify-retry', '*/3 * * * *', $$
  SELECT public.dispatch_email_notify()
  WHERE EXISTS (SELECT 1 FROM public.email_notifications WHERE sent_at IS NULL AND attempts < 5);
$$);

-- Rollback (comentado; aplicar só com OK do Arthur):
-- SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'email-notify-retry';
-- DROP TRIGGER IF EXISTS trg_email_new_lead ON public.opportunities;
-- DROP FUNCTION IF EXISTS public.enqueue_email_new_lead();
-- DROP FUNCTION IF EXISTS public.claim_email_batch();
-- DROP TABLE IF EXISTS public.email_notifications;  -- só a fila; nenhum dado comercial
-- DROP FUNCTION IF EXISTS public.email_notifications_dispatch();
-- DROP FUNCTION IF EXISTS public.dispatch_email_notify();

-- Notificações de tarefas (WhatsApp + Google Agenda) pela Edge Function task-notify.
-- O banco só avisa "há trabalho"; a função lê o estado real das tarefas e é idempotente.

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS notified_at timestamptz,        -- WhatsApp de "nova tarefa" enviado (ou reivindicado)
  ADD COLUMN IF NOT EXISTS notify_error text,
  ADD COLUMN IF NOT EXISTS calendar_id text,               -- agenda onde o evento foi criado
  ADD COLUMN IF NOT EXISTS calendar_event_id text,
  ADD COLUMN IF NOT EXISTS calendar_state text;            -- último estado sincronizado: open | done | deleted

-- Tarefas antigas não disparam nada retroativo.
UPDATE public.tasks SET
  notified_at = COALESCE(notified_at, now()),
  calendar_state = CASE WHEN deleted_at IS NOT NULL THEN 'deleted' WHEN completed THEN 'done' ELSE 'open' END
WHERE calendar_state IS NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_pending_notify ON public.tasks (created_at) WHERE notified_at IS NULL;

-- Garante um único resumo diário mesmo com chamadas repetidas.
CREATE TABLE IF NOT EXISTS public.task_digest_log (
  day date PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.task_digest_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.task_digest_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.dispatch_task_notify(p_body jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'pg_temp'
AS $function$
DECLARE
  v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'task_notify_secret'
  LIMIT 1;

  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'task_notify_secret não configurado no Supabase Vault';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://sumydaewtszecrvdgoku.supabase.co/functions/v1/task-notify',
    body := COALESCE(p_body, '{}'::jsonb),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-task-notify-secret', v_secret
    )
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.dispatch_task_notify(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_task_notify(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.tasks_dispatch_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.dispatch_task_notify('{}'::jsonb);
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.tasks_dispatch_notify() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tasks_dispatch_notify ON public.tasks;
CREATE TRIGGER tasks_dispatch_notify
  AFTER INSERT OR UPDATE OF data, completed, deleted_at ON public.tasks  -- o app grava só `data`
  FOR EACH STATEMENT EXECUTE FUNCTION public.tasks_dispatch_notify();

-- Reprocesso (falhas/atrasos) a cada 10 min e resumo diário às 08:00 de Maceió (11:00 UTC).
CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('task-notify-retry', 'task-notify-digest');

SELECT cron.schedule('task-notify-retry', '*/10 * * * *', $$
  SELECT public.dispatch_task_notify('{}'::jsonb);
$$);

SELECT cron.schedule('task-notify-digest', '0 11 * * *', $$
  SELECT public.dispatch_task_notify('{"mode":"digest"}'::jsonb);
$$);

-- Rollback:
-- SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('task-notify-retry', 'task-notify-digest');
-- DROP TRIGGER IF EXISTS tasks_dispatch_notify ON public.tasks;
-- DROP FUNCTION IF EXISTS public.tasks_dispatch_notify();
-- DROP FUNCTION IF EXISTS public.dispatch_task_notify(jsonb);
-- DROP TABLE IF EXISTS public.task_digest_log;
-- DROP INDEX IF EXISTS idx_tasks_pending_notify;
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS calendar_state, DROP COLUMN IF EXISTS calendar_event_id, DROP COLUMN IF EXISTS calendar_id, DROP COLUMN IF EXISTS notify_error, DROP COLUMN IF EXISTS notified_at;

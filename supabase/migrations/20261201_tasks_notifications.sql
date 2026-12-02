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

CREATE OR REPLACE FUNCTION public.tasks_dispatch_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM net.http_post(
    url := 'https://sumydaewtszecrvdgoku.supabase.co/functions/v1/task-notify',
    body := '{}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb
  );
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
  SELECT net.http_post(url := 'https://sumydaewtszecrvdgoku.supabase.co/functions/v1/task-notify',
                       body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb);
$$);

SELECT cron.schedule('task-notify-digest', '0 11 * * *', $$
  SELECT net.http_post(url := 'https://sumydaewtszecrvdgoku.supabase.co/functions/v1/task-notify',
                       body := '{"mode":"digest"}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb);
$$);

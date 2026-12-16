-- Claim do envio de WhatsApp da task-notify (issue #23).
-- Antes, notified_at era usado como claim e ficava marcado mesmo sem envio.
-- Agora notified_at só é gravado após envio real; notify_claimed_at marca envio em andamento (validade de 5 min).
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS notify_claimed_at timestamptz;

-- Rollback (comentado; aplicar só com OK do Arthur):
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS notify_claimed_at;

-- Teste da fila de aviso de lead. SÓ em Postgres descartável, nunca em produção:
--   docker run -d --rm --name qmail -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
--   cd supabase; cat tests/email_lead_base.sql migrations/20261225120000_email_notifications.sql \
--     migrations/20261225120000_email_notifications.sql tests/email_lead_asserts.sql | docker exec -i qmail psql -U postgres -q -v ON_ERROR_STOP=1
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('supabase_migrations', 'cron', 'vault', 'net')) THEN
    RAISE EXCEPTION 'Isto parece um banco de verdade: use um Postgres vazio.';
  END IF;
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth; CREATE SCHEMA vault; CREATE SCHEMA net; CREATE SCHEMA cron;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('teste.role', true), '') $$;
CREATE FUNCTION public.is_team_member() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('teste.team', true), '') = 'sim' $$;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('email_notify_secret', 'falso');
CREATE TABLE net.chamadas (url text);
CREATE FUNCTION net.http_post(url text, body jsonb, headers jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.chamadas VALUES (url) RETURNING 1::bigint $$;
CREATE TABLE cron.job (jobname text, command text);
CREATE FUNCTION cron.schedule(jobname text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job VALUES (jobname, command) RETURNING 1::bigint $$;
CREATE FUNCTION cron.unschedule(j text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = j RETURNING true $$;
CREATE TABLE public.opportunities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, source text, deleted_at timestamptz);
GRANT INSERT, SELECT ON public.opportunities TO anon, authenticated, service_role;

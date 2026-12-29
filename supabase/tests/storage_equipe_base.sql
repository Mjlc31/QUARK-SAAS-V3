-- Teste da #40. SÓ em Postgres descartável:
--   docker run -d --rm --name q40 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
--   cat supabase/tests/storage_equipe_base.sql supabase/migrations/20261223150000_storage_media_equipe.sql \
--       supabase/tests/storage_equipe_asserts.sql | docker exec -i q40 psql -U postgres -v ON_ERROR_STOP=1
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id serial PRIMARY KEY, bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage, public TO anon, authenticated;
GRANT ALL ON storage.objects TO anon, authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA storage TO anon, authenticated;
-- quem é equipe, no teste
CREATE FUNCTION public.is_team_member() RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT current_setting('teste.equipe', true) = 'sim' $$;

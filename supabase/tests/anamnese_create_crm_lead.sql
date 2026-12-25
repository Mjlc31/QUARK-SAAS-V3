-- Autoteste da #36. SÓ em Postgres descartável e vazio (cria tabelas):
--   docker run -d --rm --name q36 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
--   cat supabase/tests/anamnese_create_crm_lead.sql supabase/migrations/20261223120000_anamnese_respostas.sql \
--       supabase/tests/anamnese_asserts.sql | docker exec -i q36 psql -U postgres -v ON_ERROR_STOP=1
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'select null::uuid';
CREATE TABLE public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, phone text, email text, city text, address text,
  avg_bill numeric, consumption_kwh numeric, source text, notes text, segment text, roof_type text, connection_type text,
  temperature text, user_id uuid, status text, services text[], deleted_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());

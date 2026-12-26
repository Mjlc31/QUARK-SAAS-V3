-- Teste de "negócio existente não é estragado". SÓ em Postgres descartável, nunca em produção:
--   docker run -d --rm --name qneg -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
--   cd supabase; N=20261224120000_protege_negocio_existente; M=20261225150000_mesmo_telefone_nao_mistura
--   roda() { cat "$@" | docker exec -i qneg psql -U postgres -q -v ON_ERROR_STOP=1; }
--   B="tests/negocio_existente_base.sql rollback/${N}_rollback.sql migrations/$N.sql"
-- Sem o complemento (os cenários dele têm de FALHAR):
--   roda $B tests/negocio_existente_asserts.sql
-- Com o complemento rodado duas vezes (tem de PASSAR; a base recria tudo):
--   roda $B migrations/$M.sql migrations/$M.sql tests/negocio_existente_asserts.sql
-- Colunas, índices únicos, gatilhos e permissões copiados da produção em 24/12/2026 (só o que as funções usam).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'supabase_migrations') THEN
    RAISE EXCEPTION 'Isto parece um banco Supabase de verdade: este teste apaga o schema public.';
  END IF;
  -- No mesmo bloco da trava: sem ON_ERROR_STOP, o psql seguiria para um DROP solto
  DROP SCHEMA IF EXISTS public CASCADE;
  DROP SCHEMA IF EXISTS auth CASCADE;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
END $$;
SET client_min_messages = warning;
CREATE SCHEMA public;
CREATE SCHEMA auth;
CREATE SCHEMA IF NOT EXISTS extensions;

-- Sessão da equipe
CREATE TABLE auth.users (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('7dacc88f-9ebd-4710-a1be-0647841db24a');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'authenticated'::text $$;
CREATE FUNCTION public.is_team_member() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
-- Criação do login do portal: fora deste teste
CREATE FUNCTION public._provision_client_portal_user(p_client_id uuid, p_custom_password text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.provision_client_portal_user(p_client_id uuid, p_custom_password text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;

CREATE FUNCTION public.clean_phone_br(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $$
  SELECT CASE WHEN p IS NULL THEN NULL
    WHEN regexp_replace(p, '[^0-9]', '', 'g') ~ '^55[0-9]{10,11}$' THEN substring(regexp_replace(p, '[^0-9]', '', 'g') from 3)
    ELSE regexp_replace(p, '[^0-9]', '', 'g') END
$$;

CREATE TABLE public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, phone text, city text, amount numeric DEFAULT 0,
  status text DEFAULT 'Lead', user_id uuid DEFAULT auth.uid(), created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  email varchar, cpf_cnpj varchar, birth_date date, system_power numeric, address varchar, loss_reason varchar,
  consumption_kwh numeric, connection_type text, roof_type text, avg_bill numeric, deleted_at timestamptz,
  segment text, services text[], source text, temperature text, notes text,
  value numeric GENERATED ALWAYS AS (amount) STORED, pipeline_stage text GENERATED ALWAYS AS (status) STORED,
  client_name text GENERATED ALWAYS AS (title) STORED);
CREATE TABLE public.client_portal_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text UNIQUE, phone text,
  cpf text CONSTRAINT uq_client_portal_cpf UNIQUE, birth_date date, is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(), user_id uuid, deleted_at timestamptz, auth_user_id uuid,
  opportunity_id uuid CONSTRAINT uq_client_portal_opportunity_id UNIQUE REFERENCES public.opportunities(id) ON DELETE SET NULL,
  city text, state text, system_size_kw numeric, notes text, contract_value numeric, system_cost numeric, updated_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX client_portal_users_cpf_unique_idx ON public.client_portal_users (regexp_replace(cpf, '[^0-9]', '', 'g')) WHERE cpf IS NOT NULL;
CREATE TABLE public.proposals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text, lead_id text, opportunity_id uuid, status text,
  final_price numeric, power_kwp numeric, created_at timestamptz DEFAULT now());
CREATE TABLE public.financial_transactions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text, description text NOT NULL, type text NOT NULL, category text NOT NULL,
  amount numeric NOT NULL, date date NOT NULL, note text, user_id uuid, created_at timestamptz DEFAULT now(), deleted_at timestamptz,
  status text, opportunity_id uuid REFERENCES public.opportunities(id) ON DELETE SET NULL, updated_at timestamptz);
CREATE TABLE public.prolabore_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), opportunity_id uuid UNIQUE REFERENCES public.opportunities(id) ON DELETE CASCADE,
  client_name text NOT NULL, city text, system_size_kw numeric, module_power_w numeric, module_count int,
  contract_revenue numeric NOT NULL DEFAULT 0, kit_cost numeric NOT NULL DEFAULT 0, installation_cost numeric NOT NULL DEFAULT 0,
  material_cost numeric NOT NULL DEFAULT 0, signature_cost numeric NOT NULL DEFAULT 0, commission_cost numeric NOT NULL DEFAULT 0,
  tax_rate numeric NOT NULL DEFAULT 5, user_id uuid, updated_at timestamptz, deleted_at timestamptz, settlement_date date);
CREATE TABLE public.project_tracking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid REFERENCES public.client_portal_users(id) ON DELETE SET NULL,
  user_id uuid, phase text NOT NULL, phase_label text NOT NULL, started_at timestamptz, notes text, is_current boolean DEFAULT false,
  opportunity_id uuid REFERENCES public.opportunities(id) ON DELETE SET NULL, deleted_at timestamptz);
CREATE UNIQUE INDEX uq_project_tracking_active_client_phase ON public.project_tracking (client_id, phase) WHERE deleted_at IS NULL AND client_id IS NOT NULL;
CREATE UNIQUE INDEX uq_project_tracking_one_current ON public.project_tracking (client_id) WHERE deleted_at IS NULL AND is_current = true AND client_id IS NOT NULL;

-- Cascas com as permissões de produção; o corpo vem do rollback (antigo) e da migration (novo)
CREATE FUNCTION public.save_opportunity(p_opp jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT p_opp $$;
CREATE FUNCTION public.handle_opportunity_won() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE FUNCTION public.sync_opportunity_to_client_portal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE FUNCTION public.trg_opportunity_convert_to_client() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.save_opportunity(jsonb), public.handle_opportunity_won(), public.sync_opportunity_to_client_portal() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_opportunity(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_opportunity_won(), public.sync_opportunity_to_client_portal() TO service_role;

CREATE FUNCTION public.trg_sanitize_client_portal_users() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.email := NULLIF(lower(trim(NEW.email)), '');
  NEW.cpf := NULLIF(regexp_replace(NEW.cpf, '\D', '', 'g'), '');
  NEW.phone := NULLIF(trim(NEW.phone), '');
  RETURN NEW;
END $$;
CREATE TRIGGER trg_client_portal_users_sanitize BEFORE INSERT OR UPDATE ON public.client_portal_users FOR EACH ROW EXECUTE FUNCTION public.trg_sanitize_client_portal_users();
CREATE TRIGGER trg_opportunity_convert_client AFTER INSERT OR UPDATE OF status ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.trg_opportunity_convert_to_client();
ALTER TABLE public.opportunities DISABLE TRIGGER trg_opportunity_convert_client; -- como em produção
CREATE TRIGGER trg_opportunity_won AFTER INSERT OR UPDATE OF status, amount, system_power ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.handle_opportunity_won();
CREATE TRIGGER trg_sync_opportunity_to_client_portal_trigger AFTER UPDATE OF cpf_cnpj, email, phone, title, client_name ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.sync_opportunity_to_client_portal();

-- Base mínima (banco descartável) para testar 20261228120000_contrato_so_versao_nova.sql.
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE public.settings (id int PRIMARY KEY, data jsonb);
CREATE TABLE public.profiles (id uuid PRIMARY KEY, name text, email text, phone text);
CREATE TABLE public.documents (id uuid PRIMARY KEY, user_id uuid, kind text, title text, data jsonb, status text, hash text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), completed_at timestamptz);
CREATE TABLE public.document_signers (id serial PRIMARY KEY, document_id uuid, role text, name text, cpf text, token text,
  signed_at timestamptz, signed_name text, signed_cpf text, signature text, ip text, user_agent text);
CREATE TABLE public.generated_contracts (id uuid PRIMARY KEY, proposal_id text, version int, status text, document_id uuid);
INSERT INTO public.settings VALUES (1, '{"company_name":"Quark Teste"}');

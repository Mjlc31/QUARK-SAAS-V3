-- Estrutura mínima igual à de produção (dados inventados). Rodar em Postgres descartável, nunca em produção:
-- cat tests/gravar_manutencao_base.sql rollback/20261227180000_*.sql migrations/20261227180000_*.sql tests/gravar_manutencao_asserts.sql | psql -v ON_ERROR_STOP=1
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO authenticated;
CREATE TABLE auth.users (id uuid PRIMARY KEY); -- sem GRANT para authenticated, como em produção
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, role text);
CREATE TABLE opportunities (id uuid PRIMARY KEY);
CREATE TABLE client_portal_users (id uuid PRIMARY KEY, name text, auth_user_id uuid, opportunity_id uuid);
CREATE FUNCTION is_team_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role NOT ILIKE '%client%') $$;
CREATE FUNCTION get_client_profile_id() RETURNS uuid LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $$
  SELECT id FROM client_portal_users WHERE auth_user_id = auth.uid() LIMIT 1 $$;

CREATE TABLE maintenance_services (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id uuid REFERENCES client_portal_users(id) ON DELETE SET NULL, opportunity_id uuid, client_name text, service_type text, status text, deleted_at timestamptz);
CREATE TABLE support_tickets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid REFERENCES client_portal_users(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, subject text NOT NULL, status text, opportunity_id uuid, deleted_at timestamptz);
CREATE TABLE ticket_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_id uuid REFERENCES support_tickets(id), sender_type text, message text NOT NULL);
CREATE TABLE maintenance_alerts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, status text);

CREATE FUNCTION handle_defaults() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF NEW.opportunity_id IS NULL AND NEW.client_id IS NOT NULL THEN SELECT opportunity_id INTO NEW.opportunity_id FROM client_portal_users WHERE id = NEW.client_id; END IF;
  IF NEW.user_id IS NULL THEN NEW.user_id := auth.uid(); END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION trg_sanitize_maintenance_services() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
CREATE FUNCTION trg_sanitize_support_tickets() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
CREATE FUNCTION trg_sanitize_maintenance_alerts() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
CREATE TRIGGER trg_maintenance_service_defaults BEFORE INSERT OR UPDATE ON maintenance_services FOR EACH ROW EXECUTE FUNCTION handle_defaults();
CREATE TRIGGER trg_maintenance_services_sanitize BEFORE INSERT OR UPDATE ON maintenance_services FOR EACH ROW EXECUTE FUNCTION trg_sanitize_maintenance_services();
CREATE TRIGGER trg_support_ticket_defaults BEFORE INSERT OR UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION handle_defaults();
CREATE TRIGGER trg_support_tickets_sanitize BEFORE INSERT OR UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION trg_sanitize_support_tickets();
CREATE TRIGGER trg_maintenance_alerts_sanitize BEFORE INSERT OR UPDATE ON maintenance_alerts FOR EACH ROW EXECUTE FUNCTION trg_sanitize_maintenance_alerts();

ALTER TABLE client_portal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON client_portal_users FOR SELECT USING (auth_user_id = auth.uid());
CREATE POLICY team ON client_portal_users TO authenticated USING (is_team_member()) WITH CHECK (is_team_member());
CREATE POLICY team ON maintenance_services TO authenticated USING (is_team_member()) WITH CHECK (is_team_member());
CREATE POLICY own_insert ON maintenance_services FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY client_select ON maintenance_services FOR SELECT USING (client_id = get_client_profile_id());
CREATE POLICY own_select ON maintenance_services FOR SELECT USING (auth.uid() = user_id AND deleted_at IS NULL);
CREATE POLICY team ON support_tickets TO authenticated USING (is_team_member()) WITH CHECK (is_team_member());
CREATE POLICY client_insert ON support_tickets FOR INSERT WITH CHECK (client_id = get_client_profile_id());
CREATE POLICY client_select ON support_tickets FOR SELECT USING (client_id = get_client_profile_id());
CREATE POLICY team ON ticket_messages TO authenticated USING (is_team_member()) WITH CHECK (is_team_member());
CREATE POLICY client_insert ON ticket_messages FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM support_tickets t WHERE t.id = ticket_id AND t.client_id = get_client_profile_id()));
CREATE POLICY client_select ON ticket_messages FOR SELECT USING (EXISTS (SELECT 1 FROM support_tickets t WHERE t.id = ticket_id AND t.client_id = get_client_profile_id()));
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;

INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000c1'), ('00000000-0000-4000-8000-0000000000c2');
INSERT INTO profiles VALUES ('00000000-0000-4000-8000-0000000000a1', 'Admin'), ('00000000-0000-4000-8000-0000000000c1', 'client'), ('00000000-0000-4000-8000-0000000000c2', 'client');
INSERT INTO client_portal_users VALUES
  ('00000000-0000-4000-8000-000000000001', 'Cliente Um', '00000000-0000-4000-8000-0000000000c1', NULL),
  ('00000000-0000-4000-8000-000000000002', 'Cliente Dois', '00000000-0000-4000-8000-0000000000c2', NULL);

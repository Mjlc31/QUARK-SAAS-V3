-- Como rodar: ver email_lead_base.sql. Dados inventados.
CREATE FUNCTION public.novo(p_role text, p_source text DEFAULT NULL, p_team text DEFAULT '') RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('teste.role', p_role, false), set_config('teste.team', p_team, false);
  INSERT INTO opportunities (title, source) VALUES ('Fulano', p_source) RETURNING id INTO v;
  RETURN EXISTS (SELECT 1 FROM email_notifications WHERE event = 'lead_novo' AND entity_id = v);
END $$;

DO $$
DECLARE n int; b uuid;
BEGIN
  ASSERT novo('anon'), 'formulário do site';
  ASSERT novo('anon', 'Captura'), 'cadastro público';
  ASSERT novo('service_role', 'Site - Fatura'), 'fatura';
  ASSERT novo('service_role', 'Site - Consumo'), 'consumo';
  ASSERT novo('authenticated', 'Anamnese'), 'cliente logado no cadastro público';
  ASSERT NOT novo('authenticated', 'Site - Fatura', 'sim'), 'equipe';
  ASSERT NOT novo('authenticated', NULL, 'sim'), 'equipe sem origem';
  ASSERT NOT novo('service_role', 'Manual'), 'backend local';
  ASSERT NOT novo('service_role'), 'servidor sem origem';
  ASSERT NOT novo(''), 'SQL direto';
  ASSERT (SELECT count(*) FROM net.chamadas) = 5, 'uma chamada por aviso';

  SELECT count(*), min(batch_id::text)::uuid INTO n, b FROM claim_email_batch();
  ASSERT n = 5, 'agrupa os pendentes';
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 0, 'clique duplo / chamada simultânea';

  -- falha: o mesmo lote volta depois da espera
  UPDATE email_notifications SET claimed_at = now() - interval '6 minutes';
  ASSERT (SELECT count(*) FROM claim_email_batch() c WHERE c.batch_id = b AND c.attempts = 2) = 5, 'mesmo lote';
  UPDATE email_notifications SET claimed_at = now() - interval '10 minutes';
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 0, 'segunda espera é de 20 min';
  UPDATE email_notifications SET attempts = 5, claimed_at = now() - interval '23 hours';
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 0, 'limite de tentativas';

  -- rajada: 20 por e-mail e um e-mail a cada 2 min
  UPDATE email_notifications SET sent_at = now();
  FOR i IN 1..30 LOOP PERFORM novo('anon'); END LOOP;
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 20, 'lote máximo';
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 0, 'intervalo mínimo';

  -- teto diário
  UPDATE email_notifications SET sent_at = now(), claimed_at = now() - interval '1 hour' WHERE batch_id IS NOT NULL;
  INSERT INTO email_notifications (event, entity_id, batch_id, claimed_at, sent_at)
    SELECT 'x', gen_random_uuid(), gen_random_uuid(), now() - interval '1 hour', now() FROM generate_series(1, 80);
  ASSERT (SELECT count(*) FROM claim_email_batch()) = 0, 'teto de 80 e-mails por dia';

  ASSERT NOT has_table_privilege('anon', 'email_notifications', 'SELECT'), 'anon fora';
  ASSERT NOT has_table_privilege('authenticated', 'email_notifications', 'DELETE'), 'sem delete';
  ASSERT NOT has_function_privilege('anon', 'claim_email_batch()', 'EXECUTE'), 'claim fechado';
  ASSERT NOT has_function_privilege('authenticated', 'dispatch_email_notify()', 'EXECUTE'), 'dispatch fechado';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE relname = 'email_notifications'), 'RLS';
END $$;

-- O aviso nunca derruba o cadastro: com a fila quebrada, o lead entra mesmo assim.
ALTER TABLE public.email_notifications RENAME TO fila_quebrada;
SET client_min_messages = error;
DO $$
DECLARE antes int := (SELECT count(*) FROM opportunities);
BEGIN
  PERFORM set_config('teste.role', 'anon', false);
  INSERT INTO opportunities (title) VALUES ('Fulano');
  ASSERT (SELECT count(*) FROM opportunities) = antes + 1, 'lead gravado';
END $$;
ALTER TABLE public.fila_quebrada RENAME TO email_notifications;

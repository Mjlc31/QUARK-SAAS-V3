-- Como rodar: ver negocio_existente_base.sql. Pessoas, telefones e CPFs inventados.
CREATE SCHEMA IF NOT EXISTS teste;
DROP TABLE IF EXISTS teste.resultado;
CREATE TABLE teste.resultado (n serial, cenario text, erro text);

-- Cada cenário começa vazio e não derruba os outros. gatilho = trg_opportunity_convert_client (desligado em produção).
CREATE OR REPLACE FUNCTION teste.cenario(nome text, corpo text, gatilho boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'supabase_migrations') THEN
    RAISE EXCEPTION 'Isto parece um banco Supabase de verdade: este teste esvazia o CRM.';
  END IF;
  TRUNCATE public.opportunities, public.client_portal_users, public.proposals, public.financial_transactions,
           public.prolabore_settlements, public.project_tracking;
  EXECUTE format('ALTER TABLE public.opportunities %s TRIGGER trg_opportunity_convert_client', CASE WHEN gatilho THEN 'ENABLE' ELSE 'DISABLE' END);
  BEGIN
    EXECUTE 'DO ' || quote_literal(corpo);
    INSERT INTO teste.resultado (cenario) VALUES (nome);
  EXCEPTION WHEN assert_failure OR OTHERS THEN
    INSERT INTO teste.resultado (cenario, erro) VALUES (nome, SQLERRM);
  END;
END $f$;

CREATE OR REPLACE FUNCTION teste.negocio(p_status text, p_title text, p_phone text, p_email text, p_cpf text, p_amount numeric DEFAULT 10000)
RETURNS uuid LANGUAGE sql AS $f$
  INSERT INTO public.opportunities (status, title, phone, email, cpf_cnpj, amount, system_power, city, services, source, temperature, notes)
  VALUES (p_status, p_title, p_phone, p_email, p_cpf, p_amount, 5, 'Arapiraca', '{solar}', 'indicacao', 'quente', 'nota antiga') RETURNING id
$f$;
CREATE OR REPLACE FUNCTION teste.cliente(p_name text, p_phone text, p_email text, p_cpf text, p_deleted timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE sql AS $f$
  INSERT INTO public.client_portal_users (name, phone, email, cpf, deleted_at) VALUES (p_name, p_phone, p_email, p_cpf, p_deleted) RETURNING id
$f$;
-- O que "Nova oportunidade" envia quando não reconhece o cliente
CREATE OR REPLACE FUNCTION teste.formulario(extra jsonb) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT public.save_opportunity('{"title":"Fulano T. Silva","phone":"+55 (82) 90000-0001","email":null,"city":null,"address":null,"cpf_cnpj":null,
    "status":"Lead","amount":0,"segment":"save","services":["save"],"source":null,"temperature":"morno","avg_bill":null,"consumption_kwh":null,
    "roof_type":null,"connection_type":null,"system_power":null,"notes":null}'::jsonb || extra)
$f$;

\o /dev/null
-- ===== save_opportunity =====
SELECT teste.cenario('mesmo telefone, outro nome, sobre Ganho', $t$
DECLARE v uuid := teste.negocio('Ganho', 'Fulano Teste da Silva', '82900000001', 'fulano@exemplo.test', '00000000191'); r public.opportunities;
BEGIN
  PERFORM teste.formulario('{"notes":"quer carregador","email":"outro@exemplo.test","cpf_cnpj":"00000000272"}');
  ASSERT (SELECT count(*) FROM public.opportunities) = 1, 'criou outro negócio';
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.status = 'Ganho', 'etapa virou ' || r.status;
  ASSERT r.amount = 10000 AND r.system_power = 5, 'valor/potência: ' || r.amount;
  ASSERT r.title = 'Fulano Teste da Silva', 'título: ' || r.title;
  ASSERT r.services = '{solar,save}', 'serviços: ' || r.services::text;
  ASSERT r.city = 'Arapiraca' AND r.source = 'indicacao', 'campo vazio apagou o que existia';
  ASSERT r.notes = E'nota antiga\nquer carregador', 'notas: ' || r.notes;
  ASSERT r.cpf_cnpj = '00000000191' AND r.email = 'fulano@exemplo.test', 'acesso ao portal trocado';
  ASSERT (SELECT cpf = '00000000191' AND contract_value = 10000 FROM public.client_portal_users WHERE opportunity_id = v), 'cliente alterado';
  ASSERT (SELECT amount FROM public.financial_transactions WHERE opportunity_id = v AND type = 'receita') = 10000, 'receita alterada';
END $t$);

SELECT teste.cenario('mesmo telefone, outro nome, sobre Proposta', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano Teste da Silva', '82900000001', NULL, NULL); r public.opportunities;
BEGIN
  PERFORM teste.formulario('{"amount":300,"cpf_cnpj":"00000000191"}');
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.status = 'Proposta' AND r.amount = 10000 AND r.title = 'Fulano Teste da Silva', r.status || ' ' || r.amount || ' ' || r.title;
  ASSERT r.services = '{solar,save}', r.services::text;
  ASSERT r.cpf_cnpj = '00000000191', 'não completou o CPF que faltava';
  -- sem valor ainda: aproveita o informado
  UPDATE public.opportunities SET amount = 0 WHERE id = v;
  PERFORM teste.formulario('{"amount":300}');
  ASSERT (SELECT amount FROM public.opportunities WHERE id = v) = 300, 'não aproveitou o valor informado';
END $t$);

SELECT teste.cenario('mesmo telefone sobre Ganho sem CPF nem e-mail: não recebe os dados de quem tem o mesmo número', $t$
DECLARE v uuid := teste.negocio('Ganho', 'Fulano Teste da Silva', '82900000001', NULL, NULL); antes jsonb; r public.opportunities;
BEGIN
  SELECT jsonb_build_array(c.name, c.cpf, c.email, c.opportunity_id) INTO antes FROM public.client_portal_users c;
  PERFORM teste.formulario('{"email":"parente@exemplo.test","cpf_cnpj":"00000000272","address":"Rua do Parente, 2"}');
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.cpf_cnpj IS NULL AND r.email IS NULL AND r.address IS NULL, concat_ws(' ', r.cpf_cnpj, r.email, r.address);
  ASSERT (SELECT jsonb_build_array(c.name, c.cpf, c.email, c.opportunity_id) = antes FROM public.client_portal_users c), 'cadastro do cliente mudou';
END $t$);

SELECT teste.cenario('mesmo telefone não troca o endereço que já existia', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano Teste da Silva', '82900000001', NULL, NULL);
BEGIN
  UPDATE public.opportunities SET address = 'Rua A, 1' WHERE id = v;
  PERFORM teste.formulario('{"address":"Rua B, 2"}');
  ASSERT (SELECT address FROM public.opportunities WHERE id = v) = 'Rua A, 1';
END $t$);

SELECT teste.cenario('o que o formulário já traz preenchido não troca o que existia', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano Teste da Silva', '82900000001', NULL, NULL); r public.opportunities;
BEGIN
  UPDATE public.opportunities SET segment = 'solar' WHERE id = v;
  PERFORM teste.formulario('{"city":"Maceió"}');
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.city = 'Arapiraca' AND r.temperature = 'quente' AND r.segment = 'solar', concat_ws(' ', r.city, r.temperature, r.segment);
END $t$);

SELECT teste.cenario('mesmo telefone, outro nome, sobre Perdido', $t$
DECLARE v uuid := teste.negocio('Perdido', 'Fulano Teste da Silva', '82900000001', NULL, NULL); r public.opportunities;
BEGIN
  PERFORM teste.formulario('{}');
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.status = 'Lead' AND r.amount = 10000 AND r.title = 'Fulano Teste da Silva', r.status || ' ' || r.amount || ' ' || r.title;
  ASSERT r.services = '{solar,save}', r.services::text;
END $t$);

SELECT teste.cenario('[igual antes e depois] edição por id troca tudo que veio', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano Teste da Silva', '82900000001', NULL, NULL); r public.opportunities;
BEGIN
  PERFORM teste.formulario(jsonb_build_object('id', v, 'amount', 7000, 'status', 'Qualificado', 'notes', 'nota nova'));
  SELECT * INTO r FROM public.opportunities WHERE id = v;
  ASSERT r.status = 'Qualificado' AND r.amount = 7000 AND r.title = 'Fulano T. Silva' AND r.services = '{save}' AND r.notes = 'nota nova', to_jsonb(r)::text;
  ASSERT r.city = 'Arapiraca' AND r.system_power = 5, 'campo vazio apagou o que existia';
END $t$);

SELECT teste.cenario('[igual antes e depois] telefone novo cria negócio', $t$
BEGIN
  PERFORM teste.negocio('Ganho', 'Fulano Teste da Silva', '82900000009', NULL, NULL);
  PERFORM teste.formulario('{"amount":300}');
  ASSERT (SELECT count(*) FROM public.opportunities WHERE status = 'Lead' AND amount = 300 AND services = '{save}') = 1;
  ASSERT (SELECT count(*) FROM public.opportunities) = 2;
END $t$);

-- ===== ganhar: com o gatilho antigo desligado (produção) e ligado =====
SELECT teste.cenario(c.nome || CASE WHEN g THEN ' (gatilho antigo ligado)' ELSE '' END, c.corpo, g)
FROM unnest(ARRAY[false, true]) g CROSS JOIN (VALUES

(1, '[igual antes e depois] ganhar com zero clientes parecidos', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', 'fulano@exemplo.test', '000.000.001-91');
BEGIN
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  ASSERT (SELECT count(*) FROM public.client_portal_users) = 1;
  ASSERT (SELECT cpf = '00000000191' AND contract_value = 10000 FROM public.client_portal_users WHERE opportunity_id = v);
  ASSERT (SELECT client_id IS NOT NULL FROM public.project_tracking WHERE opportunity_id = v);
END $t$),

(2, 'ganhar com um cliente parecido (mesmo CPF, já com obra) aproveita o cadastro', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, '00000000191'); c uuid := teste.cliente('Fulano', NULL, NULL, '00000000191');
BEGIN
  INSERT INTO public.project_tracking (client_id, phase, phase_label, is_current) VALUES (c, 'venda_confirmada', 'x', true);
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  ASSERT (SELECT opportunity_id FROM public.client_portal_users WHERE id = c) = v AND (SELECT count(*) FROM public.client_portal_users) = 1;
  ASSERT (SELECT count(*) FROM public.project_tracking WHERE opportunity_id = v) = 1;
END $t$),

(3, 'ganhar com três clientes parecidos fica com o do CPF', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', 'fulano@exemplo.test', '00000000191');
  tel uuid := teste.cliente('Fulano', '(82) 90000-0001', NULL, NULL); mail uuid := teste.cliente('Fulano', NULL, 'fulano@exemplo.test', NULL);
  doc uuid := teste.cliente('Outro nome', NULL, NULL, '00000000191');
BEGIN
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  ASSERT (SELECT array_agg(id) FROM public.client_portal_users WHERE opportunity_id IS NOT NULL) = ARRAY[doc], 'vínculo errado';
  ASSERT (SELECT count(*) FROM public.client_portal_users) = 3 AND (SELECT email FROM public.client_portal_users WHERE id = mail) = 'fulano@exemplo.test';
  -- salvar pelo painel depois de ganho continua funcionando
  PERFORM teste.formulario(jsonb_build_object('id', v, 'status', 'Ganho', 'amount', 12000, 'email', 'fulano@exemplo.test', 'cpf_cnpj', '00000000191'));
  ASSERT (SELECT contract_value FROM public.client_portal_users WHERE id = doc) = 12000;
END $t$),

(4, 'ganhar por save_opportunity com id e três clientes parecidos', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', 'fulano@exemplo.test', '00000000191');
  tel uuid := teste.cliente('Fulano', '(82) 90000-0001', NULL, NULL); mail uuid := teste.cliente('Fulano', NULL, 'fulano@exemplo.test', NULL);
  doc uuid := teste.cliente('Fulano', NULL, NULL, '00000000191');
BEGIN
  PERFORM teste.formulario(jsonb_build_object('id', v, 'status', 'Ganho', 'amount', 10000, 'email', 'fulano@exemplo.test', 'cpf_cnpj', '00000000191'));
  ASSERT (SELECT status FROM public.opportunities WHERE id = v) = 'Ganho';
  ASSERT (SELECT array_agg(id) FROM public.client_portal_users WHERE opportunity_id IS NOT NULL) = ARRAY[doc], 'vínculo errado';
END $t$),

(5, 'três clientes com o mesmo telefone: fica com um, os outros não mudam', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, NULL);
BEGIN
  PERFORM teste.cliente('Fulano ' || i, '82 90000-0001', NULL, NULL) FROM generate_series(1, 3) i;
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  ASSERT (SELECT count(*) FROM public.client_portal_users) = 3 AND (SELECT count(*) FROM public.client_portal_users WHERE opportunity_id = v) = 1;
END $t$),

(6, 'telefone igual com CPF diferente, ou só nome igual, é outra pessoa', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, '00000000191');
  parente uuid := teste.cliente('Parente', '82900000001', NULL, '00000000272'); xara uuid := teste.cliente('Fulano', NULL, NULL, NULL);
  sem_cpf uuid := teste.negocio('Proposta', 'Beltrana', '82900000003', NULL, NULL); mae uuid := teste.cliente('Mãe', '(82) 90000-0003', 'mae@exemplo.test', '00000000353');
BEGIN
  UPDATE public.opportunities SET status = 'Ganho' WHERE id IN (v, sem_cpf);
  ASSERT (SELECT name FROM public.client_portal_users WHERE id = mae AND opportunity_id IS NULL) = 'Mãe', 'negócio sem CPF tomou o cadastro com CPF do mesmo telefone';
  ASSERT (SELECT count(*) FROM public.client_portal_users WHERE id IN (parente, xara) AND opportunity_id IS NULL) = 2, 'pegou outra pessoa';
  ASSERT (SELECT cpf FROM public.client_portal_users WHERE opportunity_id = v) = '00000000191';
END $t$),

(11, 'cadastro com login e sem CPF não é tomado só pelo telefone', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Outra Pessoa', '82900000001', NULL, '00000000272'); c uuid := teste.cliente('Fulano', '82900000001', NULL, NULL);
BEGIN
  UPDATE public.client_portal_users SET auth_user_id = gen_random_uuid() WHERE id = c;
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  ASSERT (SELECT name = 'Fulano' AND cpf IS NULL AND opportunity_id IS NULL FROM public.client_portal_users WHERE id = c), 'cadastro com login foi tomado';
  ASSERT (SELECT count(*) FROM public.client_portal_users WHERE opportunity_id = v) = 1;
END $t$),

(7, 'cliente apagado não é usado nem impede a venda', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, '00000000191'); w uuid := teste.negocio('Proposta', 'Beltrano', '82900000002', NULL, NULL);
  a uuid := teste.cliente('Fulano', NULL, NULL, '00000000191', now()); b uuid := teste.cliente('Beltrano', '82900000002', NULL, NULL, now());
BEGIN
  UPDATE public.opportunities SET status = 'Ganho';
  ASSERT (SELECT count(*) FROM public.client_portal_users WHERE id IN (a, b) AND deleted_at IS NOT NULL AND opportunity_id IS NULL) = 2, 'usou cliente apagado';
  ASSERT (SELECT count(*) FROM public.financial_transactions WHERE type = 'receita') = 2;
  -- CPF preso no apagado: venda sem cadastro, com aviso na obra. Só telefone igual: cadastro novo.
  ASSERT (SELECT client_id IS NULL AND notes LIKE '%outro cadastro%' FROM public.project_tracking WHERE opportunity_id = v);
  ASSERT (SELECT count(*) FROM public.client_portal_users WHERE opportunity_id = w AND deleted_at IS NULL) = 1;
END $t$),

(8, 'cliente que compra de novo com o mesmo CPF: as duas vendas ficam inteiras', $t$
DECLARE a uuid := teste.negocio('Ganho', 'Fulano', '82900000001', 'fulano@exemplo.test', '00000000191');
  b uuid := teste.negocio('Proposta', 'Fulano 2', '82900000001', 'fulano@exemplo.test', '000.000.001-91', 4000); antes jsonb;
BEGIN
  SELECT to_jsonb(c) INTO antes FROM public.client_portal_users c;
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = b;
  ASSERT (SELECT status FROM public.opportunities WHERE id = b) = 'Ganho';
  ASSERT (SELECT count(*) FROM public.client_portal_users) = 1 AND (SELECT to_jsonb(c) = antes FROM public.client_portal_users c), 'cadastro da primeira venda mudou';
  ASSERT (SELECT amount FROM public.financial_transactions WHERE opportunity_id = b AND type = 'receita') = 4000;
  ASSERT (SELECT contract_revenue FROM public.prolabore_settlements WHERE opportunity_id = b) = 4000;
  ASSERT (SELECT client_id IS NULL AND is_current AND notes LIKE '%outro cadastro%' FROM public.project_tracking WHERE opportunity_id = b);
  ASSERT (SELECT client_id IS NOT NULL AND is_current FROM public.project_tracking WHERE opportunity_id = a), 'obra da primeira venda mudou';
  -- renegociar a segunda não mexe na primeira
  PERFORM teste.formulario(jsonb_build_object('id', b, 'status', 'Ganho', 'amount', 4500, 'cpf_cnpj', '00000000191', 'email', 'fulano@exemplo.test'));
  ASSERT (SELECT amount FROM public.financial_transactions WHERE opportunity_id = b AND type = 'receita') = 4500;
  ASSERT (SELECT to_jsonb(c) = antes FROM public.client_portal_users c), 'cadastro da primeira venda mudou';
END $t$),

(9, 'compra de novo só com telefone igual não tira o cliente da outra venda', $t$
DECLARE a uuid := teste.negocio('Ganho', 'Fulano', '82900000001', NULL, NULL); b uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, NULL);
  c uuid := (SELECT id FROM public.client_portal_users);
BEGIN
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = b;
  ASSERT (SELECT opportunity_id FROM public.client_portal_users WHERE id = c) = a, 'cliente saiu da primeira venda';
END $t$),

(10, '[igual antes e depois] custos reais não viram estimativa 45/10/5', $t$
DECLARE v uuid := teste.negocio('Proposta', 'Fulano', '82900000001', NULL, '00000000191');
BEGIN
  INSERT INTO public.financial_transactions (description, type, category, amount, date, note, opportunity_id) VALUES ('Kit', 'custo', 'equipamentos', 3210, '2026-01-01', 'nota fiscal', v);
  UPDATE public.opportunities SET status = 'Ganho' WHERE id = v;
  UPDATE public.opportunities SET amount = 11000 WHERE id = v;
  ASSERT (SELECT array_agg(amount) FROM public.financial_transactions WHERE opportunity_id = v AND type <> 'receita') = '{3210}', 'custo real alterado';
END $t$)

) c(ordem, nome, corpo) ORDER BY g, c.ordem;

SELECT teste.cenario('[igual antes e depois] SECURITY DEFINER, search_path e permissões', $t$
BEGIN
  ASSERT (SELECT string_agg(proname || ':' || prosecdef || ':' || array_to_string(proconfig, ',') || ':' || has_function_privilege('anon', oid, 'EXECUTE')
            || ':' || has_function_privilege('authenticated', oid, 'EXECUTE') || ':' || has_function_privilege('service_role', oid, 'EXECUTE'), ' | ' ORDER BY proname)
          FROM pg_proc WHERE pronamespace = 'public'::regnamespace
            AND proname IN ('save_opportunity', 'handle_opportunity_won', 'sync_opportunity_to_client_portal', 'trg_opportunity_convert_to_client'))
    = 'handle_opportunity_won:true:search_path=public, extensions, pg_temp:false:false:true | save_opportunity:true:search_path=public, extensions, pg_temp:false:true:true | '
   || 'sync_opportunity_to_client_portal:true:search_path=public, extensions, pg_temp:false:false:true | trg_opportunity_convert_to_client:false:search_path=public, pg_temp:true:true:true', 'mudou';
END $t$);

\o
\pset pager off
SELECT CASE WHEN erro IS NULL THEN 'ok' ELSE 'FALHOU' END AS r, cenario, erro FROM teste.resultado ORDER BY n;
DO $$
DECLARE f int := (SELECT count(*) FROM teste.resultado WHERE erro IS NOT NULL); t int := (SELECT count(*) FROM teste.resultado);
BEGIN
  IF f > 0 THEN RAISE EXCEPTION '% de % cenários falharam', f, t; END IF;
END $$;
SELECT 'OK negócio existente' AS resultado;

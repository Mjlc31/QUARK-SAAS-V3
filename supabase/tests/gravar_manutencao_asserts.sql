SET ROLE authenticated;

-- Equipe: cria, conclui e exclui serviço; cliente inexistente vira nulo.
SET request.uid = '00000000-0000-4000-8000-0000000000a1';
DO $$ DECLARE s maintenance_services; BEGIN
  INSERT INTO maintenance_services (client_id, client_name, service_type, status) VALUES ('00000000-0000-4000-8000-000000000001', 'Cliente Um', 'limpeza', 'pendente') RETURNING * INTO s;
  ASSERT s.user_id = auth.uid() AND s.client_id IS NOT NULL, 'serviço sem dono ou sem cliente';
  UPDATE maintenance_services SET status = 'concluido' WHERE id = s.id RETURNING * INTO s;
  ASSERT s.status = 'concluido', 'não concluiu';
  UPDATE maintenance_services SET deleted_at = now() WHERE id = s.id RETURNING * INTO s;
  ASSERT s.deleted_at IS NOT NULL, 'não excluiu';
  INSERT INTO maintenance_services (client_id, client_name) VALUES ('00000000-0000-4000-8000-0000000000ff', 'Avulso') RETURNING * INTO s;
  ASSERT s.client_id IS NULL, 'cliente inexistente deveria virar nulo';
  INSERT INTO maintenance_alerts (status) VALUES ('pendente');
  RAISE NOTICE 'OK equipe grava manutenção e alerta';
END $$;

-- Cliente: abre chamado e pede serviço em nome próprio, e só isso.
SET request.uid = '00000000-0000-4000-8000-0000000000c1';
DO $$ DECLARE t support_tickets; s maintenance_services; BEGIN
  INSERT INTO support_tickets (id, client_id, subject, status) VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'Inversor parou', 'aberto') RETURNING * INTO t;
  INSERT INTO ticket_messages (ticket_id, sender_type, message) VALUES (t.id, 'client', 'Oi');
  INSERT INTO maintenance_services (client_id, user_id, service_type, status) VALUES ('00000000-0000-4000-8000-000000000001', auth.uid(), 'limpeza', 'pendente') RETURNING * INTO s;
  ASSERT s.client_id = '00000000-0000-4000-8000-000000000001', 'serviço do cliente perdeu o vínculo';
  RAISE NOTICE 'OK cliente abre chamado e pede serviço';
  INSERT INTO maintenance_services (client_id, user_id, service_type) VALUES ('00000000-0000-4000-8000-000000000002', auth.uid(), 'limpeza') RETURNING * INTO s;
  ASSERT s.client_id IS NULL, 'cliente gravou serviço em nome de outro';
  BEGIN
    INSERT INTO support_tickets (client_id, subject) VALUES ('00000000-0000-4000-8000-000000000002', 'Em nome de outro');
    RAISE EXCEPTION 'cliente abriu chamado em nome de outro';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK cliente não grava em nome de outro'; END;
END $$;

-- Outro cliente não vê nem responde o chamado.
SET request.uid = '00000000-0000-4000-8000-0000000000c2';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM support_tickets), 'outro cliente vê o chamado';
  BEGIN
    INSERT INTO ticket_messages (ticket_id, sender_type, message) VALUES ('00000000-0000-4000-8000-0000000000e1', 'client', 'intruso');
    RAISE EXCEPTION 'outro cliente respondeu';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK chamado isolado por cliente'; END;
END $$;

-- Equipe vê, responde e resolve o chamado do cliente.
SET request.uid = '00000000-0000-4000-8000-0000000000a1';
DO $$ DECLARE t support_tickets; BEGIN
  INSERT INTO ticket_messages (ticket_id, sender_type, message) SELECT id, 'operator', 'A caminho' FROM support_tickets;
  UPDATE support_tickets SET status = 'resolvido' WHERE subject = 'Inversor parou' RETURNING * INTO t;
  ASSERT t.status = 'resolvido', 'equipe não resolveu o chamado';
  RAISE NOTICE 'OK equipe responde e resolve';
END $$;

-- Usuário inexistente é recusado pela chave estrangeira.
RESET ROLE;
DO $$ BEGIN
  INSERT INTO maintenance_services (user_id) VALUES ('00000000-0000-4000-8000-0000000000fe');
  RAISE EXCEPTION 'aceitou usuário que não existe';
EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'OK usuário inexistente recusado'; END $$;

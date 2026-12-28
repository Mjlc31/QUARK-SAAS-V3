-- Rodar depois de _base.sql e da migration. Dados inventados. Falha = exceção do ASSERT.
DO $$
DECLARE r jsonb;
  d1 uuid := '00000000-0000-0000-0000-000000000001'; d2 uuid := '00000000-0000-0000-0000-000000000002';
  d3 uuid := '00000000-0000-0000-0000-000000000003'; d4 uuid := '00000000-0000-0000-0000-000000000004';
  d5 uuid := '00000000-0000-0000-0000-000000000005';
  c1 uuid := '10000000-0000-0000-0000-000000000001'; c2 uuid := '10000000-0000-0000-0000-000000000002';
BEGIN
  INSERT INTO public.documents (id, kind, status, data) VALUES
    (d1, 'contrato', 'enviado', jsonb_build_object('generatedContractId', c1)),
    (d3, 'recibo', 'enviado', '{}');
  INSERT INTO public.document_signers (document_id, role, name, token) VALUES
    (d1, 'contratante', 'Cliente Teste', 't1'), (d3, 'contratante', 'Cliente Teste', 't3');
  INSERT INTO public.generated_contracts VALUES (c1, 'p', 1, 'enviado_assinatura', d1);

  -- versão única: abre e mostra o documento
  ASSERT public.get_public_document('t1') -> 'document' IS NOT NULL, 'v1 abre';
  -- versão nova que falhou (rascunho) não cancela o link
  INSERT INTO public.generated_contracts VALUES (c2, 'p', 2, 'rascunho', NULL);
  ASSERT public.get_public_document('t1') -> 'document' IS NOT NULL, 'rascunho não cancela';

  -- versão nova gerada: link antigo aberto antes não assina e não mostra dados; registro continua
  UPDATE public.generated_contracts SET status = 'gerado' WHERE id = c2;
  r := public.sign_public_document('t1', 'Cliente Teste', '0', 'x');
  ASSERT r->>'ok' = 'false' AND r->>'superseded' = 'true' AND r->>'error' LIKE '%versão nova%', 'recusa assinar v1';
  r := public.get_public_document('t1');
  ASSERT r->>'superseded' = 'true' AND r->'document' IS NULL AND r->'signer' IS NULL, 'não vaza dados';
  ASSERT (SELECT signed_at IS NULL FROM public.document_signers WHERE token = 't1'), 'nada gravado';
  ASSERT (SELECT count(*) = 1 FROM public.documents WHERE id = d1), 'documento preservado';

  -- a versão nova assina normalmente; envio duplicado dela (documento solto) não assina
  INSERT INTO public.documents (id, kind, status, data) VALUES
    (d2, 'contrato', 'enviado', jsonb_build_object('generatedContractId', c2)),
    (d4, 'contrato', 'enviado', jsonb_build_object('generatedContractId', c2));
  INSERT INTO public.document_signers (document_id, role, name, token) VALUES
    (d2, 'contratante', 'Cliente Teste', 't2'), (d4, 'contratante', 'Cliente Teste', 't4');
  UPDATE public.generated_contracts SET status = 'enviado_assinatura', document_id = d2 WHERE id = c2;
  ASSERT public.sign_public_document('t4', 'Cliente Teste', '0', 'x')->>'ok' = 'false', 'duplicado não assina';
  ASSERT public.sign_public_document('t2', 'Cliente Teste', '0', 'x')->>'ok' = 'true', 'v2 assina';
  ASSERT (SELECT status = 'assinado' FROM public.documents WHERE id = d2), 'v2 concluída';

  -- contrato assinado continua válido mesmo que apareça uma versão depois
  INSERT INTO public.generated_contracts VALUES (gen_random_uuid(), 'p', 3, 'gerado', NULL);
  ASSERT public.get_public_document('t2') -> 'document' IS NOT NULL, 'assinado continua';

  -- documento que não é contrato gerado não muda; token errado segue como antes
  ASSERT public.sign_public_document('t3', 'Cliente Teste', '0', 'x')->>'ok' = 'true', 'recibo assina';
  ASSERT public.get_public_document('nao-existe') IS NULL, 'token inexistente';
  ASSERT public.sign_public_document('nao-existe', 'a', '0', 'x')->>'ok' = 'false', 'token inexistente';
  RAISE NOTICE 'OK';
END $$;

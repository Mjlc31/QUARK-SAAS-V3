DO $$
DECLARE r public.opportunities; base jsonb := '{"name":"Teste","phone":"(00) 90000-0001"}';
BEGIN
  -- lead novo grava respostas e serviços; chave desconhecida e vazio ficam fora
  PERFORM public.create_crm_lead(base || '{"services":["solar","x","solar"],"answers":{"conta":"R$ 500","prazo":"Imediato","lixo":"a","sombra":""}}');
  SELECT * INTO r FROM public.opportunities;
  ASSERT r.anamnese = '{"conta":"R$ 500","prazo":"Imediato"}', r.anamnese::text;
  ASSERT r.services = '{solar}', r.services::text;
  -- reenvio em menos de 15 min: não duplica, não perde, soma
  PERFORM public.create_crm_lead(base || '{"services":["save"],"answers":{"telhado":"Laje","gestao_servicos":["a"]}}');
  ASSERT (SELECT count(*) FROM public.opportunities) = 1;
  SELECT * INTO r FROM public.opportunities;
  ASSERT r.anamnese ?& '{conta,prazo,telhado,gestao_servicos}' AND r.services = '{solar,save}', r.anamnese::text;
  -- depois de 15 min: resposta que mudou guarda a anterior; repetir não acumula
  UPDATE public.opportunities SET created_at = now() - interval '1 day';
  PERFORM public.create_crm_lead(base || '{"answers":{"conta":"R$ 900","gestao_servicos":["b"]}}');
  PERFORM public.create_crm_lead(base || '{"answers":{"conta":"R$ 900"}}');
  SELECT * INTO r FROM public.opportunities;
  ASSERT r.anamnese ->> 'conta' = 'R$ 500 | depois: R$ 900', r.anamnese ->> 'conta';
  ASSERT r.anamnese -> 'gestao_servicos' = '["a","b"]' AND r.anamnese ->> 'prazo' = 'Imediato';
  -- sem respostas (ou formato errado) não apaga nada
  PERFORM public.create_crm_lead(base || '{"answers":"x","services":"y"}');
  ASSERT (SELECT anamnese = r.anamnese AND services = r.services FROM public.opportunities);
  -- muitos reenvios longos: a original fica inteira na frente e nada passa do teto
  FOR i IN 1..30 LOOP
    PERFORM public.create_crm_lead(base || jsonb_build_object('answers', jsonb_build_object(
      'observacoes', CASE WHEN i = 1 THEN 'ORIGINAL' ELSE i || repeat('y', 1500) END,
      'gestao_servicos', (SELECT jsonb_agg('s' || i || '-' || g) FROM generate_series(1, 30) g),
      'prazo', jsonb_build_array('lista-em-campo-de-texto'))));
  END LOOP;
  SELECT * INTO r FROM public.opportunities;
  ASSERT starts_with(r.anamnese ->> 'observacoes', 'ORIGINAL | depois: 2y'), 'original perdida';
  ASSERT length(r.anamnese ->> 'observacoes') = 3000;
  ASSERT jsonb_array_length(r.anamnese -> 'gestao_servicos') = 20 AND r.anamnese -> 'gestao_servicos' ->> 0 = 'a';
  ASSERT r.anamnese ->> 'prazo' = 'Imediato';
  -- lead novo sem respostas: objeto vazio (estado vazio na tela)
  PERFORM public.create_crm_lead('{"name":"Outro","phone":"00900000002"}');
  ASSERT (SELECT anamnese = '{}' AND services = '{}' FROM public.opportunities WHERE title = 'Outro');
END $$;
SELECT 'OK anamnese' AS resultado;

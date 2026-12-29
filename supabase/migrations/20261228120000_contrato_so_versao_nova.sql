-- Issue #45: só a versão mais nova do contrato pode ser assinada.
-- O link de uma versão substituída deixa de mostrar o documento e de aceitar assinatura.
-- Nada é apagado; contrato com todas as assinaturas continua válido. Documentos que não são
-- contrato gerado (recibos, manuais) não mudam.

CREATE OR REPLACE FUNCTION public.contrato_substituido(p_document_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.documents d
      JOIN public.generated_contracts v
        ON v.document_id = d.id OR v.id::text = d.data->>'generatedContractId'
     WHERE d.id = p_document_id
       AND d.status IS DISTINCT FROM 'assinado'
       AND (
         -- há versão mais nova já gerada
         EXISTS (SELECT 1 FROM public.generated_contracts n
                  WHERE n.proposal_id = v.proposal_id AND n.version > v.version AND n.status <> 'rascunho')
         -- ou a versão ficou ligada a outro documento (envio duplicado)
         OR (v.document_id IS NOT NULL AND v.document_id <> d.id)
       )
  )
$$;
REVOKE ALL ON FUNCTION public.contrato_substituido(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_document(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_res jsonb;
  v_doc_id uuid;
BEGIN
  SELECT document_id INTO v_doc_id 
  FROM public.document_signers 
  WHERE token = p_token 
  LIMIT 1;

  IF v_doc_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Versão substituída: a tela só recebe o aviso e o contato, sem o documento nem dados pessoais.
  IF public.contrato_substituido(v_doc_id) THEN
    RETURN jsonb_build_object(
      'cancelled', true,
      'superseded', true,
      'company', (SELECT jsonb_build_object('company_name', data->>'company_name', 'whatsapp', data->>'whatsapp', 'phone', data->>'whatsapp')
                    FROM public.settings WHERE id = 1),
      'seller', (SELECT jsonb_build_object('phone', pr.phone)
                   FROM public.documents d JOIN public.profiles pr ON pr.id = d.user_id WHERE d.id = v_doc_id)
    );
  END IF;

  SELECT jsonb_build_object(
    'document', jsonb_build_object(
      'id', d.id,
      'kind', d.kind,
      'title', d.title,
      'data', d.data,
      'status', d.status,
      'created_at', d.created_at,
      'completed_at', d.completed_at,
      'hash', COALESCE(d.hash, md5(d.id::text))
    ),
    'signer', jsonb_build_object(
      'role', s.role,
      'name', s.name,
      'cpf', s.cpf,
      'signed_at', s.signed_at,
      'signed_name', s.signed_name
    ),
    'signers', (
      SELECT jsonb_agg(jsonb_build_object(
        'role', ds.role,
        'name', ds.name,
        'signed_at', ds.signed_at,
        'signed_name', ds.signed_name
      )) 
      FROM public.document_signers ds 
      WHERE ds.document_id = d.id
    ),
    'company', (
      SELECT jsonb_build_object(
        'company_name', data->>'company_name',
        'logo_url', data->>'logo_url',
        'whatsapp', data->>'whatsapp',
        'phone', data->>'whatsapp',
        'email', data->>'email'
      ) 
      FROM public.settings 
      WHERE id = 1
    ),
    'seller', (
      SELECT jsonb_build_object(
        'name', pr.name,
        'email', pr.email,
        'phone', pr.phone
      ) 
      FROM public.profiles pr 
      WHERE pr.id = d.user_id
    )
  ) INTO v_res
  FROM public.documents d
  JOIN public.document_signers s ON s.document_id = d.id AND s.token = p_token;

  RETURN v_res;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sign_public_document(p_token text, p_name text, p_cpf text, p_signature text, p_ip text DEFAULT ''::text, p_ua text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_doc_id uuid;
  v_all_signed boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.document_signers
              WHERE token = p_token AND signed_at IS NULL AND public.contrato_substituido(document_id)) THEN
    RETURN jsonb_build_object('ok', false, 'superseded', true,
      'error', 'Há uma versão nova deste contrato. Peça o link atualizado à Quark.');
  END IF;

  UPDATE public.document_signers
  SET signed_at = NOW(),
      signed_name = p_name,
      signed_cpf = p_cpf,
      signature = p_signature,
      ip = p_ip,
      user_agent = p_ua
  WHERE token = p_token AND signed_at IS NULL
  RETURNING document_id INTO v_doc_id;

  IF v_doc_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Documento já assinado ou token inválido');
  END IF;

  -- Verifica se todos os signatários do documento já assinaram
  SELECT NOT EXISTS (
    SELECT 1 FROM public.document_signers
    WHERE document_id = v_doc_id AND signed_at IS NULL
  ) INTO v_all_signed;

  IF v_all_signed THEN
    UPDATE public.documents
    SET status = 'assinado',
        completed_at = NOW(),
        updated_at = NOW()
    WHERE id = v_doc_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'signed_at', NOW());
END;
$function$;

-- Rollback: restaurar as duas funções (corpo em produção em 28/12/2026, sem o trecho de
-- contrato_substituido; é só apagar os dois blocos IF acima e rodar de novo) e depois:
-- DROP FUNCTION IF EXISTS public.contrato_substituido(uuid);

-- #36: as respostas da anamnese eram descartadas.
-- Cria opportunities.anamnese e faz create_crm_lead gravar answers e services.
-- create_public_lead (visitante) chama create_crm_lead por dentro, então os dois caminhos ficam cobertos.
-- Não muda permissões: CREATE OR REPLACE mantém os GRANTs atuais (anon não executa create_crm_lead).

ALTER TABLE public.opportunities ADD COLUMN IF NOT EXISTS anamnese jsonb;

CREATE OR REPLACE FUNCTION public.create_crm_lead(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  new_lead public.opportunities;
  v_phone text := left(trim(p ->> 'phone'), 30);
  v_clean_phone text := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
  v_email text := lower(left(nullif(trim(p ->> 'email'), ''), 160));
  v_user uuid := auth.uid();
  v_conn text := lower(nullif(trim(p ->> 'connection_type'), ''));
  v_answers jsonb;
  v_services text[];
  v_anamnese jsonb;
BEGIN
  IF coalesce(trim(p ->> 'name'), '') = '' OR coalesce(v_phone, '') = '' THEN
    RAISE EXCEPTION 'nome e telefone são obrigatórios';
  END IF;

  v_conn := CASE v_conn
    WHEN 'mono' THEN 'monofasico'
    WHEN 'bi' THEN 'bifasico'
    WHEN 'tri' THEN 'trifasico'
    WHEN 'monofasico' THEN 'monofasico'
    WHEN 'bifasico' THEN 'bifasico'
    WHEN 'trifasico' THEN 'trifasico'
    WHEN 'alta_tensao' THEN 'alta_tensao'
    ELSE NULL
  END;

  -- Respostas: só chaves conhecidas, sem vazios, com tamanho limitado (a entrada é pública).
  -- Lista só em gestao_servicos (até 20 itens); as demais chaves são texto (até 1000 caracteres).
  SELECT coalesce(jsonb_object_agg(e.key,
           CASE jsonb_typeof(e.value)
             WHEN 'array' THEN (SELECT coalesce(jsonb_agg(s.x), '[]'::jsonb) FROM (
                 SELECT left(x, 200) AS x FROM jsonb_array_elements_text(e.value) x WHERE trim(x) <> '' LIMIT 20) s)
             ELSE to_jsonb(left(trim(e.value #>> '{}'), 1000))
           END), '{}'::jsonb)
    INTO v_answers
    FROM jsonb_each(CASE WHEN jsonb_typeof(p -> 'answers') = 'object' THEN p -> 'answers' ELSE '{}'::jsonb END) e
   WHERE e.key IN ('objetivo','imovel','propriedade','conta','consumo','concessionaria','ligacao','titular','telhado','sombra',
                   'veiculo','local_carregador','vagas','negocio','potencia_usina','ultima_limpeza','problema','gestao_servicos',
                   'uc_count','prazo','pagamento','melhor_horario','indicacao','observacoes','simulacao')
     AND ((e.key <> 'gestao_servicos' AND jsonb_typeof(e.value) IN ('string', 'number', 'boolean') AND trim(e.value #>> '{}') <> '')
       OR (e.key = 'gestao_servicos' AND jsonb_typeof(e.value) = 'array' AND e.value <> '[]'::jsonb));

  SELECT array_agg(s.x ORDER BY s.ord) INTO v_services FROM (
    SELECT x, min(ord) AS ord
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p -> 'services') = 'array' THEN p -> 'services' ELSE '[]'::jsonb END)
           WITH ORDINALITY AS t(x, ord)
     WHERE x IN ('solar', 'save', 'eletroposto', 'manutencao', 'projeto', 'gestao')
     GROUP BY x) s;

  -- Clique duplo: envios do mesmo contato entram um de cada vez.
  PERFORM pg_advisory_xact_lock(hashtextextended('create_crm_lead:' || coalesce(nullif(v_clean_phone, ''), v_email, ''), 0));

  SELECT * INTO new_lead FROM public.opportunities
  WHERE deleted_at IS NULL
    AND (
      (length(v_clean_phone) >= 8 AND regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_clean_phone)
      OR (v_email IS NOT NULL AND lower(email) = v_email)
    )
    AND (v_user IS NULL OR user_id = v_user)
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF FOUND THEN
    -- Mescla sem apagar: o que já está gravado fica na frente e o novo entra depois.
    -- Teto por campo (3000 caracteres, ou 20 itens): quando enche, quem é cortado é o texto novo.
    SELECT coalesce(new_lead.anamnese, '{}'::jsonb) || coalesce(jsonb_object_agg(n.key,
             CASE
               WHEN o.v IS NULL THEN n.value
               WHEN n.key = 'gestao_servicos' THEN (SELECT jsonb_agg(u.x ORDER BY u.ord) FROM (
                   SELECT x, min(ord) AS ord FROM jsonb_array_elements(o.v || n.value) WITH ORDINALITY AS t(x, ord)
                    GROUP BY x ORDER BY min(ord) LIMIT 20) u)
               WHEN (n.value #>> '{}') = ANY (string_to_array(o.v #>> '{}', ' | depois: ')) THEN o.v
               ELSE to_jsonb(left((o.v #>> '{}') || ' | depois: ' || (n.value #>> '{}'), 3000))
             END), '{}'::jsonb)
      INTO v_anamnese
      FROM jsonb_each(v_answers) n
     CROSS JOIN LATERAL (SELECT new_lead.anamnese -> n.key AS v) o;

    IF v_services IS NOT NULL THEN
      v_services := coalesce(new_lead.services, '{}') ||
        ARRAY(SELECT s FROM unnest(v_services) s WHERE s <> ALL (coalesce(new_lead.services, '{}')));
    END IF;

    IF new_lead.created_at > now() - interval '15 minutes' THEN
      -- Reenvio logo em seguida (simulador e depois anamnese): guarda as respostas, sem duplicar nem anotar de novo.
      IF v_anamnese IS DISTINCT FROM coalesce(new_lead.anamnese, '{}'::jsonb)
         OR coalesce(v_services, new_lead.services) IS DISTINCT FROM new_lead.services THEN
        UPDATE public.opportunities SET
          anamnese = v_anamnese,
          services = coalesce(v_services, services),
          updated_at = NOW()
        WHERE id = new_lead.id
        RETURNING * INTO new_lead;
      END IF;
      RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', true);
    END IF;

    UPDATE public.opportunities SET
      temperature = 'quente',
      anamnese = v_anamnese,
      services = coalesce(v_services, services),
      notes = left(concat_ws(E'\n\n', nullif(notes, ''), '--- Nova Interação ---', nullif(trim(p ->> 'notes'), '')), 6000),
      updated_at = NOW()
    WHERE id = new_lead.id
    RETURNING * INTO new_lead;

    RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', true, 'updated', true);
  END IF;

  INSERT INTO public.opportunities (title, phone, email, city, address, avg_bill, consumption_kwh, source, notes, segment, roof_type, connection_type, temperature, user_id, status, anamnese, services)
  VALUES (
    left(trim(p ->> 'name'), 120),
    v_phone,
    v_email,
    left(nullif(trim(p ->> 'city'), ''), 80),
    left(nullif(trim(p ->> 'address'), ''), 160),
    nullif(p ->> 'avg_bill', '')::numeric,
    nullif(p ->> 'consumption_kwh', '')::numeric,
    coalesce(nullif(trim(p ->> 'source'), ''), 'Captura'),
    left(nullif(trim(p ->> 'notes'), ''), 6000),
    left(nullif(trim(p ->> 'segment'), ''), 60),
    left(nullif(trim(p ->> 'roof_type'), ''), 60),
    v_conn,
    case when p ->> 'temperature' in ('frio', 'morno', 'quente') then p ->> 'temperature' else 'morno' end,
    COALESCE(v_user, '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid),
    'Lead',
    v_answers,
    coalesce(v_services, '{}')
  ) RETURNING * INTO new_lead;

  RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', false, 'created', true);
END;
$function$;

-- ROLLBACK (volta a função como estava em 23/12/2026). A coluna pode ficar: não atrapalha e guarda respostas.
-- CREATE OR REPLACE FUNCTION public.create_crm_lead(p jsonb)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'pg_temp'
-- AS $function$
-- DECLARE
--   new_lead public.opportunities;
--   v_phone text := left(trim(p ->> 'phone'), 30);
--   v_clean_phone text := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
--   v_email text := lower(left(nullif(trim(p ->> 'email'), ''), 160));
--   v_user uuid := auth.uid();
--   v_conn text := lower(nullif(trim(p ->> 'connection_type'), ''));
-- BEGIN
--   IF coalesce(trim(p ->> 'name'), '') = '' OR coalesce(v_phone, '') = '' THEN
--     RAISE EXCEPTION 'nome e telefone são obrigatórios';
--   END IF;
--
--   v_conn := CASE v_conn
--     WHEN 'mono' THEN 'monofasico'
--     WHEN 'bi' THEN 'bifasico'
--     WHEN 'tri' THEN 'trifasico'
--     WHEN 'monofasico' THEN 'monofasico'
--     WHEN 'bifasico' THEN 'bifasico'
--     WHEN 'trifasico' THEN 'trifasico'
--     WHEN 'alta_tensao' THEN 'alta_tensao'
--     ELSE NULL
--   END;
--
--   SELECT * INTO new_lead FROM public.opportunities
--   WHERE deleted_at IS NULL
--     AND (
--       (length(v_clean_phone) >= 8 AND regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_clean_phone)
--       OR (v_email IS NOT NULL AND lower(email) = v_email)
--     )
--     AND (v_user IS NULL OR user_id = v_user)
--   ORDER BY created_at DESC LIMIT 1;
--
--   IF FOUND THEN
--     IF new_lead.created_at > now() - interval '15 minutes' THEN
--       RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', true);
--     END IF;
--
--     UPDATE public.opportunities SET
--       temperature = 'quente',
--       notes = left(concat_ws(E'\n\n', nullif(notes, ''), '--- Nova Interação ---', nullif(trim(p ->> 'notes'), '')), 6000),
--       updated_at = NOW()
--     WHERE id = new_lead.id
--     RETURNING * INTO new_lead;
--
--     RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', true, 'updated', true);
--   END IF;
--
--   INSERT INTO public.opportunities (title, phone, email, city, address, avg_bill, consumption_kwh, source, notes, segment, roof_type, connection_type, temperature, user_id, status)
--   VALUES (
--     left(trim(p ->> 'name'), 120),
--     v_phone,
--     v_email,
--     left(nullif(trim(p ->> 'city'), ''), 80),
--     left(nullif(trim(p ->> 'address'), ''), 160),
--     nullif(p ->> 'avg_bill', '')::numeric,
--     nullif(p ->> 'consumption_kwh', '')::numeric,
--     coalesce(nullif(trim(p ->> 'source'), ''), 'Captura'),
--     left(nullif(trim(p ->> 'notes'), ''), 6000),
--     left(nullif(trim(p ->> 'segment'), ''), 60),
--     left(nullif(trim(p ->> 'roof_type'), ''), 60),
--     v_conn,
--     case when p ->> 'temperature' in ('frio', 'morno', 'quente') then p ->> 'temperature' else 'morno' end,
--     COALESCE(v_user, '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid),
--     'Lead'
--   ) RETURNING * INTO new_lead;
--
--   RETURN to_jsonb(new_lead) || jsonb_build_object('duplicate', false, 'created', true);
-- END;
-- $function$;

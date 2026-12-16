-- Migration: 20261130_rpc_guards_and_tracking_integrity.sql
-- Objetivo:
--   1. Blindar save_proposal, save_opportunity e duplicate_proposal com is_team_member() + REVOKE/GRANT.
--   2. Impedir que rascunhos em save_proposal sobrescrevam valor/potência de oportunidade quando já houver proposta aceita.
--   3. Deduplicar fases/current em project_tracking (soft-delete) e criar índices parciais únicos.
--   4. Soft-deletar assentamentos em prolabore_settlements cujas oportunidades foram deletadas ou não estão em 'Ganho'.

-- 1. Hardening de save_proposal(jsonb)
CREATE OR REPLACE FUNCTION public.save_proposal(p_proposal jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_id text;
  v_lead_id text;
  v_opp_id uuid;
  v_user_id uuid;
  v_inputs jsonb;
  v_data jsonb;
  v_title text;
  v_client_name text;
  v_city text;
  v_phone text;
  v_power_kwp numeric;
  v_monthly_generation numeric;
  v_direct_cost numeric;
  v_commission_value numeric;
  v_tax_value numeric;
  v_profit_value numeric;
  v_final_price numeric;
  v_status text;
  v_valid_until timestamptz;
  v_sent_at timestamptz;
  v_public_token text;
  v_existing proposals%ROWTYPE;
  v_result proposals%ROWTYPE;
  v_opp_record opportunities%ROWTYPE;
  v_has_other_accepted boolean := false;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 1. Extract primary ID and check if proposal already exists
  v_id := NULLIF(trim(p_proposal->>'id'), '');
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM proposals WHERE id = v_id;
  END IF;

  -- 2. Resolve user_id prioritizing active auth.uid() or valid UUID in auth.users
  IF auth.uid() IS NOT NULL THEN
    v_user_id := auth.uid();
  ELSIF p_proposal ? 'user_id' AND NULLIF(trim(p_proposal->>'user_id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_user_id := (p_proposal->>'user_id')::uuid;
  ELSIF v_existing.user_id IS NOT NULL THEN
    v_user_id := v_existing.user_id;
  END IF;

  IF v_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
    v_user_id := '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid;
  END IF;

  -- 3. Resolve lead and opportunity ID
  v_lead_id := COALESCE(NULLIF(trim(p_proposal->>'lead_id'), ''), v_existing.lead_id);

  IF p_proposal ? 'opportunity_id' AND NULLIF(trim(p_proposal->>'opportunity_id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_opp_id := (p_proposal->>'opportunity_id')::uuid;
  ELSIF v_lead_id IS NOT NULL AND v_lead_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_opp_id := v_lead_id::uuid;
  ELSIF v_existing.opportunity_id IS NOT NULL THEN
    v_opp_id := v_existing.opportunity_id;
  END IF;

  IF v_opp_id IS NOT NULL THEN
    SELECT * INTO v_opp_record FROM opportunities WHERE id = v_opp_id AND deleted_at IS NULL;
    IF v_opp_record.id IS NULL THEN
      v_opp_id := NULL;
    END IF;
  END IF;

  -- 4. Extract data and inputs
  IF p_proposal ? 'inputs' AND p_proposal->'inputs' IS NOT NULL AND jsonb_typeof(p_proposal->'inputs') <> 'null' THEN
    v_inputs := p_proposal->'inputs';
  ELSE
    v_inputs := v_existing.inputs;
  END IF;

  IF p_proposal ? 'data' AND p_proposal->'data' IS NOT NULL AND jsonb_typeof(p_proposal->'data') = 'object' THEN
    v_data := COALESCE(v_existing.data, '{}'::jsonb) || (p_proposal->'data');
  ELSE
    v_data := COALESCE(v_existing.data, '{}'::jsonb);
  END IF;

  IF v_inputs IS NOT NULL AND NOT (v_data ? 'inputs') THEN
    v_data := v_data || jsonb_build_object('inputs', v_inputs);
  END IF;

  -- 5. Extract scalar fields preserving existing on UPDATE
  IF v_existing.id IS NOT NULL THEN
    v_client_name := COALESCE(
      NULLIF(NULLIF(trim(p_proposal->>'client_name'), ''), 'Cliente'),
      NULLIF(NULLIF(trim(v_existing.client_name), ''), 'Cliente'),
      NULLIF(trim(v_opp_record.title), ''),
      NULLIF(NULLIF(trim(v_data->>'clientName'), ''), 'Cliente'),
      NULLIF(NULLIF(trim(v_data->'lead'->>'name'), ''), 'Cliente'),
      v_existing.client_name,
      'Cliente'
    );
    v_city := COALESCE(NULLIF(trim(p_proposal->>'city'), ''), v_existing.city, v_opp_record.city, v_data->>'city', v_data->'lead'->>'city');
    v_phone := COALESCE(NULLIF(trim(p_proposal->>'phone'), ''), v_existing.phone, v_opp_record.phone, v_data->>'phone', v_data->'lead'->>'phone');
    v_title := COALESCE(NULLIF(trim(p_proposal->>'title'), ''), v_existing.title);

    v_power_kwp := COALESCE(NULLIF(trim(p_proposal->>'power_kwp'), '')::numeric, NULLIF(trim(v_data->>'power_kwp'), '')::numeric, v_existing.power_kwp, 0);
    v_monthly_generation := COALESCE(NULLIF(trim(p_proposal->>'monthly_generation'), '')::numeric, NULLIF(trim(v_data->>'monthly_generation'), '')::numeric, v_existing.monthly_generation, 0);
    v_direct_cost := COALESCE(NULLIF(trim(p_proposal->>'direct_cost'), '')::numeric, v_existing.direct_cost, 0);
    v_commission_value := COALESCE(NULLIF(trim(p_proposal->>'commission_value'), '')::numeric, v_existing.commission_value, 0);
    v_tax_value := COALESCE(NULLIF(trim(p_proposal->>'tax_value'), '')::numeric, v_existing.tax_value, 0);
    v_profit_value := COALESCE(NULLIF(trim(p_proposal->>'profit_value'), '')::numeric, v_existing.profit_value, 0);
    v_final_price := COALESCE(NULLIF(trim(p_proposal->>'final_price'), '')::numeric, v_existing.final_price, 0);
    v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), v_existing.status, 'enviada');

    IF p_proposal ? 'valid_until' AND NULLIF(trim(p_proposal->>'valid_until'), '') IS NOT NULL THEN
      BEGIN
        v_valid_until := (p_proposal->>'valid_until')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_valid_until := v_existing.valid_until;
      END;
    ELSE
      v_valid_until := v_existing.valid_until;
    END IF;

    IF p_proposal ? 'sent_at' AND NULLIF(trim(p_proposal->>'sent_at'), '') IS NOT NULL THEN
      BEGIN
        v_sent_at := (p_proposal->>'sent_at')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_sent_at := v_existing.sent_at;
      END;
    ELSE
      v_sent_at := v_existing.sent_at;
    END IF;
  ELSE
    v_client_name := COALESCE(
      NULLIF(NULLIF(trim(p_proposal->>'client_name'), ''), 'Cliente'),
      NULLIF(trim(v_opp_record.title), ''),
      NULLIF(NULLIF(trim(v_data->>'clientName'), ''), 'Cliente'),
      NULLIF(NULLIF(trim(v_data->'lead'->>'name'), ''), 'Cliente'),
      'Cliente'
    );
    v_city := COALESCE(NULLIF(trim(p_proposal->>'city'), ''), v_opp_record.city, v_data->>'city', v_data->'lead'->>'city');
    v_phone := COALESCE(NULLIF(trim(p_proposal->>'phone'), ''), v_opp_record.phone, v_data->>'phone', v_data->'lead'->>'phone');
    v_title := NULLIF(trim(p_proposal->>'title'), '');

    v_power_kwp := COALESCE(NULLIF(trim(p_proposal->>'power_kwp'), '')::numeric, NULLIF(trim(v_data->>'power_kwp'), '')::numeric, 0);
    v_monthly_generation := COALESCE(NULLIF(trim(p_proposal->>'monthly_generation'), '')::numeric, NULLIF(trim(v_data->>'monthly_generation'), '')::numeric, 0);
    v_direct_cost := COALESCE(NULLIF(trim(p_proposal->>'direct_cost'), '')::numeric, 0);
    v_commission_value := COALESCE(NULLIF(trim(p_proposal->>'commission_value'), '')::numeric, 0);
    v_tax_value := COALESCE(NULLIF(trim(p_proposal->>'tax_value'), '')::numeric, 0);
    v_profit_value := COALESCE(NULLIF(trim(p_proposal->>'profit_value'), '')::numeric, 0);
    v_final_price := COALESCE(NULLIF(trim(p_proposal->>'final_price'), '')::numeric, 0);
    v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), 'enviada');

    IF p_proposal ? 'valid_until' AND NULLIF(trim(p_proposal->>'valid_until'), '') IS NOT NULL THEN
      BEGIN
        v_valid_until := (p_proposal->>'valid_until')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_valid_until := NOW() + interval '10 days';
      END;
    ELSE
      v_valid_until := NOW() + interval '10 days';
    END IF;

    IF p_proposal ? 'sent_at' AND NULLIF(trim(p_proposal->>'sent_at'), '') IS NOT NULL THEN
      BEGIN
        v_sent_at := (p_proposal->>'sent_at')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        v_sent_at := CASE WHEN v_status = 'enviada' THEN NOW() ELSE NULL END;
      END;
    ELSE
      v_sent_at := CASE WHEN v_status = 'enviada' THEN NOW() ELSE NULL END;
    END IF;
  END IF;

  -- 6. Auto-create or link CRM opportunity if missing
  IF v_opp_id IS NULL AND v_client_name IS NOT NULL AND v_client_name <> 'Cliente' AND length(trim(v_client_name)) > 0 THEN
    SELECT id INTO v_opp_id
    FROM opportunities
    WHERE LOWER(title) = LOWER(v_client_name)
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_opp_id IS NULL THEN
      INSERT INTO opportunities (
        title, phone, city, status, amount, system_power, user_id, source, created_at, updated_at
      ) VALUES (
        v_client_name, v_phone, COALESCE(v_city, 'Maceió'), 'Proposta', v_final_price, v_power_kwp, v_user_id, 'Orçamento Solar', NOW(), NOW()
      )
      RETURNING id INTO v_opp_id;
    END IF;

    IF v_lead_id IS NULL OR v_lead_id LIKE 'lead_quick_%' OR NOT EXISTS (SELECT 1 FROM opportunities WHERE id::text = v_lead_id) THEN
      v_lead_id := v_opp_id::text;
    END IF;
  END IF;

  -- 7. Execute UPDATE or INSERT
  IF v_existing.id IS NOT NULL THEN
    UPDATE proposals SET
      lead_id = COALESCE(v_lead_id, v_existing.lead_id),
      opportunity_id = COALESCE(v_opp_id, v_existing.opportunity_id),
      title = COALESCE(v_title, v_existing.title),
      client_name = v_client_name,
      city = COALESCE(v_city, v_existing.city),
      phone = COALESCE(v_phone, v_existing.phone),
      inputs = COALESCE(v_inputs, v_existing.inputs),
      data = v_data,
      power_kwp = v_power_kwp,
      system_size_kw = v_power_kwp,
      monthly_generation = v_monthly_generation,
      direct_cost = v_direct_cost,
      commission_value = v_commission_value,
      tax_value = v_tax_value,
      profit_value = v_profit_value,
      final_price = v_final_price,
      status = v_status,
      valid_until = v_valid_until,
      sent_at = COALESCE(v_sent_at, v_existing.sent_at),
      updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    IF v_id IS NULL THEN
      v_id := gen_random_uuid()::text;
    END IF;
    v_public_token := COALESCE(NULLIF(trim(p_proposal->>'public_token'), ''), encode(extensions.gen_random_bytes(16), 'hex'));

    INSERT INTO proposals (
      id, lead_id, opportunity_id, user_id, created_by, title, client_name, city, phone,
      inputs, data, power_kwp, system_size_kw, monthly_generation, direct_cost,
      commission_value, tax_value, profit_value, final_price, status,
      valid_until, sent_at, public_token, created_at, updated_at
    ) VALUES (
      v_id, v_lead_id, v_opp_id, v_user_id, v_user_id, v_title, v_client_name, v_city, v_phone,
      v_inputs, v_data, v_power_kwp, v_power_kwp, v_monthly_generation, v_direct_cost,
      v_commission_value, v_tax_value, v_profit_value, v_final_price, v_status,
      v_valid_until, v_sent_at, v_public_token, NOW(), NOW()
    )
    RETURNING * INTO v_result;
  END IF;

  -- 8. Synchronize with Opportunity in CRM if linked (prioritize aceita proposals over drafts)
  IF v_result.opportunity_id IS NOT NULL AND v_final_price > 0 THEN
    BEGIN
      SELECT EXISTS (
        SELECT 1 FROM public.proposals p
        WHERE p.opportunity_id = v_result.opportunity_id
          AND p.deleted_at IS NULL
          AND p.status = 'aceita'
          AND p.id <> v_result.id
      ) INTO v_has_other_accepted;

      IF v_result.status = 'aceita' OR NOT v_has_other_accepted THEN
        UPDATE opportunities SET
          amount = v_final_price,
          system_power = v_power_kwp,
          status = CASE WHEN status = 'Lead' THEN 'Proposta' ELSE status END,
          updated_at = NOW()
        WHERE id = v_result.opportunity_id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN to_jsonb(v_result);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_proposal(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_proposal(jsonb) TO authenticated, service_role;

-- 2. Hardening de save_opportunity(jsonb)
CREATE OR REPLACE FUNCTION public.save_opportunity(p_opp jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_id uuid;
  v_user_id uuid;
  v_title text;
  v_phone text;
  v_clean_phone text;
  v_email text;
  v_city text;
  v_address text;
  v_cpf_cnpj text;
  v_status text;
  v_amount numeric;
  v_segment text;
  v_services text[];
  v_source text;
  v_temperature text;
  v_avg_bill numeric;
  v_consumption_kwh numeric;
  v_roof_type text;
  v_connection_type text;
  v_system_power numeric;
  v_notes text;
  v_existing opportunities%ROWTYPE;
  v_result opportunities%ROWTYPE;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_opp ? 'id' AND NULLIF(trim(p_opp->>'id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_id := (p_opp->>'id')::uuid;
    SELECT * INTO v_existing FROM opportunities WHERE id = v_id AND deleted_at IS NULL;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_user_id := auth.uid();
  ELSIF p_opp ? 'user_id' AND NULLIF(trim(p_opp->>'user_id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_user_id := (p_opp->>'user_id')::uuid;
  ELSIF v_existing.user_id IS NOT NULL THEN
    v_user_id := v_existing.user_id;
  END IF;

  IF v_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
    v_user_id := '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid;
  END IF;

  v_title := COALESCE(NULLIF(trim(p_opp->>'title'), ''), v_existing.title, 'Sem nome');
  v_phone := NULLIF(trim(p_opp->>'phone'), '');
  v_email := NULLIF(trim(p_opp->>'email'), '');
  v_city := COALESCE(NULLIF(trim(p_opp->>'city'), ''), v_existing.city, 'Maceió');
  v_address := NULLIF(trim(p_opp->>'address'), '');
  v_cpf_cnpj := NULLIF(trim(p_opp->>'cpf_cnpj'), '');
  v_status := COALESCE(NULLIF(trim(p_opp->>'status'), ''), v_existing.status, 'Lead');
  v_segment := COALESCE(NULLIF(trim(p_opp->>'segment'), ''), v_existing.segment, 'residencial');
  v_source := COALESCE(NULLIF(trim(p_opp->>'source'), ''), v_existing.source);
  v_temperature := COALESCE(NULLIF(trim(p_opp->>'temperature'), ''), v_existing.temperature, 'warm');
  v_roof_type := COALESCE(NULLIF(trim(p_opp->>'roof_type'), ''), v_existing.roof_type);
  v_connection_type := COALESCE(NULLIF(trim(p_opp->>'connection_type'), ''), v_existing.connection_type);
  v_notes := COALESCE(NULLIF(trim(p_opp->>'notes'), ''), v_existing.notes);

  v_amount := COALESCE(NULLIF(trim(p_opp->>'amount'), '')::numeric, v_existing.amount, 0);
  v_avg_bill := COALESCE(NULLIF(trim(p_opp->>'avg_bill'), '')::numeric, v_existing.avg_bill);
  v_consumption_kwh := COALESCE(NULLIF(trim(p_opp->>'consumption_kwh'), '')::numeric, v_existing.consumption_kwh);
  v_system_power := COALESCE(NULLIF(trim(p_opp->>'system_power'), '')::numeric, v_existing.system_power);

  IF p_opp ? 'services' AND jsonb_typeof(p_opp->'services') = 'array' THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(p_opp->'services')) INTO v_services;
  ELSE
    v_services := COALESCE(v_existing.services, ARRAY['solar']::text[]);
  END IF;

  IF v_existing.id IS NULL AND v_phone IS NOT NULL THEN
    v_clean_phone := clean_phone_br(v_phone);
    IF v_clean_phone IS NOT NULL AND length(v_clean_phone) >= 8 THEN
      SELECT * INTO v_existing
      FROM opportunities
      WHERE deleted_at IS NULL
        AND phone IS NOT NULL
        AND clean_phone_br(phone) = v_clean_phone
      ORDER BY created_at DESC
      LIMIT 1;
    END IF;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE opportunities SET
      title = v_title,
      phone = COALESCE(v_phone, v_existing.phone),
      email = COALESCE(v_email, v_existing.email),
      city = v_city,
      address = COALESCE(v_address, v_existing.address),
      cpf_cnpj = COALESCE(v_cpf_cnpj, v_existing.cpf_cnpj),
      status = v_status,
      amount = v_amount,
      segment = v_segment,
      services = v_services,
      source = v_source,
      temperature = v_temperature,
      avg_bill = v_avg_bill,
      consumption_kwh = v_consumption_kwh,
      roof_type = v_roof_type,
      connection_type = v_connection_type,
      system_power = v_system_power,
      notes = v_notes,
      updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    IF v_id IS NULL THEN
      v_id := gen_random_uuid();
    END IF;
    INSERT INTO opportunities (
      id, title, phone, email, city, address, cpf_cnpj,
      status, amount, segment, services, source, temperature,
      avg_bill, consumption_kwh, roof_type, connection_type, system_power,
      notes, user_id, created_at, updated_at
    ) VALUES (
      v_id, v_title, v_phone, v_email, v_city, v_address, v_cpf_cnpj,
      v_status, v_amount, v_segment, v_services, v_source, v_temperature,
      v_avg_bill, v_consumption_kwh, v_roof_type, v_connection_type, v_system_power,
      v_notes, v_user_id, NOW(), NOW()
    )
    RETURNING * INTO v_result;
  END IF;

  RETURN to_jsonb(v_result);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_opportunity(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_opportunity(jsonb) TO authenticated, service_role;

-- 3. Hardening de duplicate_proposal(text, uuid)
CREATE OR REPLACE FUNCTION public.duplicate_proposal(p_proposal_id text, p_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_source proposals%ROWTYPE;
  v_new_id text := gen_random_uuid()::text;
  v_new_number int;
  v_user_id uuid;
  v_opp_id uuid;
  v_inputs jsonb;
  v_data jsonb;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT * INTO v_source FROM public.proposals WHERE id = p_proposal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposta % não encontrada', p_proposal_id;
  END IF;

  v_user_id := COALESCE(p_user_id, auth.uid(), v_source.user_id, '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);

  v_opp_id := NULL;
  IF v_source.opportunity_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.opportunities WHERE id = v_source.opportunity_id) THEN
      v_opp_id := v_source.opportunity_id;
    END IF;
  ELSIF v_source.lead_id IS NOT NULL AND length(v_source.lead_id) = 36 THEN
    BEGIN
      IF EXISTS (SELECT 1 FROM public.opportunities WHERE id = v_source.lead_id::uuid) THEN
        v_opp_id := v_source.lead_id::uuid;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_opp_id := NULL;
    END;
  END IF;

  v_inputs := COALESCE(v_source.inputs, v_source.data->'inputs');
  v_data := COALESCE(v_source.data, CASE WHEN v_inputs IS NOT NULL THEN jsonb_build_object('inputs', v_inputs) ELSE NULL END);

  INSERT INTO public.proposals (
    id, lead_id, opportunity_id, user_id, title, status, inputs, blocks, theme, data,
    power_kwp, monthly_generation, direct_cost, commission_value, tax_value, profit_value,
    final_price, created_by, client_name, city, phone, email, cpf_cnpj, address, state,
    roof_type, system_size_kw, installation_cost, version
  ) VALUES (
    v_new_id, v_source.lead_id, v_opp_id, v_user_id, COALESCE(v_source.title || ' (cópia)', 'Cópia'),
    'rascunho', v_inputs, v_source.blocks, v_source.theme, v_data,
    v_source.power_kwp, v_source.monthly_generation, v_source.direct_cost, v_source.commission_value,
    v_source.tax_value, v_source.profit_value, v_source.final_price, v_user_id,
    v_source.client_name, v_source.city, v_source.phone, v_source.email, v_source.cpf_cnpj,
    v_source.address, v_source.state, v_source.roof_type, v_source.system_size_kw,
    v_source.installation_cost, 1
  )
  RETURNING number INTO v_new_number;

  IF v_opp_id IS NOT NULL THEN
    BEGIN
      INSERT INTO public.activities (opportunity_id, type, content, created_by)
      VALUES (v_opp_id, 'proposta', format('Orçamento #%s criado a partir do #%s', v_new_number, v_source.number), v_user_id);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN jsonb_build_object('id', v_new_id, 'number', v_new_number);
END;
$function$;

REVOKE ALL ON FUNCTION public.duplicate_proposal(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.duplicate_proposal(text, uuid) TO authenticated, service_role;

-- 4. Saneamento reversível (soft delete) de duplicatas em project_tracking e índices únicos
WITH ranked_phases AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY client_id, phase
           ORDER BY is_current DESC, completed_at DESC NULLS LAST, started_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.project_tracking
  WHERE deleted_at IS NULL
    AND client_id IS NOT NULL
)
UPDATE public.project_tracking pt
SET deleted_at = NOW(),
    is_current = false
FROM ranked_phases rp
WHERE pt.id = rp.id
  AND rp.rn > 1;

WITH ranked_current AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY client_id
           ORDER BY started_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.project_tracking
  WHERE deleted_at IS NULL
    AND client_id IS NOT NULL
    AND is_current = true
)
UPDATE public.project_tracking pt
SET is_current = false
FROM ranked_current rc
WHERE pt.id = rc.id
  AND rc.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_tracking_active_client_phase
  ON public.project_tracking (client_id, phase)
  WHERE deleted_at IS NULL AND client_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_tracking_one_current
  ON public.project_tracking (client_id)
  WHERE deleted_at IS NULL AND is_current = true AND client_id IS NOT NULL;

-- 5. Saneamento reversível (soft delete) de prolabore_settlements órfãos/não-ganhos
UPDATE public.prolabore_settlements ps
SET deleted_at = NOW(),
    updated_at = NOW()
FROM public.opportunities o
WHERE ps.opportunity_id = o.id
  AND ps.deleted_at IS NULL
  AND (o.deleted_at IS NOT NULL OR o.status <> 'Ganho');

-- NOTA DE RECONCILIAÇÃO MANUAL OPCIONAL (preservado sem alteração automática):
-- A oportunidade 'Celia Conde' (7b464af5-3c68-4db2-850d-0129c656b4a3) possui amount = 17934.94,
-- enquanto a proposta aceita #67 (4420708c-5c89-418a-89cd-09f899371db8) tem final_price = 14859.28.
-- Se desejar alinhar o valor da oportunidade ao valor aceito, execute manualmente após validação financeira:
-- UPDATE public.opportunities SET amount = 14859.28, updated_at = NOW() WHERE id = '7b464af5-3c68-4db2-850d-0129c656b4a3';

/*
-- ROLLBACK:
DROP INDEX IF EXISTS public.uq_project_tracking_active_client_phase;
DROP INDEX IF EXISTS public.uq_project_tracking_one_current;
-- Restaurar save_proposal(jsonb), save_opportunity(jsonb) e duplicate_proposal(text, uuid)
-- a partir do snapshot pg_get_functiondef capturado antes da aplicação.
-- Para reverter soft-deletes feitos na janela de aplicação:
-- UPDATE public.project_tracking SET deleted_at = NULL WHERE deleted_at >= '<inicio_janela>';
-- UPDATE public.prolabore_settlements SET deleted_at = NULL WHERE deleted_at >= '<inicio_janela>';
*/

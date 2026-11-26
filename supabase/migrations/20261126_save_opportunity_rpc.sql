-- Migration: 20261126_save_opportunity_rpc.sql
-- Aplicada via supabase_quark (`create_save_opportunity_rpc`).
-- Cria RPC atômica public.save_opportunity(jsonb) para persistir e deduplicar oportunidades no CRM
-- garantindo integridade de user_id, tipos e bloqueio de acesso anônimo.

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

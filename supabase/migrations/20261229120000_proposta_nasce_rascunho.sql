-- #77: orçamento sem status nasce rascunho; proposta solar sem preço ou potência não passa para "enviada".
-- Mesma regra de src/lib/proposal-rules.ts (canSendProposal). S.A.V.E não tem a trava.
-- Só a passagem para "enviada" é checada: propostas que já estão assim seguem editáveis e excluíveis.
-- save_proposal = corpo de produção em 28/12, mudando só o status padrão (duas linhas).
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_proposal_send()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $guard$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'enviada' THEN
      RETURN NEW;
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.proposals WHERE id = NEW.id) THEN
    RETURN NEW; -- upsert de linha existente: quem decide é o BEFORE UPDATE
  END IF;

  IF (NEW.inputs->>'product') IS DISTINCT FROM 'save'
     AND NOT (COALESCE(NEW.final_price > 0 AND NEW.final_price <> 'NaN', false)
          AND COALESCE(NEW.power_kwp > 0 AND NEW.power_kwp <> 'NaN', false)) THEN
    RAISE EXCEPTION 'Proposta sem preço ou sem potência não pode ser enviada. Preencha o kit, a quantidade e a potência das placas.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$guard$;

-- o nome vem depois de trg_proposal_defaults: os padrões são preenchidos antes da checagem
DROP TRIGGER IF EXISTS trg_proposal_send_guard ON public.proposals;
CREATE TRIGGER trg_proposal_send_guard
  BEFORE INSERT OR UPDATE ON public.proposals
  FOR EACH ROW WHEN (NEW.status = 'enviada')
  EXECUTE FUNCTION public.guard_proposal_send();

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

  v_id := NULLIF(trim(p_proposal->>'id'), '');
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM proposals WHERE id = v_id;
  END IF;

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
    v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), v_existing.status, 'rascunho');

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
    v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), 'rascunho');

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

COMMIT;

-- ROLLBACK (rodar o bloco abaixo sem os "-- "):
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_proposal_send_guard ON public.proposals;
-- DROP FUNCTION IF EXISTS public.guard_proposal_send();
-- CREATE OR REPLACE FUNCTION public.save_proposal(p_proposal jsonb)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'extensions', 'pg_temp'
-- AS $function$
-- DECLARE
--   v_id text;
--   v_lead_id text;
--   v_opp_id uuid;
--   v_user_id uuid;
--   v_inputs jsonb;
--   v_data jsonb;
--   v_title text;
--   v_client_name text;
--   v_city text;
--   v_phone text;
--   v_power_kwp numeric;
--   v_monthly_generation numeric;
--   v_direct_cost numeric;
--   v_commission_value numeric;
--   v_tax_value numeric;
--   v_profit_value numeric;
--   v_final_price numeric;
--   v_status text;
--   v_valid_until timestamptz;
--   v_sent_at timestamptz;
--   v_public_token text;
--   v_existing proposals%ROWTYPE;
--   v_result proposals%ROWTYPE;
--   v_opp_record opportunities%ROWTYPE;
--   v_has_other_accepted boolean := false;
-- BEGIN
--   IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
--     RAISE EXCEPTION 'forbidden';
--   END IF;
-- 
--   v_id := NULLIF(trim(p_proposal->>'id'), '');
--   IF v_id IS NOT NULL THEN
--     SELECT * INTO v_existing FROM proposals WHERE id = v_id;
--   END IF;
-- 
--   IF auth.uid() IS NOT NULL THEN
--     v_user_id := auth.uid();
--   ELSIF p_proposal ? 'user_id' AND NULLIF(trim(p_proposal->>'user_id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
--     v_user_id := (p_proposal->>'user_id')::uuid;
--   ELSIF v_existing.user_id IS NOT NULL THEN
--     v_user_id := v_existing.user_id;
--   END IF;
-- 
--   IF v_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
--     v_user_id := '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid;
--   END IF;
-- 
--   v_lead_id := COALESCE(NULLIF(trim(p_proposal->>'lead_id'), ''), v_existing.lead_id);
-- 
--   IF p_proposal ? 'opportunity_id' AND NULLIF(trim(p_proposal->>'opportunity_id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
--     v_opp_id := (p_proposal->>'opportunity_id')::uuid;
--   ELSIF v_lead_id IS NOT NULL AND v_lead_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
--     v_opp_id := v_lead_id::uuid;
--   ELSIF v_existing.opportunity_id IS NOT NULL THEN
--     v_opp_id := v_existing.opportunity_id;
--   END IF;
-- 
--   IF v_opp_id IS NOT NULL THEN
--     SELECT * INTO v_opp_record FROM opportunities WHERE id = v_opp_id AND deleted_at IS NULL;
--     IF v_opp_record.id IS NULL THEN
--       v_opp_id := NULL;
--     END IF;
--   END IF;
-- 
--   IF p_proposal ? 'inputs' AND p_proposal->'inputs' IS NOT NULL AND jsonb_typeof(p_proposal->'inputs') <> 'null' THEN
--     v_inputs := p_proposal->'inputs';
--   ELSE
--     v_inputs := v_existing.inputs;
--   END IF;
-- 
--   IF p_proposal ? 'data' AND p_proposal->'data' IS NOT NULL AND jsonb_typeof(p_proposal->'data') = 'object' THEN
--     v_data := COALESCE(v_existing.data, '{}'::jsonb) || (p_proposal->'data');
--   ELSE
--     v_data := COALESCE(v_existing.data, '{}'::jsonb);
--   END IF;
-- 
--   IF v_inputs IS NOT NULL AND NOT (v_data ? 'inputs') THEN
--     v_data := v_data || jsonb_build_object('inputs', v_inputs);
--   END IF;
-- 
--   IF v_existing.id IS NOT NULL THEN
--     v_client_name := COALESCE(
--       NULLIF(NULLIF(trim(p_proposal->>'client_name'), ''), 'Cliente'),
--       NULLIF(NULLIF(trim(v_existing.client_name), ''), 'Cliente'),
--       NULLIF(trim(v_opp_record.title), ''),
--       NULLIF(NULLIF(trim(v_data->>'clientName'), ''), 'Cliente'),
--       NULLIF(NULLIF(trim(v_data->'lead'->>'name'), ''), 'Cliente'),
--       v_existing.client_name,
--       'Cliente'
--     );
--     v_city := COALESCE(NULLIF(trim(p_proposal->>'city'), ''), v_existing.city, v_opp_record.city, v_data->>'city', v_data->'lead'->>'city');
--     v_phone := COALESCE(NULLIF(trim(p_proposal->>'phone'), ''), v_existing.phone, v_opp_record.phone, v_data->>'phone', v_data->'lead'->>'phone');
--     v_title := COALESCE(NULLIF(trim(p_proposal->>'title'), ''), v_existing.title);
-- 
--     v_power_kwp := COALESCE(NULLIF(trim(p_proposal->>'power_kwp'), '')::numeric, NULLIF(trim(v_data->>'power_kwp'), '')::numeric, v_existing.power_kwp, 0);
--     v_monthly_generation := COALESCE(NULLIF(trim(p_proposal->>'monthly_generation'), '')::numeric, NULLIF(trim(v_data->>'monthly_generation'), '')::numeric, v_existing.monthly_generation, 0);
--     v_direct_cost := COALESCE(NULLIF(trim(p_proposal->>'direct_cost'), '')::numeric, v_existing.direct_cost, 0);
--     v_commission_value := COALESCE(NULLIF(trim(p_proposal->>'commission_value'), '')::numeric, v_existing.commission_value, 0);
--     v_tax_value := COALESCE(NULLIF(trim(p_proposal->>'tax_value'), '')::numeric, v_existing.tax_value, 0);
--     v_profit_value := COALESCE(NULLIF(trim(p_proposal->>'profit_value'), '')::numeric, v_existing.profit_value, 0);
--     v_final_price := COALESCE(NULLIF(trim(p_proposal->>'final_price'), '')::numeric, v_existing.final_price, 0);
--     v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), v_existing.status, 'enviada');
-- 
--     IF p_proposal ? 'valid_until' AND NULLIF(trim(p_proposal->>'valid_until'), '') IS NOT NULL THEN
--       BEGIN
--         v_valid_until := (p_proposal->>'valid_until')::timestamptz;
--       EXCEPTION WHEN OTHERS THEN
--         v_valid_until := v_existing.valid_until;
--       END;
--     ELSE
--       v_valid_until := v_existing.valid_until;
--     END IF;
-- 
--     IF p_proposal ? 'sent_at' AND NULLIF(trim(p_proposal->>'sent_at'), '') IS NOT NULL THEN
--       BEGIN
--         v_sent_at := (p_proposal->>'sent_at')::timestamptz;
--       EXCEPTION WHEN OTHERS THEN
--         v_sent_at := v_existing.sent_at;
--       END;
--     ELSE
--       v_sent_at := v_existing.sent_at;
--     END IF;
--   ELSE
--     v_client_name := COALESCE(
--       NULLIF(NULLIF(trim(p_proposal->>'client_name'), ''), 'Cliente'),
--       NULLIF(trim(v_opp_record.title), ''),
--       NULLIF(NULLIF(trim(v_data->>'clientName'), ''), 'Cliente'),
--       NULLIF(NULLIF(trim(v_data->'lead'->>'name'), ''), 'Cliente'),
--       'Cliente'
--     );
--     v_city := COALESCE(NULLIF(trim(p_proposal->>'city'), ''), v_opp_record.city, v_data->>'city', v_data->'lead'->>'city');
--     v_phone := COALESCE(NULLIF(trim(p_proposal->>'phone'), ''), v_opp_record.phone, v_data->>'phone', v_data->'lead'->>'phone');
--     v_title := NULLIF(trim(p_proposal->>'title'), '');
-- 
--     v_power_kwp := COALESCE(NULLIF(trim(p_proposal->>'power_kwp'), '')::numeric, NULLIF(trim(v_data->>'power_kwp'), '')::numeric, 0);
--     v_monthly_generation := COALESCE(NULLIF(trim(p_proposal->>'monthly_generation'), '')::numeric, NULLIF(trim(v_data->>'monthly_generation'), '')::numeric, 0);
--     v_direct_cost := COALESCE(NULLIF(trim(p_proposal->>'direct_cost'), '')::numeric, 0);
--     v_commission_value := COALESCE(NULLIF(trim(p_proposal->>'commission_value'), '')::numeric, 0);
--     v_tax_value := COALESCE(NULLIF(trim(p_proposal->>'tax_value'), '')::numeric, 0);
--     v_profit_value := COALESCE(NULLIF(trim(p_proposal->>'profit_value'), '')::numeric, 0);
--     v_final_price := COALESCE(NULLIF(trim(p_proposal->>'final_price'), '')::numeric, 0);
--     v_status := COALESCE(NULLIF(trim(p_proposal->>'status'), ''), 'enviada');
-- 
--     IF p_proposal ? 'valid_until' AND NULLIF(trim(p_proposal->>'valid_until'), '') IS NOT NULL THEN
--       BEGIN
--         v_valid_until := (p_proposal->>'valid_until')::timestamptz;
--       EXCEPTION WHEN OTHERS THEN
--         v_valid_until := NOW() + interval '10 days';
--       END;
--     ELSE
--       v_valid_until := NOW() + interval '10 days';
--     END IF;
-- 
--     IF p_proposal ? 'sent_at' AND NULLIF(trim(p_proposal->>'sent_at'), '') IS NOT NULL THEN
--       BEGIN
--         v_sent_at := (p_proposal->>'sent_at')::timestamptz;
--       EXCEPTION WHEN OTHERS THEN
--         v_sent_at := CASE WHEN v_status = 'enviada' THEN NOW() ELSE NULL END;
--       END;
--     ELSE
--       v_sent_at := CASE WHEN v_status = 'enviada' THEN NOW() ELSE NULL END;
--     END IF;
--   END IF;
-- 
--   IF v_opp_id IS NULL AND v_client_name IS NOT NULL AND v_client_name <> 'Cliente' AND length(trim(v_client_name)) > 0 THEN
--     SELECT id INTO v_opp_id
--     FROM opportunities
--     WHERE LOWER(title) = LOWER(v_client_name)
--       AND deleted_at IS NULL
--     LIMIT 1;
-- 
--     IF v_opp_id IS NULL THEN
--       INSERT INTO opportunities (
--         title, phone, city, status, amount, system_power, user_id, source, created_at, updated_at
--       ) VALUES (
--         v_client_name, v_phone, COALESCE(v_city, 'Maceió'), 'Proposta', v_final_price, v_power_kwp, v_user_id, 'Orçamento Solar', NOW(), NOW()
--       )
--       RETURNING id INTO v_opp_id;
--     END IF;
-- 
--     IF v_lead_id IS NULL OR v_lead_id LIKE 'lead_quick_%' OR NOT EXISTS (SELECT 1 FROM opportunities WHERE id::text = v_lead_id) THEN
--       v_lead_id := v_opp_id::text;
--     END IF;
--   END IF;
-- 
--   IF v_existing.id IS NOT NULL THEN
--     UPDATE proposals SET
--       lead_id = COALESCE(v_lead_id, v_existing.lead_id),
--       opportunity_id = COALESCE(v_opp_id, v_existing.opportunity_id),
--       title = COALESCE(v_title, v_existing.title),
--       client_name = v_client_name,
--       city = COALESCE(v_city, v_existing.city),
--       phone = COALESCE(v_phone, v_existing.phone),
--       inputs = COALESCE(v_inputs, v_existing.inputs),
--       data = v_data,
--       power_kwp = v_power_kwp,
--       system_size_kw = v_power_kwp,
--       monthly_generation = v_monthly_generation,
--       direct_cost = v_direct_cost,
--       commission_value = v_commission_value,
--       tax_value = v_tax_value,
--       profit_value = v_profit_value,
--       final_price = v_final_price,
--       status = v_status,
--       valid_until = v_valid_until,
--       sent_at = COALESCE(v_sent_at, v_existing.sent_at),
--       updated_at = NOW()
--     WHERE id = v_existing.id
--     RETURNING * INTO v_result;
--   ELSE
--     IF v_id IS NULL THEN
--       v_id := gen_random_uuid()::text;
--     END IF;
--     v_public_token := COALESCE(NULLIF(trim(p_proposal->>'public_token'), ''), encode(extensions.gen_random_bytes(16), 'hex'));
-- 
--     INSERT INTO proposals (
--       id, lead_id, opportunity_id, user_id, created_by, title, client_name, city, phone,
--       inputs, data, power_kwp, system_size_kw, monthly_generation, direct_cost,
--       commission_value, tax_value, profit_value, final_price, status,
--       valid_until, sent_at, public_token, created_at, updated_at
--     ) VALUES (
--       v_id, v_lead_id, v_opp_id, v_user_id, v_user_id, v_title, v_client_name, v_city, v_phone,
--       v_inputs, v_data, v_power_kwp, v_power_kwp, v_monthly_generation, v_direct_cost,
--       v_commission_value, v_tax_value, v_profit_value, v_final_price, v_status,
--       v_valid_until, v_sent_at, v_public_token, NOW(), NOW()
--     )
--     RETURNING * INTO v_result;
--   END IF;
-- 
--   IF v_result.opportunity_id IS NOT NULL AND v_final_price > 0 THEN
--     BEGIN
--       SELECT EXISTS (
--         SELECT 1 FROM public.proposals p
--         WHERE p.opportunity_id = v_result.opportunity_id
--           AND p.deleted_at IS NULL
--           AND p.status = 'aceita'
--           AND p.id <> v_result.id
--       ) INTO v_has_other_accepted;
-- 
--       IF v_result.status = 'aceita' OR NOT v_has_other_accepted THEN
--         UPDATE opportunities SET
--           amount = v_final_price,
--           system_power = v_power_kwp,
--           status = CASE WHEN status = 'Lead' THEN 'Proposta' ELSE status END,
--           updated_at = NOW()
--         WHERE id = v_result.opportunity_id;
--       END IF;
--     EXCEPTION WHEN OTHERS THEN
--       NULL;
--     END;
--   END IF;
-- 
--   RETURN to_jsonb(v_result);
-- END;
-- $function$;
-- COMMIT;

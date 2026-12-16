-- Migration: 20261130_security_and_integrity_hardening.sql
-- Objetivo: Blindar RLS/RPCs (isolar team vs client vs anon), corrigir accept_public_proposal,
--           padronizar create_crm_lead e creditar Quark Points ao concluir instalação.

-- 1. Isolar is_member() para excluir clientes do portal
CREATE OR REPLACE FUNCTION public.is_member()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT public.is_team_member();
$$;

-- 2. Restringir public.settings para equipe/admin apenas (remove acesso de role 'client')
DROP POLICY IF EXISTS "settings_auth_all" ON public.settings;
DROP POLICY IF EXISTS "settings_team_all" ON public.settings;
CREATE POLICY "settings_team_all"
  ON public.settings
  FOR ALL
  TO authenticated
  USING (public.is_team_member())
  WITH CHECK (public.is_team_member());

-- 3. Restringir leitura de proposal_events para equipe (mantém insert público para tracking de proposta)
DROP POLICY IF EXISTS "proposal_events_all_read" ON public.proposal_events;
DROP POLICY IF EXISTS "proposal_events_team_read" ON public.proposal_events;
CREATE POLICY "proposal_events_team_read"
  ON public.proposal_events
  FOR SELECT
  TO authenticated
  USING (public.is_team_member());

-- 4. Restringir get_webhook_url()
CREATE OR REPLACE FUNCTION public.get_webhook_url()
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN (SELECT nullif(trim(data -> 'integrations' ->> 'webhookUrl'), '') FROM public.settings WHERE id = 1);
END;
$$;

-- 5. Proteger get_proposals e get_proposal_by_id com is_team_member()
DROP FUNCTION IF EXISTS public.get_proposals(integer);
CREATE OR REPLACE FUNCTION public.get_proposals(p_limit integer DEFAULT 100)
RETURNS SETOF public.proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.proposals
  WHERE deleted_at IS NULL
  ORDER BY updated_at DESC NULLS LAST, created_at DESC
  LIMIT COALESCE(p_limit, 100);
END;
$$;

DROP FUNCTION IF EXISTS public.get_proposal_by_id(text);
CREATE OR REPLACE FUNCTION public.get_proposal_by_id(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_rec public.proposals%ROWTYPE;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_id IS NULL OR length(trim(p_id)) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_rec
  FROM public.proposals p
  WHERE (p.id = p_id OR p.number::text = p_id OR p.public_token = p_id)
    AND p.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_rec);
END;
$$;

REVOKE ALL ON FUNCTION public.get_proposals(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_proposals(integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_proposal_by_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_proposal_by_id(text) TO authenticated, service_role;

-- 6. Corrigir accept_public_proposal (suporte seguro a opportunity_id / lead_id não-UUID e sincronia de amount/power)
CREATE OR REPLACE FUNCTION public.accept_public_proposal(p_token text, p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  rec record;
  v_opp_id uuid;
  v_clean_name text := left(coalesce(nullif(trim(p_name), ''), 'Cliente'), 120);
BEGIN
  UPDATE public.proposals
     SET status = 'aceita',
         accepted_at = now(),
         accepted_by = v_clean_name
   WHERE public_token = p_token
     AND deleted_at IS NULL
     AND status NOT IN ('aceita', 'recusada')
     AND (valid_until IS NULL OR valid_until::date >= current_date)
  RETURNING id, number, lead_id, opportunity_id, final_price, power_kwp INTO rec;

  IF rec.id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  v_opp_id := COALESCE(
    rec.opportunity_id,
    CASE
      WHEN rec.lead_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN rec.lead_id::uuid
      ELSE NULL
    END
  );

  IF v_opp_id IS NOT NULL THEN
    UPDATE public.opportunities
       SET status = 'Ganho',
           amount = COALESCE(NULLIF(rec.final_price, 0), amount),
           system_power = COALESCE(NULLIF(rec.power_kwp, 0), system_power),
           updated_at = NOW()
     WHERE id = v_opp_id
       AND deleted_at IS NULL;

    INSERT INTO public.activities (opportunity_id, type, content)
    VALUES (v_opp_id, 'proposta', 'Proposta #' || rec.number || ' aceita online por ' || v_clean_name);
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', rec.id);
END;
$$;

-- 7. Corrigir create_crm_lead (aceitar mono/bi/tri e deduplicar corretamente para anon)
CREATE OR REPLACE FUNCTION public.create_crm_lead(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  new_lead public.opportunities;
  v_phone text := left(trim(p ->> 'phone'), 30);
  v_clean_phone text := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
  v_email text := lower(left(nullif(trim(p ->> 'email'), ''), 160));
  v_user uuid := auth.uid();
  v_conn text := lower(nullif(trim(p ->> 'connection_type'), ''));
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

  SELECT * INTO new_lead FROM public.opportunities
  WHERE deleted_at IS NULL
    AND (
      (length(v_clean_phone) >= 8 AND regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_clean_phone)
      OR (v_email IS NOT NULL AND lower(email) = v_email)
    )
    AND (v_user IS NULL OR user_id = v_user)
  ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    -- Não expõe dados pessoais (PII) nem altera notas/temperatura de leads existentes via anon.
    RETURN jsonb_build_object('id', new_lead.id, 'duplicate', true, 'updated', false);
  END IF;

  INSERT INTO public.opportunities (title, phone, email, city, address, avg_bill, consumption_kwh, source, notes, segment, roof_type, connection_type, temperature, user_id, status)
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
    'Lead'
  ) RETURNING * INTO new_lead;

  RETURN jsonb_build_object('id', new_lead.id, 'duplicate', false, 'created', true);
END;
$$;

REVOKE ALL ON FUNCTION public.create_crm_lead(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_crm_lead(jsonb) TO anon, authenticated, service_role;

-- 8. Blindar set_client_tracking_phase e integrar crédito automático de Quark Points
CREATE OR REPLACE FUNCTION public.set_client_tracking_phase(p_client_id uuid, p_phase text, p_phase_label text, p_notes text DEFAULT NULL::text)
RETURNS public.project_tracking
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_user_id uuid;
    v_client_phone text;
    v_client_lead_id text;
    v_phases text[] := ARRAY[
        'venda_confirmada',
        'projeto_elaboracao',
        'compra_kit',
        'projeto_enviado',
        'aprovacao_concessionaria',
        'logistica_entrega',
        'instalacao',
        'homologacao',
        'finalizado'
    ];
    v_labels text[] := ARRAY[
        'Venda Confirmada & Contrato',
        'Elaboração do Projeto Técnico',
        'Compra do Kit & Emissão de NF',
        'Protocolo na Concessionária',
        'Parecer de Acesso Aprovado',
        'Logística & Entrega dos Equipamentos',
        'Instalação & Montagem dos Painéis',
        'Vistoria & Troca do Medidor',
        'Usina Ativa & Gerando Economia!'
    ];
    v_target_idx integer := 0;
    v_cur_phase text;
    v_cur_label text;
    v_new_tracking public.project_tracking;
    v_ref record;
BEGIN
    IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
        RAISE EXCEPTION 'forbidden';
    END IF;

    SELECT user_id, regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), lead_id
    INTO v_user_id, v_client_phone, v_client_lead_id
    FROM public.client_portal_users WHERE id = p_client_id;

    IF v_user_id IS NULL THEN
        SELECT id INTO v_user_id FROM auth.users ORDER BY created_at ASC LIMIT 1;
    END IF;

    FOR i IN 1..array_length(v_phases, 1) LOOP
        IF v_phases[i] = p_phase THEN
            v_target_idx := i;
            EXIT;
        END IF;
    END LOOP;

    IF v_target_idx = 0 THEN
        v_target_idx := 1;
    END IF;

    FOR i IN 1..array_length(v_phases, 1) LOOP
        v_cur_phase := v_phases[i];
        v_cur_label := v_labels[i];

        IF i < v_target_idx THEN
            IF EXISTS (SELECT 1 FROM public.project_tracking WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL) THEN
                UPDATE public.project_tracking
                SET is_current = false,
                    completed_at = COALESCE(completed_at, now())
                WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.project_tracking (client_id, user_id, phase, phase_label, started_at, completed_at, is_current, notes)
                VALUES (p_client_id, v_user_id, v_cur_phase, v_cur_label, now() - interval '3 days', now() - interval '1 day', false, 'Fase concluída.');
            END IF;

        ELSIF i = v_target_idx THEN
            IF EXISTS (SELECT 1 FROM public.project_tracking WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL) THEN
                UPDATE public.project_tracking
                SET is_current = true,
                    phase_label = p_phase_label,
                    notes = COALESCE(p_notes, notes),
                    completed_at = NULL
                WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL
                RETURNING * INTO v_new_tracking;
            ELSE
                INSERT INTO public.project_tracking (client_id, user_id, phase, phase_label, started_at, completed_at, is_current, notes)
                VALUES (p_client_id, v_user_id, v_cur_phase, p_phase_label, now(), NULL, true, p_notes)
                RETURNING * INTO v_new_tracking;
            END IF;

        ELSE
            IF EXISTS (SELECT 1 FROM public.project_tracking WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL) THEN
                UPDATE public.project_tracking
                SET is_current = false,
                    completed_at = NULL
                WHERE client_id = p_client_id AND phase = v_cur_phase AND deleted_at IS NULL;
            END IF;
        END IF;
    END LOOP;

    UPDATE public.client_portal_users
    SET project_phase = p_phase,
        project_phase_label = p_phase_label
    WHERE id = p_client_id;

    -- Credita automaticamente Quark Points ao atingir instalacao ou finalizado
    IF p_phase IN ('instalacao', 'instalado', 'finalizado') THEN
        FOR v_ref IN
            SELECT id FROM public.client_referrals
            WHERE COALESCE(points_credited, false) = false
              AND (
                (length(COALESCE(v_client_phone, '')) >= 8 AND regexp_replace(COALESCE(referred_phone, ''), '\D', '', 'g') = v_client_phone)
                OR (v_client_lead_id IS NOT NULL AND lead_id::text = v_client_lead_id)
              )
        LOOP
            BEGIN
                PERFORM public.credit_referral_points(v_ref.id);
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END LOOP;
    END IF;

    RETURN v_new_tracking;
END;
$$;

-- 9. Proteger get_or_create_client_tracking (somente equipe, service_role ou o próprio cliente autenticado)
CREATE OR REPLACE FUNCTION public.get_or_create_client_tracking(p_client_id uuid)
RETURNS SETOF public.project_tracking
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_count integer;
    v_phase text;
    v_phase_label text;
    v_user_id uuid;
    v_opp_id uuid;
BEGIN
    IF NOT (
      COALESCE(auth.role(), '') = 'service_role'
      OR public.is_team_member()
      OR EXISTS (
        SELECT 1 FROM public.client_portal_users c
        WHERE c.id = p_client_id AND c.auth_user_id = auth.uid()
      )
    ) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;

    SELECT count(*) INTO v_count
    FROM public.project_tracking
    WHERE client_id = p_client_id AND deleted_at IS NULL;

    IF v_count = 0 THEN
        SELECT COALESCE(project_phase, 'venda_confirmada'),
               COALESCE(project_phase_label, 'Venda Confirmada & Contrato'),
               user_id,
               opportunity_id
        INTO v_phase, v_phase_label, v_user_id, v_opp_id
        FROM public.client_portal_users
        WHERE id = p_client_id;

        IF FOUND THEN
          INSERT INTO public.project_tracking (client_id, opportunity_id, user_id, phase, phase_label, started_at, is_current, notes)
          VALUES (p_client_id, v_opp_id, COALESCE(v_user_id, auth.uid()), v_phase, v_phase_label, NOW(), true, 'Fase inicial do projeto.');
        END IF;
    END IF;

    RETURN QUERY
    SELECT * FROM public.project_tracking
    WHERE client_id = p_client_id AND deleted_at IS NULL
    ORDER BY started_at ASC;
END;
$$;

-- 10. Defesa em profundidade: REVOKE/GRANT explícitos nas RPCs SECURITY DEFINER
REVOKE ALL ON FUNCTION public.get_webhook_url() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_webhook_url() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_client_tracking_phase(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_client_tracking_phase(uuid, text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_or_create_client_tracking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_client_tracking(uuid) TO authenticated, service_role;

/*
-- ROLLBACK:
-- Restaurar definições anteriores de is_member(), get_webhook_url(), get_proposals(integer),
-- get_proposal_by_id(text), accept_public_proposal(text, text), create_crm_lead(jsonb),
-- set_client_tracking_phase(uuid, text, text, text) e get_or_create_client_tracking(uuid)
-- a partir do snapshot pg_get_functiondef capturado antes da aplicação.
DROP POLICY IF EXISTS "settings_team_all" ON public.settings;
DROP POLICY IF EXISTS "proposal_events_team_read" ON public.proposal_events;
*/

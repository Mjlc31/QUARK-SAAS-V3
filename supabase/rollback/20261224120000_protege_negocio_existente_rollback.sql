-- Desfaz 20261224120000_protege_negocio_existente.sql: funções exatamente como estavam em produção em 24/12/2026
-- (md5 de pg_proc.prosrc conferido). Só funções; vendas já gravadas ficam como estão.
BEGIN;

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

CREATE OR REPLACE FUNCTION public.handle_opportunity_won()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_client_id UUID;
    v_kwp NUMERIC;
    v_revenue NUMERIC;
    v_name TEXT;
    v_city TEXT;
    v_clean_cpf TEXT;
    v_kit_cost NUMERIC;
    v_install_cost NUMERIC;
    v_comm_cost NUMERIC;
    v_tax_cost NUMERIC;
    v_nota_qk NUMERIC;
    v_real BOOLEAN;
BEGIN
    v_real := EXISTS (
        SELECT 1 FROM public.financial_transactions
        WHERE opportunity_id = NEW.id AND type <> 'receita' AND deleted_at IS NULL
          AND COALESCE(note, '') !~ '\((45|10|5)% (do contrato|sobre Nota QK)\)'
    ) OR EXISTS (
        SELECT 1 FROM public.prolabore_settlements
        WHERE opportunity_id = NEW.id AND deleted_at IS NULL
          AND (kit_cost, installation_cost, commission_cost, material_cost, signature_cost) IS DISTINCT FROM
              (ROUND(contract_revenue * 0.45, 2), ROUND(contract_revenue * 0.10, 2), ROUND(contract_revenue * 0.05, 2), 0::numeric, 0::numeric)
    );

    -- Caso 1: Novo Ganho (INSERT ou transição para 'Ganho')
    IF (NEW.status = 'Ganho' AND (TG_OP = 'INSERT' OR OLD.status IS NULL OR OLD.status != 'Ganho')) THEN
        v_name := COALESCE(NEW.client_name, NEW.title, 'Cliente');
        v_city := COALESCE(NEW.city, 'Maceió');
        v_revenue := COALESCE(NEW.amount, 0);
        v_kwp := COALESCE(NEW.system_power, 0);
        v_clean_cpf := NULLIF(regexp_replace(COALESCE(NEW.cpf_cnpj, ''), '\D', '', 'g'), '');

        IF (v_revenue <= 0) THEN
            SELECT final_price, power_kwp INTO v_revenue, v_kwp
            FROM public.proposals
            WHERE (opportunity_id = NEW.id OR lead_id = NEW.id::text)
            ORDER BY CASE WHEN status = 'aceita' THEN 1 ELSE 2 END, created_at DESC
            LIMIT 1;
            
            v_revenue := COALESCE(v_revenue, 0);
            v_kwp := COALESCE(v_kwp, 0);
            
            IF (v_revenue > 0) THEN NEW.amount := v_revenue; END IF;
            IF (v_kwp > 0) THEN NEW.system_power := v_kwp; END IF;
        END IF;

        -- Calcula custos padrão baseados no modelo de negócio da Quark
        v_kit_cost := ROUND(v_revenue * 0.45, 2);
        v_install_cost := ROUND(v_revenue * 0.10, 2);
        v_comm_cost := ROUND(v_revenue * 0.05, 2);
        v_nota_qk := v_revenue - v_kit_cost;
        v_tax_cost := ROUND(GREATEST(0, v_nota_qk * 0.05), 2);

        -- Provisiona Catálogo de Clientes com CPF e Email normalizados
        INSERT INTO public.client_portal_users (
            name, phone, email, cpf, city, state, system_size_kw, contract_value, system_cost,
            notes, opportunity_id, is_active, user_id, created_at, updated_at
        ) VALUES (
            v_name, 
            NULLIF(trim(NEW.phone), ''), 
            NULLIF(lower(trim(NEW.email)), ''),
            v_clean_cpf,
            v_city, 
            'AL', 
            v_kwp, 
            v_revenue, 
            v_revenue,
            'Cliente provisionado automaticamente pelo banco (Venda Ganha no CRM).',
            NEW.id, 
            true, 
            COALESCE(NEW.user_id, '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid), 
            NOW(), 
            NOW()
        )
        ON CONFLICT (opportunity_id) DO UPDATE SET
            name = EXCLUDED.name,
            phone = COALESCE(EXCLUDED.phone, client_portal_users.phone),
            email = COALESCE(EXCLUDED.email, client_portal_users.email),
            cpf = COALESCE(EXCLUDED.cpf, client_portal_users.cpf),
            contract_value = EXCLUDED.contract_value,
            system_size_kw = EXCLUDED.system_size_kw,
            is_active = true,
            updated_at = NOW()
        RETURNING id INTO v_client_id;

        -- Se houver CPF, garante provisionamento imediato no Supabase Auth
        IF v_client_id IS NOT NULL AND v_clean_cpf IS NOT NULL AND length(v_clean_cpf) >= 6 THEN
            PERFORM public.provision_client_portal_user(v_client_id);
        END IF;

        -- Registra Transações no Financeiro (Receita + Custos e Impostos)
        IF (v_revenue > 0) THEN
            -- 1. Receita
            IF EXISTS (
                SELECT 1 FROM public.financial_transactions 
                WHERE opportunity_id = NEW.id AND type = 'receita' AND deleted_at IS NULL
            ) THEN
                UPDATE public.financial_transactions SET
                    amount = CASE WHEN v_real THEN amount ELSE v_revenue END,
                    description = 'Venda Solar — ' || v_name,
                    updated_at = NOW()
                WHERE opportunity_id = NEW.id AND type = 'receita' AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.financial_transactions (
                    description, type, category, amount, date, status,
                    opportunity_id, user_id, note, created_at, updated_at
                ) VALUES (
                    'Venda Solar — ' || v_name, 'receita',
                    CASE WHEN v_kwp > 10 THEN 'instalacao_comercial' ELSE 'instalacao_residencial' END,
                    v_revenue, CURRENT_DATE, 'pago', NEW.id, NEW.user_id,
                    'Fechamento de contrato automático via CRM (' || v_kwp || ' kWp).',
                    NOW(), NOW()
                );
            END IF;

            IF NOT v_real THEN
            -- 2. Custo do Kit / Equipamentos (CPV 45%)
            IF EXISTS (
                SELECT 1 FROM public.financial_transactions 
                WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'equipamentos' AND deleted_at IS NULL
            ) THEN
                UPDATE public.financial_transactions SET
                    amount = v_kit_cost,
                    updated_at = NOW()
                WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'equipamentos' AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.financial_transactions (
                    description, type, category, amount, date, status,
                    opportunity_id, user_id, note, created_at, updated_at
                ) VALUES (
                    'Kit Fotovoltaico e Inversores — ' || v_name, 'custo', 'equipamentos',
                    v_kit_cost, CURRENT_DATE, 'pago', NEW.id, NEW.user_id,
                    'Custo direto de equipamentos e painéis (45% do contrato).', NOW(), NOW()
                );
            END IF;

            -- 3. Custo de Instalação e Montagem (CPV 10%)
            IF EXISTS (
                SELECT 1 FROM public.financial_transactions 
                WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'mao_de_obra' AND deleted_at IS NULL
            ) THEN
                UPDATE public.financial_transactions SET
                    amount = v_install_cost,
                    updated_at = NOW()
                WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'mao_de_obra' AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.financial_transactions (
                    description, type, category, amount, date, status,
                    opportunity_id, user_id, note, created_at, updated_at
                ) VALUES (
                    'Instalação e Montagem — ' || v_name, 'custo', 'mao_de_obra',
                    v_install_cost, CURRENT_DATE, 'pago', NEW.id, NEW.user_id,
                    'Mão de obra e equipe técnica de instalação (10% do contrato).', NOW(), NOW()
                );
            END IF;

            -- 4. Comissão Comercial (Despesa 5%)
            IF EXISTS (
                SELECT 1 FROM public.financial_transactions 
                WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'salarios' AND deleted_at IS NULL
            ) THEN
                UPDATE public.financial_transactions SET
                    amount = v_comm_cost,
                    updated_at = NOW()
                WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'salarios' AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.financial_transactions (
                    description, type, category, amount, date, status,
                    opportunity_id, user_id, note, created_at, updated_at
                ) VALUES (
                    'Comissão de Venda — ' || v_name, 'despesa', 'salarios',
                    v_comm_cost, CURRENT_DATE, 'pago', NEW.id, NEW.user_id,
                    'Comissão comercial do consultor de vendas (5% do contrato).', NOW(), NOW()
                );
            END IF;

            -- 5. Imposto Nota Fiscal Quark (Despesa 5% sobre nota QK)
            IF EXISTS (
                SELECT 1 FROM public.financial_transactions 
                WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'imposto' AND deleted_at IS NULL
            ) THEN
                UPDATE public.financial_transactions SET
                    amount = v_tax_cost,
                    updated_at = NOW()
                WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'imposto' AND deleted_at IS NULL;
            ELSE
                INSERT INTO public.financial_transactions (
                    description, type, category, amount, date, status,
                    opportunity_id, user_id, note, created_at, updated_at
                ) VALUES (
                    'Impostos Incidentes (Nota QK) — ' || v_name, 'despesa', 'imposto',
                    v_tax_cost, CURRENT_DATE, 'pago', NEW.id, NEW.user_id,
                    'Imposto sobre nota fiscal de serviço Quark (5% sobre Nota QK).', NOW(), NOW()
                );
            END IF;

            END IF;
        END IF;

        -- Cria primeira fase do Acompanhamento de Obras
        IF NOT EXISTS (
            SELECT 1 FROM public.project_tracking 
            WHERE opportunity_id = NEW.id AND phase = 'venda_confirmada' AND deleted_at IS NULL
        ) THEN
            INSERT INTO public.project_tracking (
                client_id, opportunity_id, user_id, phase, phase_label,
                started_at, is_current, notes
            ) VALUES (
                v_client_id, NEW.id, NEW.user_id, 'venda_confirmada',
                'Venda Confirmada & Contrato', NOW(), true,
                'Início da jornada de engenharia e vistoria pós-fechamento.'
            );
        END IF;

        -- Cria Pró-Labore & Rateio de Sócios
        INSERT INTO public.prolabore_settlements (
            opportunity_id, client_name, city, system_size_kw, module_power_w, module_count,
            contract_revenue, kit_cost, installation_cost, material_cost, signature_cost,
            commission_cost, tax_rate, settlement_date, user_id, updated_at
        ) VALUES (
            NEW.id, v_name, v_city, v_kwp, 550,
            CASE WHEN v_kwp > 0 THEN ROUND((v_kwp * 1000) / 550) ELSE 0 END,
            v_revenue, v_kit_cost, v_install_cost,
            0, 0, v_comm_cost, 5.00, CURRENT_DATE, NEW.user_id, NOW()
        )
        ON CONFLICT (opportunity_id) DO UPDATE SET
            contract_revenue = EXCLUDED.contract_revenue,
            client_name = EXCLUDED.client_name,
            system_size_kw = EXCLUDED.system_size_kw,
            kit_cost = EXCLUDED.kit_cost,
            installation_cost = EXCLUDED.installation_cost,
            commission_cost = EXCLUDED.commission_cost,
            settlement_date = COALESCE(EXCLUDED.settlement_date, public.prolabore_settlements.settlement_date, CURRENT_DATE),
            updated_at = NOW()
        WHERE NOT v_real;

    -- Caso 2: Renegociação de valor ou potência ou dados de contrato já ganho
    ELSIF (NEW.status = 'Ganho' AND OLD.status = 'Ganho' AND (
        NEW.amount IS DISTINCT FROM OLD.amount OR 
        NEW.system_power IS DISTINCT FROM OLD.system_power OR
        NEW.client_name IS DISTINCT FROM OLD.client_name OR
        NEW.cpf_cnpj IS DISTINCT FROM OLD.cpf_cnpj OR
        NEW.email IS DISTINCT FROM OLD.email OR
        NEW.phone IS DISTINCT FROM OLD.phone
    )) THEN
        v_name := COALESCE(NEW.client_name, NEW.title, 'Cliente');
        v_revenue := COALESCE(NEW.amount, 0);
        v_clean_cpf := NULLIF(regexp_replace(COALESCE(NEW.cpf_cnpj, ''), '\D', '', 'g'), '');
        v_kit_cost := ROUND(v_revenue * 0.45, 2);
        v_install_cost := ROUND(v_revenue * 0.10, 2);
        v_comm_cost := ROUND(v_revenue * 0.05, 2);
        v_nota_qk := v_revenue - v_kit_cost;
        v_tax_cost := ROUND(GREATEST(0, v_nota_qk * 0.05), 2);

        UPDATE public.client_portal_users 
        SET contract_value = COALESCE(NEW.amount, contract_value),
            system_size_kw = COALESCE(NEW.system_power, system_size_kw),
            name = COALESCE(NEW.client_name, NEW.title, name),
            cpf = COALESCE(v_clean_cpf, cpf),
            email = COALESCE(NULLIF(lower(trim(NEW.email)), ''), email),
            phone = COALESCE(NULLIF(trim(NEW.phone), ''), phone),
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND deleted_at IS NULL
        RETURNING id INTO v_client_id;

        IF v_client_id IS NOT NULL AND v_clean_cpf IS NOT NULL AND length(v_clean_cpf) >= 6 THEN
            PERFORM public.provision_client_portal_user(v_client_id);
        END IF;

        UPDATE public.financial_transactions 
        SET amount = CASE WHEN NEW.amount IS DISTINCT FROM OLD.amount THEN v_revenue ELSE amount END,
            description = 'Venda Solar — ' || v_name,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND type = 'receita' AND deleted_at IS NULL;

        UPDATE public.financial_transactions 
        SET amount = CASE WHEN v_real THEN amount ELSE v_kit_cost END,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'equipamentos' AND deleted_at IS NULL;

        UPDATE public.financial_transactions 
        SET amount = CASE WHEN v_real THEN amount ELSE v_install_cost END,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND type = 'custo' AND category = 'mao_de_obra' AND deleted_at IS NULL;

        UPDATE public.financial_transactions 
        SET amount = CASE WHEN v_real THEN amount ELSE v_comm_cost END,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'salarios' AND deleted_at IS NULL;

        UPDATE public.financial_transactions 
        SET amount = CASE WHEN v_real THEN amount ELSE v_tax_cost END,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND type = 'despesa' AND category = 'imposto' AND deleted_at IS NULL;

        UPDATE public.prolabore_settlements 
        SET contract_revenue = CASE WHEN NEW.amount IS DISTINCT FROM OLD.amount THEN v_revenue ELSE contract_revenue END,
            system_size_kw = COALESCE(NEW.system_power, system_size_kw),
            client_name = v_name,
            kit_cost = CASE WHEN v_real THEN kit_cost ELSE v_kit_cost END,
            installation_cost = CASE WHEN v_real THEN installation_cost ELSE v_install_cost END,
            commission_cost = CASE WHEN v_real THEN commission_cost ELSE v_comm_cost END,
            updated_at = NOW()
        WHERE opportunity_id = NEW.id AND deleted_at IS NULL;

    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_opportunity_to_client_portal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_clean_cpf text;
    v_client_id uuid;
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    v_clean_cpf := regexp_replace(COALESCE(NEW.cpf_cnpj, ''), '\D', '', 'g');

    UPDATE public.client_portal_users
    SET
        cpf = CASE WHEN length(v_clean_cpf) >= 6 THEN v_clean_cpf ELSE cpf END,
        email = COALESCE(NULLIF(lower(trim(NEW.email)), ''), email),
        phone = COALESCE(NULLIF(trim(NEW.phone), ''), phone),
        name = COALESCE(NULLIF(trim(NEW.client_name), ''), NULLIF(trim(NEW.title), ''), name),
        updated_at = NOW()
    WHERE opportunity_id = NEW.id AND deleted_at IS NULL
    RETURNING id INTO v_client_id;

    IF v_client_id IS NOT NULL AND length(v_clean_cpf) >= 6 THEN
        PERFORM public._provision_client_portal_user(v_client_id, NULL);
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_opportunity_convert_to_client()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF NEW.status = 'Ganho' AND (OLD.status IS DISTINCT FROM 'Ganho' OR TG_OP = 'INSERT') THEN
        -- 1. Verifica se já existe um cliente vinculado a esta oportunidade
        IF NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE opportunity_id = NEW.id) THEN
            -- Tenta vincular se já existir por email, telefone, CPF ou nome idêntico
            UPDATE public.client_portal_users
            SET opportunity_id = NEW.id,
                name = COALESCE(NULLIF(name, ''), NEW.title),
                phone = COALESCE(phone, NULLIF(NEW.phone, '')),
                email = COALESCE(email, NULLIF(NEW.email, '')),
                cpf = COALESCE(cpf, NULLIF(NEW.cpf_cnpj, '')),
                city = COALESCE(city, NULLIF(NEW.city, '')),
                is_active = true
            WHERE (
                (NEW.email IS NOT NULL AND NEW.email <> '' AND lower(trim(email)) = lower(trim(NEW.email)))
                OR
                (NEW.phone IS NOT NULL AND NEW.phone <> '' AND regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace(NEW.phone, '[^0-9]', '', 'g') AND length(regexp_replace(NEW.phone, '[^0-9]', '', 'g')) >= 8)
                OR
                (NEW.cpf_cnpj IS NOT NULL AND NEW.cpf_cnpj <> '' AND regexp_replace(cpf, '[^0-9]', '', 'g') = regexp_replace(NEW.cpf_cnpj, '[^0-9]', '', 'g') AND length(regexp_replace(NEW.cpf_cnpj, '[^0-9]', '', 'g')) >= 11)
                OR
                (NEW.title IS NOT NULL AND NEW.title <> '' AND lower(trim(name)) = lower(trim(NEW.title)))
            );

            -- Se ainda não existir, insere um novo cliente de forma segura
            IF NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE opportunity_id = NEW.id) THEN
                INSERT INTO public.client_portal_users (
                    opportunity_id,
                    user_id,
                    name,
                    email,
                    phone,
                    city,
                    cpf,
                    birth_date,
                    is_active
                )
                VALUES (
                    NEW.id,
                    COALESCE(NEW.user_id, '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid),
                    COALESCE(NULLIF(trim(NEW.title), ''), 'Cliente sem nome'),
                    NULLIF(trim(NEW.email), ''),
                    NULLIF(trim(NEW.phone), ''),
                    NULLIF(trim(NEW.city), ''),
                    NULLIF(trim(NEW.cpf_cnpj), ''),
                    NEW.birth_date,
                    true
                );
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

DROP FUNCTION IF EXISTS public.pick_client_for_opportunity(public.opportunities);

COMMIT;

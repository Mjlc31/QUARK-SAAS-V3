-- Cadastrar ou ganhar um negócio não estraga outro que já existe. Só funções: nenhum dado é alterado aqui.
-- Pode rodar duas vezes. CREATE OR REPLACE mantém donos e permissões atuais.
-- Desfazer: supabase/rollback/20261224120000_protege_negocio_existente_rollback.sql
BEGIN;

-- Cliente que um negócio ganho pode aproveitar: no máximo um, por CPF, depois e-mail, depois telefone.
-- Fora: apagado, já dono de outra venda ganha, ou com CPF diferente. Nome não conta.
-- Telefone só vale para cadastro sem CPF e sem login: o número pode ser da família, e quem tem CPF ou login acessa o portal.
CREATE OR REPLACE FUNCTION public.pick_client_for_opportunity(p_opp public.opportunities)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id
  FROM public.client_portal_users c
  CROSS JOIN (SELECT NULLIF(regexp_replace(p_opp.cpf_cnpj, '[^0-9]', '', 'g'), '') AS cpf,
                     lower(trim(p_opp.email)) AS email,
                     public.clean_phone_br(p_opp.phone) AS phone) o
  CROSS JOIN LATERAL (SELECT CASE
      WHEN length(o.cpf) >= 11 AND regexp_replace(c.cpf, '[^0-9]', '', 'g') = o.cpf THEN 1
      WHEN regexp_replace(c.cpf, '[^0-9]', '', 'g') <> o.cpf THEN NULL
      WHEN o.email <> '' AND lower(trim(c.email)) = o.email THEN 2
      WHEN c.cpf IS NULL AND c.auth_user_id IS NULL AND length(o.phone) >= 8 AND public.clean_phone_br(c.phone) = o.phone THEN 3
    END AS prioridade) m
  WHERE c.deleted_at IS NULL
    AND m.prioridade IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.opportunities g
                    WHERE g.id = c.opportunity_id AND g.id <> p_opp.id AND g.status = 'Ganho' AND g.deleted_at IS NULL)
  ORDER BY m.prioridade, c.created_at
  LIMIT 1
$function$;

REVOKE ALL ON FUNCTION public.pick_client_for_opportunity(public.opportunities) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pick_client_for_opportunity(public.opportunities) TO authenticated, service_role;

-- Mesmo telefone não é mais motivo para rebaixar etapa, zerar valor ou trocar título. Com id no payload nada muda.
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
  v_by_phone boolean := false;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_team_member()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_opp ? 'id' AND NULLIF(trim(p_opp->>'id'), '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_id := (p_opp->>'id')::uuid;
    SELECT * INTO v_existing FROM opportunities WHERE id = v_id AND deleted_at IS NULL;
  END IF;

  -- Antes de montar os valores: campo vazio no formulário mantém o que o negócio achado já tem
  v_phone := NULLIF(trim(p_opp->>'phone'), '');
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
      v_by_phone := FOUND;
    END IF;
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

  IF v_by_phone THEN
    -- Achado só pelo telefone: quem cadastrou não viu este negócio, então o que ele já tem não é trocado.
    -- CPF e e-mail entram na regra porque são o acesso do cliente ao portal.
    v_title := COALESCE(NULLIF(trim(v_existing.title), ''), v_title);
    v_status := CASE WHEN v_existing.status = 'Perdido' THEN 'Lead' ELSE COALESCE(v_existing.status, v_status) END;
    v_amount := CASE WHEN v_existing.amount > 0 THEN v_existing.amount ELSE v_amount END;
    v_system_power := CASE WHEN v_existing.system_power > 0 THEN v_existing.system_power ELSE v_system_power END;
    -- O formulário já abre com cidade, temperatura e serviço preenchidos: não foi escolha de quem cadastrou
    v_city := COALESCE(NULLIF(trim(v_existing.city), ''), v_city);
    v_temperature := COALESCE(NULLIF(trim(v_existing.temperature), ''), v_temperature);
    v_segment := COALESCE(NULLIF(trim(v_existing.segment), ''), v_segment);
    v_address := COALESCE(NULLIF(trim(v_existing.address), ''), v_address);
    IF v_existing.status = 'Ganho' OR EXISTS (SELECT 1 FROM client_portal_users WHERE opportunity_id = v_existing.id AND deleted_at IS NULL) THEN
      -- já há cliente: o mesmo telefone pode ser de um parente, então nada do que falta é completado com os dados dele
      v_address := NULL; v_cpf_cnpj := NULL; v_email := NULL;
    ELSE
      v_cpf_cnpj := COALESCE(NULLIF(trim(v_existing.cpf_cnpj), ''), v_cpf_cnpj);
      v_email := COALESCE(NULLIF(trim(v_existing.email), ''), v_email);
    END IF;
    v_notes := CASE WHEN strpos(COALESCE(v_existing.notes, ''), v_notes) = 0
                    THEN concat_ws(E'\n', NULLIF(v_existing.notes, ''), v_notes) ELSE v_existing.notes END;
    v_services := ARRAY(
      SELECT s FROM unnest(COALESCE(v_existing.services, '{}') || v_services) WITH ORDINALITY u(s, n)
      GROUP BY s ORDER BY min(n)
    );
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

-- Ganhar não falha mais por CPF/e-mail repetido nem tira o cliente de outra venda ganha.
-- Custos reais (v_real) seguem como em 20261222_protect_real_costs.sql.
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
    v_email TEXT;
    v_cpf_taken BOOLEAN;
    v_email_taken BOOLEAN;
    v_skip_client BOOLEAN;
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

    IF NEW.status = 'Ganho' THEN
        v_clean_cpf := NULLIF(regexp_replace(COALESCE(NEW.cpf_cnpj, ''), '\D', '', 'g'), '');
        v_email := NULLIF(lower(trim(NEW.email)), '');

        -- Aproveita no máximo um cadastro existente antes de criar outro
        IF (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'Ganho')
           AND NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE opportunity_id = NEW.id) THEN
            v_client_id := public.pick_client_for_opportunity(NEW);
            UPDATE public.client_portal_users SET opportunity_id = NEW.id WHERE id = v_client_id;
            v_client_id := NULL;
        END IF;

        -- CPF e e-mail são únicos no cadastro (até entre apagados): o que é de outro cliente não é copiado.
        v_cpf_taken := EXISTS (SELECT 1 FROM public.client_portal_users
            WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = v_clean_cpf AND opportunity_id IS DISTINCT FROM NEW.id);
        v_email_taken := EXISTS (SELECT 1 FROM public.client_portal_users
            WHERE email = v_email AND opportunity_id IS DISTINCT FROM NEW.id);
        -- Cliente que compra de novo: o cadastro fica na venda anterior e esta segue sem cadastro próprio.
        v_skip_client := (v_cpf_taken OR (v_email_taken AND v_clean_cpf IS NULL))
            AND NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE opportunity_id = NEW.id);
        IF v_cpf_taken THEN v_clean_cpf := NULL; END IF;
        IF v_email_taken THEN v_email := NULL; END IF;
    END IF;

    -- Caso 1: Novo Ganho (INSERT ou transição para 'Ganho')
    IF (NEW.status = 'Ganho' AND (TG_OP = 'INSERT' OR OLD.status IS NULL OR OLD.status != 'Ganho')) THEN
        v_name := COALESCE(NEW.client_name, NEW.title, 'Cliente');
        v_city := COALESCE(NEW.city, 'Maceió');
        v_revenue := COALESCE(NEW.amount, 0);
        v_kwp := COALESCE(NEW.system_power, 0);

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
        IF NOT v_skip_client THEN
        INSERT INTO public.client_portal_users (
            name, phone, email, cpf, city, state, system_size_kw, contract_value, system_cost,
            notes, opportunity_id, is_active, user_id, created_at, updated_at
        ) VALUES (
            v_name, 
            NULLIF(trim(NEW.phone), ''), 
            v_email,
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
        END IF;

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
                -- Um cliente só pode ter uma obra atual: se ele já tem, esta fica ligada só ao negócio
                CASE WHEN NOT EXISTS (SELECT 1 FROM public.project_tracking
                                      WHERE client_id = v_client_id AND deleted_at IS NULL
                                        AND (is_current OR phase = 'venda_confirmada')) THEN v_client_id END,
                NEW.id, NEW.user_id, 'venda_confirmada',
                'Venda Confirmada & Contrato', NOW(), true,
                'Início da jornada de engenharia e vistoria pós-fechamento.' || CASE WHEN v_skip_client
                    THEN ' CPF ou e-mail já é de outro cadastro (outra venda ou cliente apagado): venda sem cadastro próprio.' ELSE '' END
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
            email = COALESCE(v_email, email),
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

-- Roda no mesmo UPDATE de save_opportunity: sem a mesma regra, recusaria a venda que a função acima aceita.
CREATE OR REPLACE FUNCTION public.sync_opportunity_to_client_portal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_clean_cpf text;
    v_client_id uuid;
    v_email text;
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    v_clean_cpf := regexp_replace(COALESCE(NEW.cpf_cnpj, ''), '\D', '', 'g');

    v_email := NULLIF(lower(trim(NEW.email)), '');

    -- Mesma regra de handle_opportunity_won: CPF ou e-mail de outro cadastro não é copiado
    IF EXISTS (SELECT 1 FROM public.client_portal_users
               WHERE regexp_replace(cpf, '[^0-9]', '', 'g') = v_clean_cpf AND opportunity_id IS DISTINCT FROM NEW.id) THEN
        v_clean_cpf := '';
    END IF;
    IF EXISTS (SELECT 1 FROM public.client_portal_users
               WHERE email = v_email AND opportunity_id IS DISTINCT FROM NEW.id) THEN
        v_email := NULL;
    END IF;

    UPDATE public.client_portal_users
    SET
        cpf = CASE WHEN length(v_clean_cpf) >= 6 THEN v_clean_cpf ELSE cpf END,
        email = COALESCE(v_email, email),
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

-- O gatilho desta função está desligado desde 20261105 e continua assim; corrigida para não ser armadilha se religarem.
CREATE OR REPLACE FUNCTION public.trg_opportunity_convert_to_client()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    -- Só vincula um cadastro existente; quem cria cliente é handle_opportunity_won
    IF NEW.status = 'Ganho' AND (OLD.status IS DISTINCT FROM 'Ganho' OR TG_OP = 'INSERT')
       AND NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE opportunity_id = NEW.id) THEN
        UPDATE public.client_portal_users
        SET opportunity_id = NEW.id, is_active = true
        WHERE id = (SELECT public.pick_client_for_opportunity(NEW));
    END IF;
    RETURN NEW;
END;
$function$;

COMMIT;

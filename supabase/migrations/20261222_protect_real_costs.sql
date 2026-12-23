-- Custos reais (planilha ou digitados) deixam de ser sobrescritos pelas estimativas 45/10/5 do CRM.
-- v_real = existe custo que não é estimativa do próprio trigger, ou pró-labore editado.
-- Definição completa, igual à de produção: ela já diferia da última versionada (20261105).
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

-- A restauração pontual dos custos de um cliente foi feita só em produção: o repositório é público.

-- Pró-labore passa a refletir o financeiro real. Antes: estimativa 45/10/5 sobre opportunities.amount.
UPDATE public.prolabore_settlements s SET
  contract_revenue = f.rec, kit_cost = f.kit, installation_cost = f.inst, signature_cost = f.assin,
  commission_cost = f.com, material_cost = f.resto, tax_rate = CASE WHEN f.imp = 0 THEN 0 ELSE 5 END, updated_at = now()
FROM (
  SELECT opportunity_id,
    sum(amount) FILTER (WHERE type = 'receita') rec,
    sum(amount) FILTER (WHERE description LIKE 'Kit Fotovoltaico%') kit,
    coalesce(sum(amount) FILTER (WHERE category = 'mao_de_obra'), 0) inst,
    coalesce(sum(amount) FILTER (WHERE description LIKE 'Assinatura%'), 0) assin,
    coalesce(sum(amount) FILTER (WHERE category = 'salarios'), 0) com,
    coalesce(sum(amount) FILTER (WHERE category = 'imposto'), 0) imp,
    coalesce(sum(amount) FILTER (WHERE type <> 'receita' AND category NOT IN ('mao_de_obra', 'salarios', 'imposto')
      AND description NOT LIKE 'Kit Fotovoltaico%' AND description NOT LIKE 'Assinatura%'), 0) resto
  FROM public.financial_transactions WHERE deleted_at IS NULL AND opportunity_id IS NOT NULL
  GROUP BY 1 HAVING bool_or(type <> 'receita' AND note LIKE '%[rateio-2026-12-16]%')
) f WHERE f.opportunity_id = s.opportunity_id AND s.deleted_at IS NULL;

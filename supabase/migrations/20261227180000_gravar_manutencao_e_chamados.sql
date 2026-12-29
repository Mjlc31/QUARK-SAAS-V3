-- Manutenção, chamados e alertas não gravavam pelo aplicativo: estes gatilhos liam auth.users com a permissão
-- de quem grava, e o papel authenticated não tem acesso ("permission denied for table users").
-- A leitura sai: a chave estrangeira de user_id já recusa usuário que não existe.
-- As funções continuam sem SECURITY DEFINER, para o cliente do portal não gravar em nome de outro.

CREATE OR REPLACE FUNCTION public.trg_sanitize_maintenance_services()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Cliente do portal que não existe vira nulo, para não quebrar a chave estrangeira.
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE id = NEW.client_id) THEN
    NEW.client_id := NULL;
  END IF;
  IF NEW.user_id IS NULL THEN
    NEW.user_id := COALESCE(auth.uid(), '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_sanitize_support_tickets()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Cliente do portal que não existe vira nulo, para não quebrar a chave estrangeira.
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE id = NEW.client_id) THEN
    NEW.client_id := NULL;
  END IF;
  IF NEW.user_id IS NULL THEN
    NEW.user_id := COALESCE(auth.uid(), '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_sanitize_maintenance_alerts()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.user_id IS NULL THEN
    NEW.user_id := COALESCE(auth.uid(), '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);
  END IF;
  RETURN NEW;
END;
$function$;

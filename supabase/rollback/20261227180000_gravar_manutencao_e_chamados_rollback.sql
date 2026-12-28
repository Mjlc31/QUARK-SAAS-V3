-- Volta às funções de antes (a gravação pelo aplicativo para de funcionar de novo).

CREATE OR REPLACE FUNCTION public.trg_sanitize_maintenance_services()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- If client_id is not present in client_portal_users, nullify to prevent FK error
  IF NEW.client_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE id = NEW.client_id) THEN
      NEW.client_id := NULL;
    END IF;
  END IF;

  -- Ensure valid user_id
  IF NEW.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.user_id) THEN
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
  -- If client_id is not present in client_portal_users, nullify to prevent FK error
  IF NEW.client_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.client_portal_users WHERE id = NEW.client_id) THEN
      NEW.client_id := NULL;
    END IF;
  END IF;

  -- Ensure valid user_id
  IF NEW.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.user_id) THEN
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
  IF NEW.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.user_id) THEN
    NEW.user_id := COALESCE(auth.uid(), '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);
  END IF;

  RETURN NEW;
END;
$function$;

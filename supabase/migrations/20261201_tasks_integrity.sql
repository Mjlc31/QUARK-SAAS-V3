-- Tarefas: o trigger preferia as colunas ao JSON, então concluir uma tarefa (o app grava só `data`)
-- era revertido no UPDATE. Agora, quando `data` muda (ou no INSERT), o JSON manda; senão, as colunas.

CREATE OR REPLACE FUNCTION public.sync_tasks_jsonb()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  data_wins boolean := TG_OP = 'INSERT' OR NEW.data IS DISTINCT FROM OLD.data;
  d jsonb := COALESCE(NEW.data, '{}'::jsonb);
BEGIN
  NEW.user_id := COALESCE(NEW.user_id, auth.uid(), '7dacc88f-9ebd-4710-a1be-0647841db24a'::uuid);

  IF data_wins THEN
    NEW.title    := COALESCE(NULLIF(d->>'title', ''), NEW.title);
    NEW.assignee := COALESCE(NULLIF(d->>'assignee', ''), NEW.assignee);
    NEW.priority := COALESCE(NULLIF(d->>'priority', ''), NEW.priority);
    BEGIN NEW.deadline  := COALESCE(NULLIF(d->>'deadline', '')::date, NEW.deadline); EXCEPTION WHEN OTHERS THEN NULL; END;
    BEGIN NEW.completed := COALESCE((d->>'completed')::boolean, NEW.completed); EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  NEW.data := d || jsonb_build_object(
    'id', NEW.id,
    'title', NEW.title,
    'assignee', NEW.assignee,
    'deadline', NEW.deadline,
    'completed', COALESCE(NEW.completed, false),
    'priority', COALESCE(NEW.priority, 'Medium'),
    'updatedAt', NEW.updated_at
  );
  RETURN NEW;
END;
$function$;

-- XP lia data->>'done', mas o app grava 'completed': XP de tarefa nunca era concedido.
CREATE OR REPLACE FUNCTION public.xp_on_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  lead_id_val uuid;
BEGIN
  IF tg_op = 'DELETE' THEN
    DELETE FROM public.xp_events WHERE ref_id = old.id;
    RETURN old;
  END IF;

  IF (new.data->>'lead_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    lead_id_val := (new.data->>'lead_id')::uuid;
  END IF;

  BEGIN
    IF COALESCE(new.completed, false) AND NOT COALESCE(old.completed, false) AND lead_id_val IS NOT NULL THEN
      PERFORM public.award_xp(new.user_id, 'tarefa', 5, new.id, lead_id_val);
    ELSIF COALESCE(old.completed, false) AND NOT COALESCE(new.completed, false) THEN
      DELETE FROM public.xp_events WHERE ref_id = new.id AND kind = 'tarefa';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN new;
END;
$function$;

DROP TRIGGER IF EXISTS tasks_xp ON public.tasks;
CREATE TRIGGER tasks_xp AFTER DELETE OR UPDATE OF data, completed ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.xp_on_task();

-- Repara linhas em que o JSON (o que a tela mostra) diverge da coluna, sem XP retroativo.
ALTER TABLE public.tasks DISABLE TRIGGER tasks_xp;
UPDATE public.tasks SET completed = (data->>'completed')::boolean
WHERE data ? 'completed' AND completed IS DISTINCT FROM (data->>'completed')::boolean;
ALTER TABLE public.tasks ENABLE TRIGGER tasks_xp;

-- TRUNCATE ignora RLS: ninguém fora do service role precisa dele.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT DISTINCT table_name FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND privilege_type = 'TRUNCATE' AND grantee IN ('anon', 'authenticated')
  LOOP
    EXECUTE format('REVOKE TRUNCATE ON public.%I FROM anon, authenticated', t);
  END LOOP;
END $$;

/*
-- ROLLBACK:
-- Restaurar sync_tasks_jsonb() e xp_on_task() a partir do snapshot pg_get_functiondef pré-aplicação.
-- Caso necessário restaurar TRUNCATE: GRANT TRUNCATE ON public.<tabela> TO authenticated;
*/

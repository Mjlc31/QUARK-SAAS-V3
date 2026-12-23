-- #40: nos buckets media e social-media, listar, enviar, alterar e apagar é só da equipe.
-- Os dois continuam públicos: links já publicados seguem abrindo (não passam por estas regras).
-- Publicar ANTES o código da parte 1 (envio com a sessão do usuário).
BEGIN;

-- Sai toda regra antiga cuja condição é apenas "o bucket é um destes dois".
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'
       AND coalesce(qual, with_check) IN ('(bucket_id = ''media''::text)', '(bucket_id = ''social-media''::text)')
       AND coalesce(with_check, qual) = coalesce(qual, with_check)
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS media_social_team_select ON storage.objects;
DROP POLICY IF EXISTS media_social_team_insert ON storage.objects;
DROP POLICY IF EXISTS media_social_team_update ON storage.objects;
DROP POLICY IF EXISTS media_social_team_delete ON storage.objects;

CREATE POLICY media_social_team_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id IN ('media', 'social-media') AND public.is_team_member());
CREATE POLICY media_social_team_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('media', 'social-media') AND public.is_team_member());
CREATE POLICY media_social_team_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id IN ('media', 'social-media') AND public.is_team_member())
  WITH CHECK (bucket_id IN ('media', 'social-media') AND public.is_team_member());
CREATE POLICY media_social_team_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('media', 'social-media') AND public.is_team_member());

COMMIT;

-- ROLLBACK de emergência (se a equipe não conseguir enviar): libera qualquer usuário logado.
-- A volta exata às regras anteriores fica fora do repositório, com o orquestrador.
-- BEGIN;
-- DROP POLICY IF EXISTS media_social_team_select ON storage.objects;
-- DROP POLICY IF EXISTS media_social_team_insert ON storage.objects;
-- DROP POLICY IF EXISTS media_social_team_update ON storage.objects;
-- DROP POLICY IF EXISTS media_social_team_delete ON storage.objects;
-- CREATE POLICY media_social_team_insert ON storage.objects FOR INSERT TO authenticated
--   WITH CHECK (bucket_id IN ('media', 'social-media'));
-- CREATE POLICY media_social_team_select ON storage.objects FOR SELECT TO authenticated
--   USING (bucket_id IN ('media', 'social-media'));
-- CREATE POLICY media_social_team_update ON storage.objects FOR UPDATE TO authenticated
--   USING (bucket_id IN ('media', 'social-media'));
-- COMMIT;

-- Torna privados os 7 buckets com documentos de clientes e fecha policies permissivas.
-- Revisado por QUARK-03 (CISO) na issue #2 do QUARK-SAAS-V3.
-- Nota: epi-evidence fica fora do escopo desta migration.

-- 1. Atualiza os 7 buckets para privado, limite de 10 MB e MIME types permitidos (sem HTML/executaveis).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('proposals_pdf', 'proposals_pdf', false, 10485760, ARRAY['application/pdf']),
  ('client_portal_docs', 'client_portal_docs', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('crm_docs', 'crm_docs', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv']),
  ('engineering_docs', 'engineering_docs', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/acad', 'image/vnd.dwg', 'image/vnd.dxf']),
  ('attachments', 'attachments', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('whatsapp_media', 'whatsapp_media', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/opus', 'video/mp4']),
  ('support_tickets', 'support_tickets', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'video/mp4'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Remove policies permissivas (public e authenticated amplo, que incluia role client).
DROP POLICY IF EXISTS "Quark Storage Open" ON storage.objects;
DROP POLICY IF EXISTS "Public read for portal, tickets and attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can access attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can access new buckets" ON storage.objects;

-- 3. Recria policies apenas para buckets publicos de assets/midia operacional (escrita restrita a equipe).
DROP POLICY IF EXISTS "public_assets_select" ON storage.objects;
CREATE POLICY "public_assets_select"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id IN ('proposal_assets', 'catalog_assets', 'avatars', 'maintenance_photos'));

DROP POLICY IF EXISTS "public_assets_team_insert" ON storage.objects;
CREATE POLICY "public_assets_team_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('proposal_assets', 'catalog_assets', 'avatars', 'maintenance_photos')
    AND public.is_team_member()
  );

DROP POLICY IF EXISTS "public_assets_team_update" ON storage.objects;
CREATE POLICY "public_assets_team_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('proposal_assets', 'catalog_assets', 'avatars', 'maintenance_photos')
    AND public.is_team_member()
  )
  WITH CHECK (
    bucket_id IN ('proposal_assets', 'catalog_assets', 'avatars', 'maintenance_photos')
    AND public.is_team_member()
  );

DROP POLICY IF EXISTS "public_assets_team_delete" ON storage.objects;
CREATE POLICY "public_assets_team_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('proposal_assets', 'catalog_assets', 'avatars', 'maintenance_photos')
    AND public.is_team_member()
  );

-- 4. Policies restritas para os 7 buckets privados (sem UPDATE para evitar sobrescrita; zero anon; zero role client).
DROP POLICY IF EXISTS "private_docs_team_select" ON storage.objects;
CREATE POLICY "private_docs_team_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id IN ('proposals_pdf', 'client_portal_docs', 'crm_docs', 'engineering_docs', 'attachments', 'whatsapp_media', 'support_tickets')
    AND public.is_team_member()
  );

DROP POLICY IF EXISTS "private_docs_team_insert" ON storage.objects;
CREATE POLICY "private_docs_team_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('proposals_pdf', 'client_portal_docs', 'crm_docs', 'engineering_docs', 'attachments', 'whatsapp_media', 'support_tickets')
    AND public.is_team_member()
  );

DROP POLICY IF EXISTS "private_docs_admin_delete" ON storage.objects;
CREATE POLICY "private_docs_admin_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('proposals_pdf', 'client_portal_docs', 'crm_docs', 'engineering_docs', 'attachments', 'whatsapp_media', 'support_tickets')
    AND public.is_admin()
  );

/*
-- ROLLBACK:
DROP POLICY IF EXISTS "private_docs_team_select" ON storage.objects;
DROP POLICY IF EXISTS "private_docs_team_insert" ON storage.objects;
DROP POLICY IF EXISTS "private_docs_admin_delete" ON storage.objects;
DROP POLICY IF EXISTS "public_assets_select" ON storage.objects;
DROP POLICY IF EXISTS "public_assets_team_insert" ON storage.objects;
DROP POLICY IF EXISTS "public_assets_team_update" ON storage.objects;
DROP POLICY IF EXISTS "public_assets_team_delete" ON storage.objects;

UPDATE storage.buckets
SET public = true, file_size_limit = NULL, allowed_mime_types = NULL
WHERE id IN ('proposals_pdf', 'client_portal_docs', 'crm_docs', 'engineering_docs', 'attachments', 'whatsapp_media', 'support_tickets');

CREATE POLICY "Quark Storage Open" ON storage.objects FOR ALL TO public
  USING (bucket_id IN ('crm_docs', 'proposal_assets', 'proposals_pdf', 'engineering_docs', 'catalog_assets', 'whatsapp_media', 'avatars'))
  WITH CHECK (bucket_id IN ('crm_docs', 'proposal_assets', 'proposals_pdf', 'engineering_docs', 'catalog_assets', 'whatsapp_media', 'avatars'));

CREATE POLICY "Public read for portal, tickets and attachments" ON storage.objects FOR SELECT TO public
  USING (bucket_id IN ('client_portal_docs', 'support_tickets', 'maintenance_photos', 'attachments'));

CREATE POLICY "Authenticated users can access attachments" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'attachments') WITH CHECK (bucket_id = 'attachments');

CREATE POLICY "Authenticated users can access new buckets" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id IN ('client_portal_docs', 'support_tickets', 'maintenance_photos'))
  WITH CHECK (bucket_id IN ('client_portal_docs', 'support_tickets', 'maintenance_photos'));
*/

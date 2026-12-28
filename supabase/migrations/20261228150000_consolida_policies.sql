-- #49: uma política permissiva por tabela, papel e ação. Quem lê ou grava o quê não muda.
-- Cada política nova é o OU das anteriores que valiam para o mesmo papel e ação (é o que o Postgres já fazia).
-- Políticas "TO public" viram "TO authenticated": sem login as condições delas nunca eram verdadeiras.
-- Gerada a partir das políticas lidas da produção em 28/12. Se houver política que não estava lá, para sem mudar nada.
-- Exceção mantida: os inserts anon de activities só são unidos, não removidos.
BEGIN;

DO $guarda$
DECLARE extra text;
BEGIN
  SELECT string_agg(tablename || '.' || policyname, ', ') INTO extra FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = ANY (ARRAY['activities', 'client_intelligence', 'client_referrals', 'document_signers', 'documents', 'ecommerce_products', 'generated_contracts', 'lead_pipelines', 'lead_tags', 'maintenance_alerts', 'maintenance_services', 'notifications', 'pipelines', 'products', 'profiles', 'project_tracking', 'projects', 'proposal_views', 'quark_points_redemptions', 'quark_points_transactions', 'receipts', 'settings', 'support_tickets', 'tags', 'tasks', 'ticket_messages', 'tool_documents', 'utility_invoices', 'whatsapp_messages', 'xp_events'])
    AND tablename || '.' || policyname <> ALL (ARRAY[
    'activities.activities_anon_insert',
    'activities.activities_anon_insert_only',
    'activities.activities_authenticated_full',
    'activities.activities_select_authenticated',
    'activities.activities_insert_authenticated',
    'activities.activities_update_authenticated',
    'activities.activities_delete_authenticated',
    'client_intelligence.Portal Clients can view their own intelligence',
    'client_intelligence.admin_all_client_intelligence',
    'client_intelligence.client_intelligence_delete',
    'client_intelligence.client_intelligence_insert',
    'client_intelligence.client_intelligence_select',
    'client_intelligence.client_intelligence_update',
    'client_intelligence.quark_team_access_client_intelligence',
    'client_intelligence.client_intelligence_select_authenticated',
    'client_intelligence.client_intelligence_insert_authenticated',
    'client_intelligence.client_intelligence_update_authenticated',
    'client_intelligence.client_intelligence_delete_authenticated',
    'client_referrals.admin_all_client_referrals',
    'client_referrals.client_referrals_access',
    'client_referrals.client_referrals_select_authenticated',
    'client_referrals.client_referrals_insert_authenticated',
    'client_referrals.client_referrals_update_authenticated',
    'client_referrals.client_referrals_delete_authenticated',
    'document_signers.admin_all_document_signers',
    'document_signers.document_signers_auth_all',
    'document_signers.document_signers_team_access',
    'document_signers.document_signers_select_authenticated',
    'document_signers.document_signers_insert_authenticated',
    'document_signers.document_signers_update_authenticated',
    'document_signers.document_signers_delete_authenticated',
    'documents.admin_all_documents',
    'documents.documents_auth_all',
    'documents.documents_team_access',
    'documents.documents_select_authenticated',
    'documents.documents_insert_authenticated',
    'documents.documents_update_authenticated',
    'documents.documents_delete_authenticated',
    'ecommerce_products.admin_all_ecommerce_products',
    'ecommerce_products.ecommerce_products_delete',
    'ecommerce_products.ecommerce_products_insert',
    'ecommerce_products.ecommerce_products_select',
    'ecommerce_products.ecommerce_products_team_access',
    'ecommerce_products.ecommerce_products_update',
    'ecommerce_products.ecommerce_products_select_authenticated',
    'ecommerce_products.ecommerce_products_insert_authenticated',
    'ecommerce_products.ecommerce_products_update_authenticated',
    'ecommerce_products.ecommerce_products_delete_authenticated',
    'generated_contracts.admin_all_generated_contracts',
    'generated_contracts.generated_contracts_team_insert',
    'generated_contracts.generated_contracts_team_select',
    'generated_contracts.generated_contracts_team_update',
    'generated_contracts.generated_contracts_select_authenticated',
    'generated_contracts.generated_contracts_insert_authenticated',
    'generated_contracts.generated_contracts_update_authenticated',
    'generated_contracts.generated_contracts_delete_authenticated',
    'lead_pipelines.admin_all_lead_pipelines',
    'lead_pipelines.lead_pipelines_delete',
    'lead_pipelines.lead_pipelines_insert',
    'lead_pipelines.lead_pipelines_select',
    'lead_pipelines.lead_pipelines_team_access',
    'lead_pipelines.lead_pipelines_update',
    'lead_pipelines.quark_lp_open',
    'lead_pipelines.lead_pipelines_select_authenticated',
    'lead_pipelines.lead_pipelines_insert_authenticated',
    'lead_pipelines.lead_pipelines_update_authenticated',
    'lead_pipelines.lead_pipelines_delete_authenticated',
    'lead_tags.admin_all_lead_tags',
    'lead_tags.lead_tags_delete',
    'lead_tags.lead_tags_insert',
    'lead_tags.lead_tags_select',
    'lead_tags.lead_tags_team_access',
    'lead_tags.lead_tags_update',
    'lead_tags.quark_lt_open',
    'lead_tags.lead_tags_select_authenticated',
    'lead_tags.lead_tags_insert_authenticated',
    'lead_tags.lead_tags_update_authenticated',
    'lead_tags.lead_tags_delete_authenticated',
    'maintenance_alerts.admin_all_maintenance_alerts',
    'maintenance_alerts.maintenance_alerts_delete',
    'maintenance_alerts.maintenance_alerts_insert',
    'maintenance_alerts.maintenance_alerts_select',
    'maintenance_alerts.maintenance_alerts_team_access',
    'maintenance_alerts.maintenance_alerts_update',
    'maintenance_alerts.maintenance_alerts_select_authenticated',
    'maintenance_alerts.maintenance_alerts_insert_authenticated',
    'maintenance_alerts.maintenance_alerts_update_authenticated',
    'maintenance_alerts.maintenance_alerts_delete_authenticated',
    'maintenance_services.admin_all_maintenance_services',
    'maintenance_services.client_maintenance_services_select',
    'maintenance_services.maintenance_services_delete',
    'maintenance_services.maintenance_services_insert',
    'maintenance_services.maintenance_services_select',
    'maintenance_services.maintenance_services_team_access',
    'maintenance_services.maintenance_services_update',
    'maintenance_services.maintenance_services_select_authenticated',
    'maintenance_services.maintenance_services_insert_authenticated',
    'maintenance_services.maintenance_services_update_authenticated',
    'maintenance_services.maintenance_services_delete_authenticated',
    'notifications.admin_all_notifications',
    'notifications.notifications_team_access',
    'notifications.notifications_tenant',
    'notifications.notifications_select_authenticated',
    'notifications.notifications_insert_authenticated',
    'notifications.notifications_update_authenticated',
    'notifications.notifications_delete_authenticated',
    'pipelines.admin_all_pipelines',
    'pipelines.pipelines_delete',
    'pipelines.pipelines_insert',
    'pipelines.pipelines_select',
    'pipelines.pipelines_team_access',
    'pipelines.pipelines_update',
    'pipelines.pipelines_select_authenticated',
    'pipelines.pipelines_insert_authenticated',
    'pipelines.pipelines_update_authenticated',
    'pipelines.pipelines_delete_authenticated',
    'products.admin_all_products',
    'products.products_delete',
    'products.products_insert',
    'products.products_portal_read',
    'products.products_select',
    'products.products_team_access',
    'products.products_update',
    'products.products_select_authenticated',
    'products.products_insert_authenticated',
    'products.products_update_authenticated',
    'products.products_delete_authenticated',
    'profiles.profiles_select',
    'profiles.profiles_team_select',
    'profiles.profiles_update',
    'profiles.profiles_select_authenticated',
    'profiles.profiles_update_authenticated',
    'project_tracking.admin_all_project_tracking',
    'project_tracking.client_project_tracking_select',
    'project_tracking.project_tracking_delete',
    'project_tracking.project_tracking_insert',
    'project_tracking.project_tracking_select',
    'project_tracking.project_tracking_team_access',
    'project_tracking.project_tracking_update',
    'project_tracking.project_tracking_select_authenticated',
    'project_tracking.project_tracking_insert_authenticated',
    'project_tracking.project_tracking_update_authenticated',
    'project_tracking.project_tracking_delete_authenticated',
    'projects.admin_all_projects',
    'projects.projects_delete',
    'projects.projects_insert',
    'projects.projects_select',
    'projects.projects_team_access',
    'projects.projects_update',
    'projects.projects_select_authenticated',
    'projects.projects_insert_authenticated',
    'projects.projects_update_authenticated',
    'projects.projects_delete_authenticated',
    'proposal_views.admin_all_proposal_views',
    'proposal_views.proposal_views_select',
    'proposal_views.proposal_views_team_access',
    'proposal_views.proposal_views_select_authenticated',
    'proposal_views.proposal_views_insert_authenticated',
    'proposal_views.proposal_views_update_authenticated',
    'proposal_views.proposal_views_delete_authenticated',
    'quark_points_redemptions.admin_all_quark_points_redemptions',
    'quark_points_redemptions.quark_points_redemptions_access',
    'quark_points_redemptions.quark_points_redemptions_select_authenticated',
    'quark_points_redemptions.quark_points_redemptions_insert_authenticated',
    'quark_points_redemptions.quark_points_redemptions_update_authenticated',
    'quark_points_redemptions.quark_points_redemptions_delete_authenticated',
    'quark_points_transactions.admin_all_quark_points_transactions',
    'quark_points_transactions.quark_points_transactions_access',
    'quark_points_transactions.quark_points_transactions_select_authenticated',
    'quark_points_transactions.quark_points_transactions_insert_authenticated',
    'quark_points_transactions.quark_points_transactions_update_authenticated',
    'quark_points_transactions.quark_points_transactions_delete_authenticated',
    'receipts.admin_all_receipts',
    'receipts.quark_receipts_auth',
    'receipts.receipts_select_authenticated',
    'receipts.receipts_insert_authenticated',
    'receipts.receipts_update_authenticated',
    'receipts.receipts_delete_authenticated',
    'settings.admin_all_settings',
    'settings.settings_team_all',
    'settings.settings_select_authenticated',
    'settings.settings_insert_authenticated',
    'settings.settings_update_authenticated',
    'settings.settings_delete_authenticated',
    'support_tickets.admin_all_support_tickets',
    'support_tickets.client_support_tickets_insert',
    'support_tickets.client_support_tickets_select',
    'support_tickets.support_tickets_delete',
    'support_tickets.support_tickets_insert',
    'support_tickets.support_tickets_select',
    'support_tickets.support_tickets_team_access',
    'support_tickets.support_tickets_update',
    'support_tickets.support_tickets_select_authenticated',
    'support_tickets.support_tickets_insert_authenticated',
    'support_tickets.support_tickets_update_authenticated',
    'support_tickets.support_tickets_delete_authenticated',
    'tags.admin_all_tags',
    'tags.tags_delete',
    'tags.tags_insert',
    'tags.tags_select',
    'tags.tags_team_access',
    'tags.tags_update',
    'tags.tags_select_authenticated',
    'tags.tags_insert_authenticated',
    'tags.tags_update_authenticated',
    'tags.tags_delete_authenticated',
    'tasks.admin_all_tasks',
    'tasks.tasks_delete',
    'tasks.tasks_insert',
    'tasks.tasks_select',
    'tasks.tasks_team_access',
    'tasks.tasks_update',
    'tasks.tasks_select_authenticated',
    'tasks.tasks_insert_authenticated',
    'tasks.tasks_update_authenticated',
    'tasks.tasks_delete_authenticated',
    'ticket_messages.admin_all_ticket_messages',
    'ticket_messages.client_ticket_messages_insert',
    'ticket_messages.client_ticket_messages_select',
    'ticket_messages.ticket_messages_insert',
    'ticket_messages.ticket_messages_select',
    'ticket_messages.ticket_messages_team_access',
    'ticket_messages.ticket_messages_select_authenticated',
    'ticket_messages.ticket_messages_insert_authenticated',
    'ticket_messages.ticket_messages_update_authenticated',
    'ticket_messages.ticket_messages_delete_authenticated',
    'tool_documents.admin_all_tool_documents',
    'tool_documents.tool_documents_team_access',
    'tool_documents.tool_documents_tenant',
    'tool_documents.tool_documents_select_authenticated',
    'tool_documents.tool_documents_insert_authenticated',
    'tool_documents.tool_documents_update_authenticated',
    'tool_documents.tool_documents_delete_authenticated',
    'utility_invoices.admin_all_utility_invoices',
    'utility_invoices.utility_invoices_delete',
    'utility_invoices.utility_invoices_insert',
    'utility_invoices.utility_invoices_select',
    'utility_invoices.utility_invoices_team_access',
    'utility_invoices.utility_invoices_update',
    'utility_invoices.utility_invoices_select_authenticated',
    'utility_invoices.utility_invoices_insert_authenticated',
    'utility_invoices.utility_invoices_update_authenticated',
    'utility_invoices.utility_invoices_delete_authenticated',
    'whatsapp_messages.admin_all_whatsapp_messages',
    'whatsapp_messages.whatsapp_messages_team_access',
    'whatsapp_messages.wpp_tenant_delete',
    'whatsapp_messages.wpp_tenant_insert',
    'whatsapp_messages.wpp_tenant_select',
    'whatsapp_messages.wpp_tenant_update',
    'whatsapp_messages.whatsapp_messages_select_authenticated',
    'whatsapp_messages.whatsapp_messages_insert_authenticated',
    'whatsapp_messages.whatsapp_messages_update_authenticated',
    'whatsapp_messages.whatsapp_messages_delete_authenticated',
    'xp_events.admin_all_xp_events',
    'xp_events.team_read',
    'xp_events.xp_events_select_authenticated',
    'xp_events.xp_events_insert_authenticated',
    'xp_events.xp_events_update_authenticated',
    'xp_events.xp_events_delete_authenticated']);
  IF extra IS NOT NULL THEN
    RAISE EXCEPTION 'Política fora do inventário (rever a migration): %', extra;
  END IF;
END
$guarda$;

-- activities
DROP POLICY IF EXISTS activities_anon_insert ON public.activities;
DROP POLICY IF EXISTS activities_anon_insert_only ON public.activities;
DROP POLICY IF EXISTS activities_authenticated_full ON public.activities;
DROP POLICY IF EXISTS activities_select_authenticated ON public.activities;
DROP POLICY IF EXISTS activities_insert_authenticated ON public.activities;
DROP POLICY IF EXISTS activities_update_authenticated ON public.activities;
DROP POLICY IF EXISTS activities_delete_authenticated ON public.activities;
CREATE POLICY activities_anon_insert ON public.activities FOR INSERT TO anon
  WITH CHECK (true);
CREATE POLICY activities_select_authenticated ON public.activities FOR SELECT TO authenticated
  USING ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)));
CREATE POLICY activities_insert_authenticated ON public.activities FOR INSERT TO authenticated
  WITH CHECK ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)));
CREATE POLICY activities_update_authenticated ON public.activities FOR UPDATE TO authenticated
  USING ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)))
  WITH CHECK ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)));
CREATE POLICY activities_delete_authenticated ON public.activities FOR DELETE TO authenticated
  USING ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)));

-- client_intelligence
DROP POLICY IF EXISTS "Portal Clients can view their own intelligence" ON public.client_intelligence;
DROP POLICY IF EXISTS admin_all_client_intelligence ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_delete ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_insert ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_select ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_update ON public.client_intelligence;
DROP POLICY IF EXISTS quark_team_access_client_intelligence ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_select_authenticated ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_insert_authenticated ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_update_authenticated ON public.client_intelligence;
DROP POLICY IF EXISTS client_intelligence_delete_authenticated ON public.client_intelligence;
CREATE POLICY client_intelligence_select_authenticated ON public.client_intelligence FOR SELECT TO authenticated
  USING (
    (client_id IN ( SELECT client_portal_users.id
   FROM client_portal_users
  WHERE (client_portal_users.auth_user_id = ( SELECT auth.uid() AS uid))))
    OR (is_admin())
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY client_intelligence_insert_authenticated ON public.client_intelligence FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY client_intelligence_update_authenticated ON public.client_intelligence FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY client_intelligence_delete_authenticated ON public.client_intelligence FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- client_referrals
DROP POLICY IF EXISTS admin_all_client_referrals ON public.client_referrals;
DROP POLICY IF EXISTS client_referrals_access ON public.client_referrals;
DROP POLICY IF EXISTS client_referrals_select_authenticated ON public.client_referrals;
DROP POLICY IF EXISTS client_referrals_insert_authenticated ON public.client_referrals;
DROP POLICY IF EXISTS client_referrals_update_authenticated ON public.client_referrals;
DROP POLICY IF EXISTS client_referrals_delete_authenticated ON public.client_referrals;
CREATE POLICY client_referrals_select_authenticated ON public.client_referrals FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY client_referrals_insert_authenticated ON public.client_referrals FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY client_referrals_update_authenticated ON public.client_referrals FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY client_referrals_delete_authenticated ON public.client_referrals FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));

-- document_signers
DROP POLICY IF EXISTS admin_all_document_signers ON public.document_signers;
DROP POLICY IF EXISTS document_signers_auth_all ON public.document_signers;
DROP POLICY IF EXISTS document_signers_team_access ON public.document_signers;
DROP POLICY IF EXISTS document_signers_select_authenticated ON public.document_signers;
DROP POLICY IF EXISTS document_signers_insert_authenticated ON public.document_signers;
DROP POLICY IF EXISTS document_signers_update_authenticated ON public.document_signers;
DROP POLICY IF EXISTS document_signers_delete_authenticated ON public.document_signers;
CREATE POLICY document_signers_select_authenticated ON public.document_signers FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));
CREATE POLICY document_signers_insert_authenticated ON public.document_signers FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));
CREATE POLICY document_signers_update_authenticated ON public.document_signers FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));
CREATE POLICY document_signers_delete_authenticated ON public.document_signers FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM documents d
  WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));

-- documents
DROP POLICY IF EXISTS admin_all_documents ON public.documents;
DROP POLICY IF EXISTS documents_auth_all ON public.documents;
DROP POLICY IF EXISTS documents_team_access ON public.documents;
DROP POLICY IF EXISTS documents_select_authenticated ON public.documents;
DROP POLICY IF EXISTS documents_insert_authenticated ON public.documents;
DROP POLICY IF EXISTS documents_update_authenticated ON public.documents;
DROP POLICY IF EXISTS documents_delete_authenticated ON public.documents;
CREATE POLICY documents_select_authenticated ON public.documents FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY documents_insert_authenticated ON public.documents FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY documents_update_authenticated ON public.documents FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY documents_delete_authenticated ON public.documents FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- ecommerce_products
DROP POLICY IF EXISTS admin_all_ecommerce_products ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_delete ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_insert ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_select ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_team_access ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_update ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_select_authenticated ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_insert_authenticated ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_update_authenticated ON public.ecommerce_products;
DROP POLICY IF EXISTS ecommerce_products_delete_authenticated ON public.ecommerce_products;
CREATE POLICY ecommerce_products_select_authenticated ON public.ecommerce_products FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY ecommerce_products_insert_authenticated ON public.ecommerce_products FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY ecommerce_products_update_authenticated ON public.ecommerce_products FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY ecommerce_products_delete_authenticated ON public.ecommerce_products FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- generated_contracts
DROP POLICY IF EXISTS admin_all_generated_contracts ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_team_insert ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_team_select ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_team_update ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_select_authenticated ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_insert_authenticated ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_update_authenticated ON public.generated_contracts;
DROP POLICY IF EXISTS generated_contracts_delete_authenticated ON public.generated_contracts;
CREATE POLICY generated_contracts_select_authenticated ON public.generated_contracts FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY generated_contracts_insert_authenticated ON public.generated_contracts FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY generated_contracts_update_authenticated ON public.generated_contracts FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY generated_contracts_delete_authenticated ON public.generated_contracts FOR DELETE TO authenticated
  USING (is_admin());

-- lead_pipelines
DROP POLICY IF EXISTS admin_all_lead_pipelines ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_delete ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_insert ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_select ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_team_access ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_update ON public.lead_pipelines;
DROP POLICY IF EXISTS quark_lp_open ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_select_authenticated ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_insert_authenticated ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_update_authenticated ON public.lead_pipelines;
DROP POLICY IF EXISTS lead_pipelines_delete_authenticated ON public.lead_pipelines;
CREATE POLICY lead_pipelines_select_authenticated ON public.lead_pipelines FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY lead_pipelines_insert_authenticated ON public.lead_pipelines FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY lead_pipelines_update_authenticated ON public.lead_pipelines FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY lead_pipelines_delete_authenticated ON public.lead_pipelines FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- lead_tags
DROP POLICY IF EXISTS admin_all_lead_tags ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_delete ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_insert ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_select ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_team_access ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_update ON public.lead_tags;
DROP POLICY IF EXISTS quark_lt_open ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_select_authenticated ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_insert_authenticated ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_update_authenticated ON public.lead_tags;
DROP POLICY IF EXISTS lead_tags_delete_authenticated ON public.lead_tags;
CREATE POLICY lead_tags_select_authenticated ON public.lead_tags FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY lead_tags_insert_authenticated ON public.lead_tags FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY lead_tags_update_authenticated ON public.lead_tags FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY lead_tags_delete_authenticated ON public.lead_tags FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- maintenance_alerts
DROP POLICY IF EXISTS admin_all_maintenance_alerts ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_delete ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_insert ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_select ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_team_access ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_update ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_select_authenticated ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_insert_authenticated ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_update_authenticated ON public.maintenance_alerts;
DROP POLICY IF EXISTS maintenance_alerts_delete_authenticated ON public.maintenance_alerts;
CREATE POLICY maintenance_alerts_select_authenticated ON public.maintenance_alerts FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY maintenance_alerts_insert_authenticated ON public.maintenance_alerts FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY maintenance_alerts_update_authenticated ON public.maintenance_alerts FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY maintenance_alerts_delete_authenticated ON public.maintenance_alerts FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- maintenance_services
DROP POLICY IF EXISTS admin_all_maintenance_services ON public.maintenance_services;
DROP POLICY IF EXISTS client_maintenance_services_select ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_delete ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_insert ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_select ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_team_access ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_update ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_select_authenticated ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_insert_authenticated ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_update_authenticated ON public.maintenance_services;
DROP POLICY IF EXISTS maintenance_services_delete_authenticated ON public.maintenance_services;
CREATE POLICY maintenance_services_select_authenticated ON public.maintenance_services FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (client_id = get_client_profile_id())
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY maintenance_services_insert_authenticated ON public.maintenance_services FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY maintenance_services_update_authenticated ON public.maintenance_services FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY maintenance_services_delete_authenticated ON public.maintenance_services FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- notifications
DROP POLICY IF EXISTS admin_all_notifications ON public.notifications;
DROP POLICY IF EXISTS notifications_team_access ON public.notifications;
DROP POLICY IF EXISTS notifications_tenant ON public.notifications;
DROP POLICY IF EXISTS notifications_select_authenticated ON public.notifications;
DROP POLICY IF EXISTS notifications_insert_authenticated ON public.notifications;
DROP POLICY IF EXISTS notifications_update_authenticated ON public.notifications;
DROP POLICY IF EXISTS notifications_delete_authenticated ON public.notifications;
CREATE POLICY notifications_select_authenticated ON public.notifications FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY notifications_insert_authenticated ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY notifications_update_authenticated ON public.notifications FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY notifications_delete_authenticated ON public.notifications FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));

-- pipelines
DROP POLICY IF EXISTS admin_all_pipelines ON public.pipelines;
DROP POLICY IF EXISTS pipelines_delete ON public.pipelines;
DROP POLICY IF EXISTS pipelines_insert ON public.pipelines;
DROP POLICY IF EXISTS pipelines_select ON public.pipelines;
DROP POLICY IF EXISTS pipelines_team_access ON public.pipelines;
DROP POLICY IF EXISTS pipelines_update ON public.pipelines;
DROP POLICY IF EXISTS pipelines_select_authenticated ON public.pipelines;
DROP POLICY IF EXISTS pipelines_insert_authenticated ON public.pipelines;
DROP POLICY IF EXISTS pipelines_update_authenticated ON public.pipelines;
DROP POLICY IF EXISTS pipelines_delete_authenticated ON public.pipelines;
CREATE POLICY pipelines_select_authenticated ON public.pipelines FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY pipelines_insert_authenticated ON public.pipelines FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY pipelines_update_authenticated ON public.pipelines FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY pipelines_delete_authenticated ON public.pipelines FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- products
DROP POLICY IF EXISTS admin_all_products ON public.products;
DROP POLICY IF EXISTS products_delete ON public.products;
DROP POLICY IF EXISTS products_insert ON public.products;
DROP POLICY IF EXISTS products_portal_read ON public.products;
DROP POLICY IF EXISTS products_select ON public.products;
DROP POLICY IF EXISTS products_team_access ON public.products;
DROP POLICY IF EXISTS products_update ON public.products;
DROP POLICY IF EXISTS products_select_authenticated ON public.products;
DROP POLICY IF EXISTS products_insert_authenticated ON public.products;
DROP POLICY IF EXISTS products_update_authenticated ON public.products;
DROP POLICY IF EXISTS products_delete_authenticated ON public.products;
CREATE POLICY products_select_authenticated ON public.products FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (deleted_at IS NULL)
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY products_insert_authenticated ON public.products FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY products_update_authenticated ON public.products FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY products_delete_authenticated ON public.products FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
DROP POLICY IF EXISTS profiles_team_select ON public.profiles;
DROP POLICY IF EXISTS profiles_update ON public.profiles;
DROP POLICY IF EXISTS profiles_select_authenticated ON public.profiles;
DROP POLICY IF EXISTS profiles_update_authenticated ON public.profiles;
CREATE POLICY profiles_select_authenticated ON public.profiles FOR SELECT TO authenticated
  USING (
    (( SELECT auth.uid() AS uid) = id)
    OR (is_team_member()));
CREATE POLICY profiles_update_authenticated ON public.profiles FOR UPDATE TO authenticated
  USING ((( SELECT auth.uid() AS uid) = id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = id));

-- project_tracking
DROP POLICY IF EXISTS admin_all_project_tracking ON public.project_tracking;
DROP POLICY IF EXISTS client_project_tracking_select ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_delete ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_insert ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_select ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_team_access ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_update ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_select_authenticated ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_insert_authenticated ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_update_authenticated ON public.project_tracking;
DROP POLICY IF EXISTS project_tracking_delete_authenticated ON public.project_tracking;
CREATE POLICY project_tracking_select_authenticated ON public.project_tracking FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (client_id = get_client_profile_id())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY project_tracking_insert_authenticated ON public.project_tracking FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY project_tracking_update_authenticated ON public.project_tracking FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY project_tracking_delete_authenticated ON public.project_tracking FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- projects
DROP POLICY IF EXISTS admin_all_projects ON public.projects;
DROP POLICY IF EXISTS projects_delete ON public.projects;
DROP POLICY IF EXISTS projects_insert ON public.projects;
DROP POLICY IF EXISTS projects_select ON public.projects;
DROP POLICY IF EXISTS projects_team_access ON public.projects;
DROP POLICY IF EXISTS projects_update ON public.projects;
DROP POLICY IF EXISTS projects_select_authenticated ON public.projects;
DROP POLICY IF EXISTS projects_insert_authenticated ON public.projects;
DROP POLICY IF EXISTS projects_update_authenticated ON public.projects;
DROP POLICY IF EXISTS projects_delete_authenticated ON public.projects;
CREATE POLICY projects_select_authenticated ON public.projects FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY projects_insert_authenticated ON public.projects FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY projects_update_authenticated ON public.projects FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY projects_delete_authenticated ON public.projects FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- proposal_views
DROP POLICY IF EXISTS admin_all_proposal_views ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_select ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_team_access ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_select_authenticated ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_insert_authenticated ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_update_authenticated ON public.proposal_views;
DROP POLICY IF EXISTS proposal_views_delete_authenticated ON public.proposal_views;
CREATE POLICY proposal_views_select_authenticated ON public.proposal_views FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (proposal_id IN ( SELECT proposals.id
   FROM proposals
  WHERE (proposals.user_id = ( SELECT auth.uid() AS uid))))
    OR (is_team_member()));
CREATE POLICY proposal_views_insert_authenticated ON public.proposal_views FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY proposal_views_update_authenticated ON public.proposal_views FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY proposal_views_delete_authenticated ON public.proposal_views FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));

-- quark_points_redemptions
DROP POLICY IF EXISTS admin_all_quark_points_redemptions ON public.quark_points_redemptions;
DROP POLICY IF EXISTS quark_points_redemptions_access ON public.quark_points_redemptions;
DROP POLICY IF EXISTS quark_points_redemptions_select_authenticated ON public.quark_points_redemptions;
DROP POLICY IF EXISTS quark_points_redemptions_insert_authenticated ON public.quark_points_redemptions;
DROP POLICY IF EXISTS quark_points_redemptions_update_authenticated ON public.quark_points_redemptions;
DROP POLICY IF EXISTS quark_points_redemptions_delete_authenticated ON public.quark_points_redemptions;
CREATE POLICY quark_points_redemptions_select_authenticated ON public.quark_points_redemptions FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_redemptions_insert_authenticated ON public.quark_points_redemptions FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_redemptions_update_authenticated ON public.quark_points_redemptions FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_redemptions_delete_authenticated ON public.quark_points_redemptions FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));

-- quark_points_transactions
DROP POLICY IF EXISTS admin_all_quark_points_transactions ON public.quark_points_transactions;
DROP POLICY IF EXISTS quark_points_transactions_access ON public.quark_points_transactions;
DROP POLICY IF EXISTS quark_points_transactions_select_authenticated ON public.quark_points_transactions;
DROP POLICY IF EXISTS quark_points_transactions_insert_authenticated ON public.quark_points_transactions;
DROP POLICY IF EXISTS quark_points_transactions_update_authenticated ON public.quark_points_transactions;
DROP POLICY IF EXISTS quark_points_transactions_delete_authenticated ON public.quark_points_transactions;
CREATE POLICY quark_points_transactions_select_authenticated ON public.quark_points_transactions FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_transactions_insert_authenticated ON public.quark_points_transactions FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_transactions_update_authenticated ON public.quark_points_transactions FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
  WITH CHECK (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
CREATE POLICY quark_points_transactions_delete_authenticated ON public.quark_points_transactions FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
   FROM client_portal_users cpu
  WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));

-- receipts
DROP POLICY IF EXISTS admin_all_receipts ON public.receipts;
DROP POLICY IF EXISTS quark_receipts_auth ON public.receipts;
DROP POLICY IF EXISTS receipts_select_authenticated ON public.receipts;
DROP POLICY IF EXISTS receipts_insert_authenticated ON public.receipts;
DROP POLICY IF EXISTS receipts_update_authenticated ON public.receipts;
DROP POLICY IF EXISTS receipts_delete_authenticated ON public.receipts;
CREATE POLICY receipts_select_authenticated ON public.receipts FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY receipts_insert_authenticated ON public.receipts FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY receipts_update_authenticated ON public.receipts FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY receipts_delete_authenticated ON public.receipts FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));

-- settings
DROP POLICY IF EXISTS admin_all_settings ON public.settings;
DROP POLICY IF EXISTS settings_team_all ON public.settings;
DROP POLICY IF EXISTS settings_select_authenticated ON public.settings;
DROP POLICY IF EXISTS settings_insert_authenticated ON public.settings;
DROP POLICY IF EXISTS settings_update_authenticated ON public.settings;
DROP POLICY IF EXISTS settings_delete_authenticated ON public.settings;
CREATE POLICY settings_select_authenticated ON public.settings FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY settings_insert_authenticated ON public.settings FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY settings_update_authenticated ON public.settings FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY settings_delete_authenticated ON public.settings FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));

-- support_tickets
DROP POLICY IF EXISTS admin_all_support_tickets ON public.support_tickets;
DROP POLICY IF EXISTS client_support_tickets_insert ON public.support_tickets;
DROP POLICY IF EXISTS client_support_tickets_select ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_delete ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_insert ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_team_access ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_update ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_select_authenticated ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_insert_authenticated ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_update_authenticated ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_delete_authenticated ON public.support_tickets;
CREATE POLICY support_tickets_select_authenticated ON public.support_tickets FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (client_id = get_client_profile_id())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY support_tickets_insert_authenticated ON public.support_tickets FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (client_id = get_client_profile_id())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY support_tickets_update_authenticated ON public.support_tickets FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY support_tickets_delete_authenticated ON public.support_tickets FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- tags
DROP POLICY IF EXISTS admin_all_tags ON public.tags;
DROP POLICY IF EXISTS tags_delete ON public.tags;
DROP POLICY IF EXISTS tags_insert ON public.tags;
DROP POLICY IF EXISTS tags_select ON public.tags;
DROP POLICY IF EXISTS tags_team_access ON public.tags;
DROP POLICY IF EXISTS tags_update ON public.tags;
DROP POLICY IF EXISTS tags_select_authenticated ON public.tags;
DROP POLICY IF EXISTS tags_insert_authenticated ON public.tags;
DROP POLICY IF EXISTS tags_update_authenticated ON public.tags;
DROP POLICY IF EXISTS tags_delete_authenticated ON public.tags;
CREATE POLICY tags_select_authenticated ON public.tags FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY tags_insert_authenticated ON public.tags FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY tags_update_authenticated ON public.tags FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY tags_delete_authenticated ON public.tags FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- tasks
DROP POLICY IF EXISTS admin_all_tasks ON public.tasks;
DROP POLICY IF EXISTS tasks_delete ON public.tasks;
DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_team_access ON public.tasks;
DROP POLICY IF EXISTS tasks_update ON public.tasks;
DROP POLICY IF EXISTS tasks_select_authenticated ON public.tasks;
DROP POLICY IF EXISTS tasks_insert_authenticated ON public.tasks;
DROP POLICY IF EXISTS tasks_update_authenticated ON public.tasks;
DROP POLICY IF EXISTS tasks_delete_authenticated ON public.tasks;
CREATE POLICY tasks_select_authenticated ON public.tasks FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR ((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL))
    OR (is_team_member()));
CREATE POLICY tasks_insert_authenticated ON public.tasks FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY tasks_update_authenticated ON public.tasks FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY tasks_delete_authenticated ON public.tasks FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- ticket_messages
DROP POLICY IF EXISTS admin_all_ticket_messages ON public.ticket_messages;
DROP POLICY IF EXISTS client_ticket_messages_insert ON public.ticket_messages;
DROP POLICY IF EXISTS client_ticket_messages_select ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_insert ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_select ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_team_access ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_select_authenticated ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_insert_authenticated ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_update_authenticated ON public.ticket_messages;
DROP POLICY IF EXISTS ticket_messages_delete_authenticated ON public.ticket_messages;
CREATE POLICY ticket_messages_select_authenticated ON public.ticket_messages FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_messages.ticket_id) AND (t.client_id = get_client_profile_id()))))
    OR (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_messages.ticket_id) AND (t.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));
CREATE POLICY ticket_messages_insert_authenticated ON public.ticket_messages FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_messages.ticket_id) AND (t.client_id = get_client_profile_id()))))
    OR (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = ticket_messages.ticket_id) AND (t.user_id = ( SELECT auth.uid() AS uid)))))
    OR (is_team_member()));
CREATE POLICY ticket_messages_update_authenticated ON public.ticket_messages FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()))
  WITH CHECK (
    (is_admin())
    OR (is_team_member()));
CREATE POLICY ticket_messages_delete_authenticated ON public.ticket_messages FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member()));

-- tool_documents
DROP POLICY IF EXISTS admin_all_tool_documents ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_team_access ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_tenant ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_select_authenticated ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_insert_authenticated ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_update_authenticated ON public.tool_documents;
DROP POLICY IF EXISTS tool_documents_delete_authenticated ON public.tool_documents;
CREATE POLICY tool_documents_select_authenticated ON public.tool_documents FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY tool_documents_insert_authenticated ON public.tool_documents FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY tool_documents_update_authenticated ON public.tool_documents FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY tool_documents_delete_authenticated ON public.tool_documents FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));

-- utility_invoices
DROP POLICY IF EXISTS admin_all_utility_invoices ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_delete ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_insert ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_select ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_team_access ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_update ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_select_authenticated ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_insert_authenticated ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_update_authenticated ON public.utility_invoices;
DROP POLICY IF EXISTS utility_invoices_delete_authenticated ON public.utility_invoices;
CREATE POLICY utility_invoices_select_authenticated ON public.utility_invoices FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY utility_invoices_insert_authenticated ON public.utility_invoices FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));
CREATE POLICY utility_invoices_update_authenticated ON public.utility_invoices FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY utility_invoices_delete_authenticated ON public.utility_invoices FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (( SELECT auth.uid() AS uid) = user_id)
    OR (is_team_member()));

-- whatsapp_messages
DROP POLICY IF EXISTS admin_all_whatsapp_messages ON public.whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_team_access ON public.whatsapp_messages;
DROP POLICY IF EXISTS wpp_tenant_delete ON public.whatsapp_messages;
DROP POLICY IF EXISTS wpp_tenant_insert ON public.whatsapp_messages;
DROP POLICY IF EXISTS wpp_tenant_select ON public.whatsapp_messages;
DROP POLICY IF EXISTS wpp_tenant_update ON public.whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_select_authenticated ON public.whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_insert_authenticated ON public.whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_update_authenticated ON public.whatsapp_messages;
DROP POLICY IF EXISTS whatsapp_messages_delete_authenticated ON public.whatsapp_messages;
CREATE POLICY whatsapp_messages_select_authenticated ON public.whatsapp_messages FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY whatsapp_messages_insert_authenticated ON public.whatsapp_messages FOR INSERT TO authenticated
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY whatsapp_messages_update_authenticated ON public.whatsapp_messages FOR UPDATE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY whatsapp_messages_delete_authenticated ON public.whatsapp_messages FOR DELETE TO authenticated
  USING (
    (is_admin())
    OR (is_team_member())
    OR (( SELECT auth.uid() AS uid) = user_id));

-- xp_events
DROP POLICY IF EXISTS admin_all_xp_events ON public.xp_events;
DROP POLICY IF EXISTS team_read ON public.xp_events;
DROP POLICY IF EXISTS xp_events_select_authenticated ON public.xp_events;
DROP POLICY IF EXISTS xp_events_insert_authenticated ON public.xp_events;
DROP POLICY IF EXISTS xp_events_update_authenticated ON public.xp_events;
DROP POLICY IF EXISTS xp_events_delete_authenticated ON public.xp_events;
CREATE POLICY xp_events_select_authenticated ON public.xp_events FOR SELECT TO authenticated
  USING (
    (is_admin())
    OR (is_member()));
CREATE POLICY xp_events_insert_authenticated ON public.xp_events FOR INSERT TO authenticated
  WITH CHECK (is_admin());
CREATE POLICY xp_events_update_authenticated ON public.xp_events FOR UPDATE TO authenticated
  USING (is_admin())
  WITH CHECK (is_admin());
CREATE POLICY xp_events_delete_authenticated ON public.xp_events FOR DELETE TO authenticated
  USING (is_admin());

COMMIT;

-- ROLLBACK (rodar o bloco abaixo sem os "-- "):
-- BEGIN;
-- DROP POLICY IF EXISTS activities_anon_insert ON public.activities;
-- DROP POLICY IF EXISTS activities_select_authenticated ON public.activities;
-- DROP POLICY IF EXISTS activities_insert_authenticated ON public.activities;
-- DROP POLICY IF EXISTS activities_update_authenticated ON public.activities;
-- DROP POLICY IF EXISTS activities_delete_authenticated ON public.activities;
-- DROP POLICY IF EXISTS activities_anon_insert ON public.activities;
-- DROP POLICY IF EXISTS activities_anon_insert_only ON public.activities;
-- DROP POLICY IF EXISTS activities_authenticated_full ON public.activities;
-- CREATE POLICY activities_anon_insert ON public.activities FOR INSERT TO anon
--   WITH CHECK (true);
-- CREATE POLICY activities_anon_insert_only ON public.activities FOR INSERT TO anon
--   WITH CHECK (true);
-- CREATE POLICY activities_authenticated_full ON public.activities FOR ALL TO authenticated
--   USING ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)))
--   WITH CHECK ((is_team_member() OR is_admin() OR (( SELECT auth.uid() AS uid) = created_by)));
-- DROP POLICY IF EXISTS client_intelligence_select_authenticated ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_insert_authenticated ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_update_authenticated ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_delete_authenticated ON public.client_intelligence;
-- DROP POLICY IF EXISTS "Portal Clients can view their own intelligence" ON public.client_intelligence;
-- DROP POLICY IF EXISTS admin_all_client_intelligence ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_delete ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_insert ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_select ON public.client_intelligence;
-- DROP POLICY IF EXISTS client_intelligence_update ON public.client_intelligence;
-- DROP POLICY IF EXISTS quark_team_access_client_intelligence ON public.client_intelligence;
-- CREATE POLICY "Portal Clients can view their own intelligence" ON public.client_intelligence FOR SELECT TO public
--   USING ((client_id IN ( SELECT client_portal_users.id
--    FROM client_portal_users
--   WHERE (client_portal_users.auth_user_id = ( SELECT auth.uid() AS uid)))));
-- CREATE POLICY admin_all_client_intelligence ON public.client_intelligence FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_intelligence_delete ON public.client_intelligence FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY client_intelligence_insert ON public.client_intelligence FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY client_intelligence_select ON public.client_intelligence FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY client_intelligence_update ON public.client_intelligence FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY quark_team_access_client_intelligence ON public.client_intelligence FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS client_referrals_select_authenticated ON public.client_referrals;
-- DROP POLICY IF EXISTS client_referrals_insert_authenticated ON public.client_referrals;
-- DROP POLICY IF EXISTS client_referrals_update_authenticated ON public.client_referrals;
-- DROP POLICY IF EXISTS client_referrals_delete_authenticated ON public.client_referrals;
-- DROP POLICY IF EXISTS admin_all_client_referrals ON public.client_referrals;
-- DROP POLICY IF EXISTS client_referrals_access ON public.client_referrals;
-- CREATE POLICY admin_all_client_referrals ON public.client_referrals FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_referrals_access ON public.client_referrals FOR ALL TO public
--   USING (((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
--   WITH CHECK (((( SELECT auth.role() AS role) = 'service_role'::text) OR (( SELECT auth.uid() AS uid) = user_id) OR (referrer_client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
-- DROP POLICY IF EXISTS document_signers_select_authenticated ON public.document_signers;
-- DROP POLICY IF EXISTS document_signers_insert_authenticated ON public.document_signers;
-- DROP POLICY IF EXISTS document_signers_update_authenticated ON public.document_signers;
-- DROP POLICY IF EXISTS document_signers_delete_authenticated ON public.document_signers;
-- DROP POLICY IF EXISTS admin_all_document_signers ON public.document_signers;
-- DROP POLICY IF EXISTS document_signers_auth_all ON public.document_signers;
-- DROP POLICY IF EXISTS document_signers_team_access ON public.document_signers;
-- CREATE POLICY admin_all_document_signers ON public.document_signers FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY document_signers_auth_all ON public.document_signers FOR ALL TO authenticated
--   USING ((EXISTS ( SELECT 1
--    FROM documents d
--   WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid))))))
--   WITH CHECK ((EXISTS ( SELECT 1
--    FROM documents d
--   WHERE ((d.id = document_signers.document_id) AND (d.user_id = ( SELECT auth.uid() AS uid))))));
-- CREATE POLICY document_signers_team_access ON public.document_signers FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS documents_select_authenticated ON public.documents;
-- DROP POLICY IF EXISTS documents_insert_authenticated ON public.documents;
-- DROP POLICY IF EXISTS documents_update_authenticated ON public.documents;
-- DROP POLICY IF EXISTS documents_delete_authenticated ON public.documents;
-- DROP POLICY IF EXISTS admin_all_documents ON public.documents;
-- DROP POLICY IF EXISTS documents_auth_all ON public.documents;
-- DROP POLICY IF EXISTS documents_team_access ON public.documents;
-- CREATE POLICY admin_all_documents ON public.documents FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY documents_auth_all ON public.documents FOR ALL TO authenticated
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY documents_team_access ON public.documents FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS ecommerce_products_select_authenticated ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_insert_authenticated ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_update_authenticated ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_delete_authenticated ON public.ecommerce_products;
-- DROP POLICY IF EXISTS admin_all_ecommerce_products ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_delete ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_insert ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_select ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_team_access ON public.ecommerce_products;
-- DROP POLICY IF EXISTS ecommerce_products_update ON public.ecommerce_products;
-- CREATE POLICY admin_all_ecommerce_products ON public.ecommerce_products FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY ecommerce_products_delete ON public.ecommerce_products FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY ecommerce_products_insert ON public.ecommerce_products FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY ecommerce_products_select ON public.ecommerce_products FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY ecommerce_products_team_access ON public.ecommerce_products FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY ecommerce_products_update ON public.ecommerce_products FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS generated_contracts_select_authenticated ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_insert_authenticated ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_update_authenticated ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_delete_authenticated ON public.generated_contracts;
-- DROP POLICY IF EXISTS admin_all_generated_contracts ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_team_insert ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_team_select ON public.generated_contracts;
-- DROP POLICY IF EXISTS generated_contracts_team_update ON public.generated_contracts;
-- CREATE POLICY admin_all_generated_contracts ON public.generated_contracts FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY generated_contracts_team_insert ON public.generated_contracts FOR INSERT TO authenticated
--   WITH CHECK (is_team_member());
-- CREATE POLICY generated_contracts_team_select ON public.generated_contracts FOR SELECT TO authenticated
--   USING (is_team_member());
-- CREATE POLICY generated_contracts_team_update ON public.generated_contracts FOR UPDATE TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS lead_pipelines_select_authenticated ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_insert_authenticated ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_update_authenticated ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_delete_authenticated ON public.lead_pipelines;
-- DROP POLICY IF EXISTS admin_all_lead_pipelines ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_delete ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_insert ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_select ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_team_access ON public.lead_pipelines;
-- DROP POLICY IF EXISTS lead_pipelines_update ON public.lead_pipelines;
-- DROP POLICY IF EXISTS quark_lp_open ON public.lead_pipelines;
-- CREATE POLICY admin_all_lead_pipelines ON public.lead_pipelines FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY lead_pipelines_delete ON public.lead_pipelines FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_pipelines_insert ON public.lead_pipelines FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_pipelines_select ON public.lead_pipelines FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_pipelines_team_access ON public.lead_pipelines FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY lead_pipelines_update ON public.lead_pipelines FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY quark_lp_open ON public.lead_pipelines FOR ALL TO authenticated
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS lead_tags_select_authenticated ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_insert_authenticated ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_update_authenticated ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_delete_authenticated ON public.lead_tags;
-- DROP POLICY IF EXISTS admin_all_lead_tags ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_delete ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_insert ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_select ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_team_access ON public.lead_tags;
-- DROP POLICY IF EXISTS lead_tags_update ON public.lead_tags;
-- DROP POLICY IF EXISTS quark_lt_open ON public.lead_tags;
-- CREATE POLICY admin_all_lead_tags ON public.lead_tags FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY lead_tags_delete ON public.lead_tags FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_tags_insert ON public.lead_tags FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_tags_select ON public.lead_tags FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY lead_tags_team_access ON public.lead_tags FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY lead_tags_update ON public.lead_tags FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY quark_lt_open ON public.lead_tags FOR ALL TO authenticated
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS maintenance_alerts_select_authenticated ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_insert_authenticated ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_update_authenticated ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_delete_authenticated ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS admin_all_maintenance_alerts ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_delete ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_insert ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_select ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_team_access ON public.maintenance_alerts;
-- DROP POLICY IF EXISTS maintenance_alerts_update ON public.maintenance_alerts;
-- CREATE POLICY admin_all_maintenance_alerts ON public.maintenance_alerts FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY maintenance_alerts_delete ON public.maintenance_alerts FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY maintenance_alerts_insert ON public.maintenance_alerts FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY maintenance_alerts_select ON public.maintenance_alerts FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY maintenance_alerts_team_access ON public.maintenance_alerts FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY maintenance_alerts_update ON public.maintenance_alerts FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS maintenance_services_select_authenticated ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_insert_authenticated ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_update_authenticated ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_delete_authenticated ON public.maintenance_services;
-- DROP POLICY IF EXISTS admin_all_maintenance_services ON public.maintenance_services;
-- DROP POLICY IF EXISTS client_maintenance_services_select ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_delete ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_insert ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_select ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_team_access ON public.maintenance_services;
-- DROP POLICY IF EXISTS maintenance_services_update ON public.maintenance_services;
-- CREATE POLICY admin_all_maintenance_services ON public.maintenance_services FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_maintenance_services_select ON public.maintenance_services FOR SELECT TO public
--   USING ((client_id = get_client_profile_id()));
-- CREATE POLICY maintenance_services_delete ON public.maintenance_services FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY maintenance_services_insert ON public.maintenance_services FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY maintenance_services_select ON public.maintenance_services FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY maintenance_services_team_access ON public.maintenance_services FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY maintenance_services_update ON public.maintenance_services FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS notifications_select_authenticated ON public.notifications;
-- DROP POLICY IF EXISTS notifications_insert_authenticated ON public.notifications;
-- DROP POLICY IF EXISTS notifications_update_authenticated ON public.notifications;
-- DROP POLICY IF EXISTS notifications_delete_authenticated ON public.notifications;
-- DROP POLICY IF EXISTS admin_all_notifications ON public.notifications;
-- DROP POLICY IF EXISTS notifications_team_access ON public.notifications;
-- DROP POLICY IF EXISTS notifications_tenant ON public.notifications;
-- CREATE POLICY admin_all_notifications ON public.notifications FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY notifications_team_access ON public.notifications FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY notifications_tenant ON public.notifications FOR ALL TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS pipelines_select_authenticated ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_insert_authenticated ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_update_authenticated ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_delete_authenticated ON public.pipelines;
-- DROP POLICY IF EXISTS admin_all_pipelines ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_delete ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_insert ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_select ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_team_access ON public.pipelines;
-- DROP POLICY IF EXISTS pipelines_update ON public.pipelines;
-- CREATE POLICY admin_all_pipelines ON public.pipelines FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY pipelines_delete ON public.pipelines FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY pipelines_insert ON public.pipelines FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY pipelines_select ON public.pipelines FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY pipelines_team_access ON public.pipelines FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY pipelines_update ON public.pipelines FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS products_select_authenticated ON public.products;
-- DROP POLICY IF EXISTS products_insert_authenticated ON public.products;
-- DROP POLICY IF EXISTS products_update_authenticated ON public.products;
-- DROP POLICY IF EXISTS products_delete_authenticated ON public.products;
-- DROP POLICY IF EXISTS admin_all_products ON public.products;
-- DROP POLICY IF EXISTS products_delete ON public.products;
-- DROP POLICY IF EXISTS products_insert ON public.products;
-- DROP POLICY IF EXISTS products_portal_read ON public.products;
-- DROP POLICY IF EXISTS products_select ON public.products;
-- DROP POLICY IF EXISTS products_team_access ON public.products;
-- DROP POLICY IF EXISTS products_update ON public.products;
-- CREATE POLICY admin_all_products ON public.products FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY products_delete ON public.products FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY products_insert ON public.products FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY products_portal_read ON public.products FOR SELECT TO authenticated
--   USING ((deleted_at IS NULL));
-- CREATE POLICY products_select ON public.products FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY products_team_access ON public.products FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY products_update ON public.products FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS profiles_select_authenticated ON public.profiles;
-- DROP POLICY IF EXISTS profiles_update_authenticated ON public.profiles;
-- DROP POLICY IF EXISTS profiles_select ON public.profiles;
-- DROP POLICY IF EXISTS profiles_team_select ON public.profiles;
-- DROP POLICY IF EXISTS profiles_update ON public.profiles;
-- CREATE POLICY profiles_select ON public.profiles FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = id));
-- CREATE POLICY profiles_team_select ON public.profiles FOR SELECT TO authenticated
--   USING (is_team_member());
-- CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = id));
-- DROP POLICY IF EXISTS project_tracking_select_authenticated ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_insert_authenticated ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_update_authenticated ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_delete_authenticated ON public.project_tracking;
-- DROP POLICY IF EXISTS admin_all_project_tracking ON public.project_tracking;
-- DROP POLICY IF EXISTS client_project_tracking_select ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_delete ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_insert ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_select ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_team_access ON public.project_tracking;
-- DROP POLICY IF EXISTS project_tracking_update ON public.project_tracking;
-- CREATE POLICY admin_all_project_tracking ON public.project_tracking FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_project_tracking_select ON public.project_tracking FOR SELECT TO public
--   USING ((client_id = get_client_profile_id()));
-- CREATE POLICY project_tracking_delete ON public.project_tracking FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY project_tracking_insert ON public.project_tracking FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY project_tracking_select ON public.project_tracking FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY project_tracking_team_access ON public.project_tracking FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY project_tracking_update ON public.project_tracking FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS projects_select_authenticated ON public.projects;
-- DROP POLICY IF EXISTS projects_insert_authenticated ON public.projects;
-- DROP POLICY IF EXISTS projects_update_authenticated ON public.projects;
-- DROP POLICY IF EXISTS projects_delete_authenticated ON public.projects;
-- DROP POLICY IF EXISTS admin_all_projects ON public.projects;
-- DROP POLICY IF EXISTS projects_delete ON public.projects;
-- DROP POLICY IF EXISTS projects_insert ON public.projects;
-- DROP POLICY IF EXISTS projects_select ON public.projects;
-- DROP POLICY IF EXISTS projects_team_access ON public.projects;
-- DROP POLICY IF EXISTS projects_update ON public.projects;
-- CREATE POLICY admin_all_projects ON public.projects FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY projects_delete ON public.projects FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY projects_insert ON public.projects FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY projects_select ON public.projects FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY projects_team_access ON public.projects FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY projects_update ON public.projects FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS proposal_views_select_authenticated ON public.proposal_views;
-- DROP POLICY IF EXISTS proposal_views_insert_authenticated ON public.proposal_views;
-- DROP POLICY IF EXISTS proposal_views_update_authenticated ON public.proposal_views;
-- DROP POLICY IF EXISTS proposal_views_delete_authenticated ON public.proposal_views;
-- DROP POLICY IF EXISTS admin_all_proposal_views ON public.proposal_views;
-- DROP POLICY IF EXISTS proposal_views_select ON public.proposal_views;
-- DROP POLICY IF EXISTS proposal_views_team_access ON public.proposal_views;
-- CREATE POLICY admin_all_proposal_views ON public.proposal_views FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY proposal_views_select ON public.proposal_views FOR SELECT TO public
--   USING ((proposal_id IN ( SELECT proposals.id
--    FROM proposals
--   WHERE (proposals.user_id = ( SELECT auth.uid() AS uid)))));
-- CREATE POLICY proposal_views_team_access ON public.proposal_views FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS quark_points_redemptions_select_authenticated ON public.quark_points_redemptions;
-- DROP POLICY IF EXISTS quark_points_redemptions_insert_authenticated ON public.quark_points_redemptions;
-- DROP POLICY IF EXISTS quark_points_redemptions_update_authenticated ON public.quark_points_redemptions;
-- DROP POLICY IF EXISTS quark_points_redemptions_delete_authenticated ON public.quark_points_redemptions;
-- DROP POLICY IF EXISTS admin_all_quark_points_redemptions ON public.quark_points_redemptions;
-- DROP POLICY IF EXISTS quark_points_redemptions_access ON public.quark_points_redemptions;
-- CREATE POLICY admin_all_quark_points_redemptions ON public.quark_points_redemptions FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY quark_points_redemptions_access ON public.quark_points_redemptions FOR ALL TO public
--   USING (((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
--   WITH CHECK (((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
-- DROP POLICY IF EXISTS quark_points_transactions_select_authenticated ON public.quark_points_transactions;
-- DROP POLICY IF EXISTS quark_points_transactions_insert_authenticated ON public.quark_points_transactions;
-- DROP POLICY IF EXISTS quark_points_transactions_update_authenticated ON public.quark_points_transactions;
-- DROP POLICY IF EXISTS quark_points_transactions_delete_authenticated ON public.quark_points_transactions;
-- DROP POLICY IF EXISTS admin_all_quark_points_transactions ON public.quark_points_transactions;
-- DROP POLICY IF EXISTS quark_points_transactions_access ON public.quark_points_transactions;
-- CREATE POLICY admin_all_quark_points_transactions ON public.quark_points_transactions FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY quark_points_transactions_access ON public.quark_points_transactions FOR ALL TO public
--   USING (((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))))
--   WITH CHECK (((( SELECT auth.role() AS role) = 'service_role'::text) OR (client_id IN ( SELECT cpu.id
--    FROM client_portal_users cpu
--   WHERE ((cpu.auth_user_id = ( SELECT auth.uid() AS uid)) OR (cpu.user_id = ( SELECT auth.uid() AS uid)))))));
-- DROP POLICY IF EXISTS receipts_select_authenticated ON public.receipts;
-- DROP POLICY IF EXISTS receipts_insert_authenticated ON public.receipts;
-- DROP POLICY IF EXISTS receipts_update_authenticated ON public.receipts;
-- DROP POLICY IF EXISTS receipts_delete_authenticated ON public.receipts;
-- DROP POLICY IF EXISTS admin_all_receipts ON public.receipts;
-- DROP POLICY IF EXISTS quark_receipts_auth ON public.receipts;
-- CREATE POLICY admin_all_receipts ON public.receipts FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY quark_receipts_auth ON public.receipts FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS settings_select_authenticated ON public.settings;
-- DROP POLICY IF EXISTS settings_insert_authenticated ON public.settings;
-- DROP POLICY IF EXISTS settings_update_authenticated ON public.settings;
-- DROP POLICY IF EXISTS settings_delete_authenticated ON public.settings;
-- DROP POLICY IF EXISTS admin_all_settings ON public.settings;
-- DROP POLICY IF EXISTS settings_team_all ON public.settings;
-- CREATE POLICY admin_all_settings ON public.settings FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY settings_team_all ON public.settings FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS support_tickets_select_authenticated ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_insert_authenticated ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_update_authenticated ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_delete_authenticated ON public.support_tickets;
-- DROP POLICY IF EXISTS admin_all_support_tickets ON public.support_tickets;
-- DROP POLICY IF EXISTS client_support_tickets_insert ON public.support_tickets;
-- DROP POLICY IF EXISTS client_support_tickets_select ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_delete ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_insert ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_team_access ON public.support_tickets;
-- DROP POLICY IF EXISTS support_tickets_update ON public.support_tickets;
-- CREATE POLICY admin_all_support_tickets ON public.support_tickets FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_support_tickets_insert ON public.support_tickets FOR INSERT TO public
--   WITH CHECK ((client_id = get_client_profile_id()));
-- CREATE POLICY client_support_tickets_select ON public.support_tickets FOR SELECT TO public
--   USING ((client_id = get_client_profile_id()));
-- CREATE POLICY support_tickets_delete ON public.support_tickets FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY support_tickets_insert ON public.support_tickets FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY support_tickets_select ON public.support_tickets FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY support_tickets_team_access ON public.support_tickets FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY support_tickets_update ON public.support_tickets FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS tags_select_authenticated ON public.tags;
-- DROP POLICY IF EXISTS tags_insert_authenticated ON public.tags;
-- DROP POLICY IF EXISTS tags_update_authenticated ON public.tags;
-- DROP POLICY IF EXISTS tags_delete_authenticated ON public.tags;
-- DROP POLICY IF EXISTS admin_all_tags ON public.tags;
-- DROP POLICY IF EXISTS tags_delete ON public.tags;
-- DROP POLICY IF EXISTS tags_insert ON public.tags;
-- DROP POLICY IF EXISTS tags_select ON public.tags;
-- DROP POLICY IF EXISTS tags_team_access ON public.tags;
-- DROP POLICY IF EXISTS tags_update ON public.tags;
-- CREATE POLICY admin_all_tags ON public.tags FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY tags_delete ON public.tags FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY tags_insert ON public.tags FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY tags_select ON public.tags FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY tags_team_access ON public.tags FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY tags_update ON public.tags FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS tasks_select_authenticated ON public.tasks;
-- DROP POLICY IF EXISTS tasks_insert_authenticated ON public.tasks;
-- DROP POLICY IF EXISTS tasks_update_authenticated ON public.tasks;
-- DROP POLICY IF EXISTS tasks_delete_authenticated ON public.tasks;
-- DROP POLICY IF EXISTS admin_all_tasks ON public.tasks;
-- DROP POLICY IF EXISTS tasks_delete ON public.tasks;
-- DROP POLICY IF EXISTS tasks_insert ON public.tasks;
-- DROP POLICY IF EXISTS tasks_select ON public.tasks;
-- DROP POLICY IF EXISTS tasks_team_access ON public.tasks;
-- DROP POLICY IF EXISTS tasks_update ON public.tasks;
-- CREATE POLICY admin_all_tasks ON public.tasks FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY tasks_delete ON public.tasks FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY tasks_select ON public.tasks FOR SELECT TO public
--   USING (((( SELECT auth.uid() AS uid) = user_id) AND (deleted_at IS NULL)));
-- CREATE POLICY tasks_team_access ON public.tasks FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY tasks_update ON public.tasks FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS ticket_messages_select_authenticated ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_insert_authenticated ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_update_authenticated ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_delete_authenticated ON public.ticket_messages;
-- DROP POLICY IF EXISTS admin_all_ticket_messages ON public.ticket_messages;
-- DROP POLICY IF EXISTS client_ticket_messages_insert ON public.ticket_messages;
-- DROP POLICY IF EXISTS client_ticket_messages_select ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_insert ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_select ON public.ticket_messages;
-- DROP POLICY IF EXISTS ticket_messages_team_access ON public.ticket_messages;
-- CREATE POLICY admin_all_ticket_messages ON public.ticket_messages FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY client_ticket_messages_insert ON public.ticket_messages FOR INSERT TO public
--   WITH CHECK ((EXISTS ( SELECT 1
--    FROM support_tickets t
--   WHERE ((t.id = ticket_messages.ticket_id) AND (t.client_id = get_client_profile_id())))));
-- CREATE POLICY client_ticket_messages_select ON public.ticket_messages FOR SELECT TO public
--   USING ((EXISTS ( SELECT 1
--    FROM support_tickets t
--   WHERE ((t.id = ticket_messages.ticket_id) AND (t.client_id = get_client_profile_id())))));
-- CREATE POLICY ticket_messages_insert ON public.ticket_messages FOR INSERT TO public
--   WITH CHECK ((EXISTS ( SELECT 1
--    FROM support_tickets t
--   WHERE ((t.id = ticket_messages.ticket_id) AND (t.user_id = ( SELECT auth.uid() AS uid))))));
-- CREATE POLICY ticket_messages_select ON public.ticket_messages FOR SELECT TO public
--   USING ((EXISTS ( SELECT 1
--    FROM support_tickets t
--   WHERE ((t.id = ticket_messages.ticket_id) AND (t.user_id = ( SELECT auth.uid() AS uid))))));
-- CREATE POLICY ticket_messages_team_access ON public.ticket_messages FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- DROP POLICY IF EXISTS tool_documents_select_authenticated ON public.tool_documents;
-- DROP POLICY IF EXISTS tool_documents_insert_authenticated ON public.tool_documents;
-- DROP POLICY IF EXISTS tool_documents_update_authenticated ON public.tool_documents;
-- DROP POLICY IF EXISTS tool_documents_delete_authenticated ON public.tool_documents;
-- DROP POLICY IF EXISTS admin_all_tool_documents ON public.tool_documents;
-- DROP POLICY IF EXISTS tool_documents_team_access ON public.tool_documents;
-- DROP POLICY IF EXISTS tool_documents_tenant ON public.tool_documents;
-- CREATE POLICY admin_all_tool_documents ON public.tool_documents FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY tool_documents_team_access ON public.tool_documents FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY tool_documents_tenant ON public.tool_documents FOR ALL TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS utility_invoices_select_authenticated ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_insert_authenticated ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_update_authenticated ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_delete_authenticated ON public.utility_invoices;
-- DROP POLICY IF EXISTS admin_all_utility_invoices ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_delete ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_insert ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_select ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_team_access ON public.utility_invoices;
-- DROP POLICY IF EXISTS utility_invoices_update ON public.utility_invoices;
-- CREATE POLICY admin_all_utility_invoices ON public.utility_invoices FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY utility_invoices_delete ON public.utility_invoices FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY utility_invoices_insert ON public.utility_invoices FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY utility_invoices_select ON public.utility_invoices FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY utility_invoices_team_access ON public.utility_invoices FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY utility_invoices_update ON public.utility_invoices FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id))
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS whatsapp_messages_select_authenticated ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS whatsapp_messages_insert_authenticated ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS whatsapp_messages_update_authenticated ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS whatsapp_messages_delete_authenticated ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS admin_all_whatsapp_messages ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS whatsapp_messages_team_access ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS wpp_tenant_delete ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS wpp_tenant_insert ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS wpp_tenant_select ON public.whatsapp_messages;
-- DROP POLICY IF EXISTS wpp_tenant_update ON public.whatsapp_messages;
-- CREATE POLICY admin_all_whatsapp_messages ON public.whatsapp_messages FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY whatsapp_messages_team_access ON public.whatsapp_messages FOR ALL TO authenticated
--   USING (is_team_member())
--   WITH CHECK (is_team_member());
-- CREATE POLICY wpp_tenant_delete ON public.whatsapp_messages FOR DELETE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY wpp_tenant_insert ON public.whatsapp_messages FOR INSERT TO public
--   WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY wpp_tenant_select ON public.whatsapp_messages FOR SELECT TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- CREATE POLICY wpp_tenant_update ON public.whatsapp_messages FOR UPDATE TO public
--   USING ((( SELECT auth.uid() AS uid) = user_id));
-- DROP POLICY IF EXISTS xp_events_select_authenticated ON public.xp_events;
-- DROP POLICY IF EXISTS xp_events_insert_authenticated ON public.xp_events;
-- DROP POLICY IF EXISTS xp_events_update_authenticated ON public.xp_events;
-- DROP POLICY IF EXISTS xp_events_delete_authenticated ON public.xp_events;
-- DROP POLICY IF EXISTS admin_all_xp_events ON public.xp_events;
-- DROP POLICY IF EXISTS team_read ON public.xp_events;
-- CREATE POLICY admin_all_xp_events ON public.xp_events FOR ALL TO authenticated
--   USING (is_admin())
--   WITH CHECK (is_admin());
-- CREATE POLICY team_read ON public.xp_events FOR SELECT TO authenticated
--   USING (is_member());
-- COMMIT;

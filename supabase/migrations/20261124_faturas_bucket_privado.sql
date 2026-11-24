-- Aplicada em prod 2026-11-24 (supabase_quark). Faturas enviadas pelo site (captura pela conta de luz).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('faturas', 'faturas', false, 6291456, array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Só a equipe lê; upload só pelo backend (service role ignora RLS).
create policy faturas_team_select on storage.objects for select to authenticated
  using (bucket_id = 'faturas' and public.is_team_member());
create policy faturas_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'faturas' and public.is_admin());

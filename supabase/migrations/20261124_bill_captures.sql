-- Aplicada em prod 2026-11-24 (supabase_quark). Capturas do site (QUARKLP /api/fatura) pela conta de luz.
create table public.bill_captures (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  mode text not null check (mode in ('fatura', 'manual')),
  status text not null default 'lida' check (status in ('lida', 'lead')),
  name text,
  phone text,
  city text,
  consumption_kwh numeric not null check (consumption_kwh > 0),
  amount_brl numeric,
  tariff numeric,
  utility_company text,
  consumer_class text,
  connection_type text,
  reference_month text,
  file_path text,
  file_mime text,
  estimate jsonb,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  consent_at timestamptz not null,
  ip_hash text
);
comment on table public.bill_captures is 'Capturas do site pela conta de luz (foto/PDF ou consumo digitado). Grava só o backend (service role); lê só a equipe.';

create index bill_captures_created_idx on public.bill_captures (created_at desc);
create index bill_captures_ip_idx on public.bill_captures (ip_hash, created_at);
create index bill_captures_opportunity_idx on public.bill_captures (opportunity_id);

alter table public.bill_captures enable row level security;
revoke all on public.bill_captures from anon, authenticated;
grant select on public.bill_captures to authenticated;
create policy bill_captures_team_select on public.bill_captures for select to authenticated
  using (public.is_team_member() or public.is_admin());

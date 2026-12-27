-- A reseller's own quotation designs: the base layout (Mansa or Standard), every customised word and colour, and the terms,
-- saved under a name so the next quotation can start from it. Additive only.
create table if not exists public.quotation_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  name text not null,
  base text not null default 'mansa',
  settings jsonb not null default '{}'::jsonb,
  terms text,
  created_at timestamptz not null default now()
);
create unique index if not exists quotation_templates_owner_name_idx on public.quotation_templates (owner_id, name);
alter table public.quotation_templates enable row level security;
create policy quotation_templates_all_owner on public.quotation_templates
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy quotation_templates_admin_all on public.quotation_templates
  for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.quotation_templates to authenticated;
notify pgrst, 'reload schema';

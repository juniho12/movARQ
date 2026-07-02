-- Links públicos de apresentação (cliente final, sem login). Expiram em 48h.
-- O token é o próprio id (uuid aleatório, não adivinhável). A leitura pública
-- é feita por uma Edge Function com service role (valida token + expiração).

create table public.presentation_shares (
  id uuid primary key default gen_random_uuid(),      -- token do link
  presentation_id uuid not null references public.presentations (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index presentation_shares_pres_idx on public.presentation_shares (presentation_id);

alter table public.presentation_shares enable row level security;
grant select, insert, delete on public.presentation_shares to authenticated;

-- Dono cria/lê/apaga shares das próprias apresentações.
create policy "own shares read" on public.presentation_shares
  for select using (created_by = auth.uid());

create policy "own shares insert" on public.presentation_shares
  for insert with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.presentations p
      where p.id = presentation_id and p.user_id = auth.uid()
    )
  );

create policy "own shares delete" on public.presentation_shares
  for delete using (created_by = auth.uid());

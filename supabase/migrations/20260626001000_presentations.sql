-- Apresentações salvas (para "Listar apresentações").
-- Os renders extras enviados na criação ficam no bucket "renders" sob
-- {user_id}/presentations/...; aqui guardamos só as referências.

create table public.presentations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  client text,
  logo_url text,                                 -- snapshot do logo na criação
  video_job_ids uuid[] not null default '{}',    -- jobs concluídos incluídos
  extra_render_paths text[] not null default '{}', -- imagens extras no bucket renders
  created_at timestamptz not null default now()
);

create index presentations_user_idx on public.presentations (user_id, created_at desc);

alter table public.presentations enable row level security;

create policy "own presentations" on public.presentations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

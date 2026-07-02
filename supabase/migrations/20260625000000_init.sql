-- Fase 1 — Schema, buckets, RLS e trigger de profile.
-- Espelhado em src/lib/types.ts (mantido em sync à mão para o MVP).

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  credits integer not null default 5,            -- 5 créditos grátis (permite testar um tour)
  created_at timestamptz not null default now()
);

create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null default 'single',           -- 'single' | 'tour'
  source_image_urls text[] not null,             -- 1 a 5 caminhos no bucket "renders", em ordem
  prompt text not null,
  movement_type text,                            -- usado no modo single
  model text not null,
  status text not null default 'queued',         -- queued|processing|merging|completed|failed
  output_video_url text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Segmentos do modo tour (1 linha por par de fotos consecutivas).
create table public.job_segments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs (id) on delete cascade,
  seq integer not null,                          -- ordem do segmento (0,1,2,...)
  start_image_url text not null,
  end_image_url text not null,
  fal_request_id text,
  status text not null default 'queued',         -- queued|processing|completed|failed
  output_video_url text,
  created_at timestamptz not null default now()
);

create index video_jobs_user_id_idx on public.video_jobs (user_id, created_at desc);
create index job_segments_job_id_idx on public.job_segments (job_id, seq);

-- ---------------------------------------------------------------------------
-- updated_at automático em video_jobs
-- ---------------------------------------------------------------------------

create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

create trigger video_jobs_touch_updated_at
  before update on public.video_jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.video_jobs enable row level security;
alter table public.job_segments enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "own jobs read" on public.video_jobs
  for select using (auth.uid() = user_id);

create policy "own jobs insert" on public.video_jobs
  for insert with check (auth.uid() = user_id);

create policy "own segments read" on public.job_segments
  for select using (
    exists (
      select 1 from public.video_jobs j
      where j.id = job_segments.job_id and j.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Trigger: cria o profile (5 créditos) quando um usuário é criado no Auth
-- ---------------------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end; $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Storage: buckets privados "renders" (uploads) e "videos" (saídas)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('renders', 'renders', false, 10485760, array['image/jpeg', 'image/png']),
  ('videos',  'videos',  false, 524288000, null)
on conflict (id) do nothing;

-- O frontend acessa o bucket "renders" sob o prefixo {user_id}/...; o usuário
-- só enxerga/gerencia os próprios arquivos. O bucket "videos" é escrito pelas
-- Edge Functions (service role) e lido por signed URL — sem policy de leitura
-- direta para o usuário no MVP.

create policy "renders: own files read" on storage.objects
  for select using (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "renders: own files insert" on storage.objects
  for insert with check (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "renders: own files delete" on storage.objects
  for delete using (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );

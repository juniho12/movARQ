-- =============================================================================
-- render-video-mvp — schema completo (consolidação das migrations) — IDEMPOTENTE
-- =============================================================================
-- Junção, na ordem de aplicação, dos arquivos em supabase/migrations/:
--   20260625000000_init.sql              (Fase 1 — schema, RLS, buckets, triggers)
--   20260625001000_credit_functions.sql  (Fase 3 — créditos atômicos)
--   20260625002000_videos_read_policy.sql (Fase 4 — leitura dos vídeos)
--   20260625003000_tour_merge.sql        (Fase 5 — orquestração atômica do tour)
--   20260625004000_realtime.sql          (Fase 6 — Realtime)
--
-- Esta versão usa create-if-not-exists / create-or-replace / drop-if-exists, então
-- pode ser re-executada num banco LIMPO ou num que JÁ tem (parte das) migrations,
-- sem erro de objeto duplicado.
--
-- A fonte da verdade em produção continua sendo supabase/migrations/ (db push).
-- =============================================================================


-- ###########################################################################
-- # Fase 1 — Schema, buckets, RLS e trigger de profile.
-- ###########################################################################

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  credits integer not null default 5,            -- 5 créditos grátis (permite testar um tour)
  created_at timestamptz not null default now()
);

create table if not exists public.video_jobs (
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
create table if not exists public.job_segments (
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

create index if not exists video_jobs_user_id_idx on public.video_jobs (user_id, created_at desc);
create index if not exists job_segments_job_id_idx on public.job_segments (job_id, seq);

-- ---------------------------------------------------------------------------
-- updated_at automático em video_jobs
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

drop trigger if exists video_jobs_touch_updated_at on public.video_jobs;
create trigger video_jobs_touch_updated_at
  before update on public.video_jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- RLS (enable é idempotente)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.video_jobs enable row level security;
alter table public.job_segments enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "own jobs read" on public.video_jobs;
create policy "own jobs read" on public.video_jobs
  for select using (auth.uid() = user_id);

drop policy if exists "own jobs insert" on public.video_jobs;
create policy "own jobs insert" on public.video_jobs
  for insert with check (auth.uid() = user_id);

drop policy if exists "own segments read" on public.job_segments;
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

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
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

drop policy if exists "renders: own files read" on storage.objects;
create policy "renders: own files read" on storage.objects
  for select using (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "renders: own files insert" on storage.objects;
create policy "renders: own files insert" on storage.objects
  for insert with check (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "renders: own files delete" on storage.objects;
create policy "renders: own files delete" on storage.objects
  for delete using (
    bucket_id = 'renders' and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ###########################################################################
-- # Fase 3 — funções atômicas de crédito (service role).
-- ###########################################################################

create or replace function public.spend_credits(p_user uuid, p_amount integer)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  remaining integer;
begin
  update public.profiles
    set credits = credits - p_amount
    where id = p_user and credits >= p_amount
    returning credits into remaining;
  -- NULL quando não havia saldo suficiente (nenhuma linha atualizada).
  return remaining;
end; $$;

create or replace function public.add_credits(p_user uuid, p_amount integer)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  remaining integer;
begin
  update public.profiles
    set credits = credits + p_amount
    where id = p_user
    returning credits into remaining;
  return remaining;
end; $$;

revoke execute on function public.spend_credits(uuid, integer) from public, anon, authenticated;
revoke execute on function public.add_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, integer) to service_role;
grant execute on function public.add_credits(uuid, integer) to service_role;


-- ###########################################################################
-- # Fase 4 — leitura dos próprios vídeos finais (bucket continua privado).
-- ###########################################################################

drop policy if exists "videos: own files read" on storage.objects;
create policy "videos: own files read" on storage.objects
  for select using (
    bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ###########################################################################
-- # Fase 5 — orquestração atômica do modo tour.
-- # O UPDATE condicional `status = 'processing'` garante que apenas UM chamador
-- # concorrente vença e dispare o merge uma única vez.
-- ###########################################################################

create or replace function public.complete_segment_and_maybe_merge(p_segment uuid, p_url text)
returns table (
  should_merge boolean,
  job_id uuid,
  user_id uuid,
  segment_urls text[]
)
language plpgsql
security definer set search_path = ''
as $$
declare
  v_job_id uuid;
  v_user_id uuid;
  v_pending integer;
  v_urls text[];
begin
  -- Conclui o segmento (idempotente: ignora se já estava completed).
  update public.job_segments
    set status = 'completed', output_video_url = p_url
    where id = p_segment and status <> 'completed'
    returning job_id into v_job_id;

  if v_job_id is null then
    select s.job_id into v_job_id
      from public.job_segments s where s.id = p_segment;
  end if;

  if v_job_id is null then
    return; -- segmento inexistente
  end if;

  -- Ainda há segmentos pendentes deste job?
  select count(*) into v_pending
    from public.job_segments s
    where s.job_id = v_job_id and s.status <> 'completed';

  if v_pending > 0 then
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  -- Último segmento: reivindica processing → merging (só um vencedor).
  update public.video_jobs j
    set status = 'merging'
    where j.id = v_job_id and j.status = 'processing'
    returning j.user_id into v_user_id;

  if not found then
    -- Outro chamador já reivindicou (ou job não está mais em processing).
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  select array_agg(s.output_video_url order by s.seq) into v_urls
    from public.job_segments s where s.job_id = v_job_id;

  return query select true, v_job_id, v_user_id, v_urls;
end; $$;

revoke execute on function public.complete_segment_and_maybe_merge(uuid, text) from public, anon, authenticated;
grant execute on function public.complete_segment_and_maybe_merge(uuid, text) to service_role;


-- ###########################################################################
-- # Fase 6 — Realtime (replica identity full + publicação). Tudo idempotente.
-- ###########################################################################

alter table public.video_jobs replica identity full;
alter table public.job_segments replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'video_jobs'
  ) then
    alter publication supabase_realtime add table public.video_jobs;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'job_segments'
  ) then
    alter publication supabase_realtime add table public.job_segments;
  end if;
end $$;

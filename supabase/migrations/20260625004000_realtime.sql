-- Fase 6 — habilita Realtime nas tabelas que o frontend acompanha.
-- replica identity full garante que a checagem de RLS do Realtime tenha a linha
-- completa ao decidir quem pode receber cada mudança.

alter table public.video_jobs replica identity full;
alter table public.job_segments replica identity full;

alter publication supabase_realtime add table public.video_jobs;
alter publication supabase_realtime add table public.job_segments;

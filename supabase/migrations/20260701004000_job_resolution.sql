-- Resolução escolhida por vídeo (afeta custo em créditos e o parâmetro do fal).
alter table public.video_jobs
  add column if not exists resolution text not null default '480p';

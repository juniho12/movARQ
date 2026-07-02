-- Ordem dos slides da apresentação: lista ordenada de itens (imagem ou vídeo).
-- item = {"type":"image","path":"..."} | {"type":"video","job_id":"..."}
-- Apresentações antigas (items = []) usam o layout legado (renders → vídeos).
alter table public.presentations
  add column if not exists items jsonb not null default '[]';

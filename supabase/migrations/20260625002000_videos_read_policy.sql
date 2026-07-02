-- Fase 4 — permite ao usuário ler (assinar URL de) os próprios vídeos finais.
-- O bucket continua privado; o acesso é só aos arquivos sob {user_id}/...
-- As Edge Functions (service role) seguem como únicas que escrevem em "videos".

create policy "videos: own files read" on storage.objects
  for select using (
    bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text
  );

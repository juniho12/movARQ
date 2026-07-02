-- Aba Apresentações — logo do cliente no perfil + bucket público "branding".

alter table public.profiles add column if not exists logo_url text;

-- Logos não são sensíveis: bucket público (leitura livre, embute fácil no PDF).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 5242880, array['image/jpeg', 'image/png', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;

-- Escrita restrita ao dono (sob {user_id}/...); leitura é pública pelo bucket.
drop policy if exists "branding: own files insert" on storage.objects;
create policy "branding: own files insert" on storage.objects
  for insert with check (
    bucket_id = 'branding' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "branding: own files update" on storage.objects;
create policy "branding: own files update" on storage.objects
  for update using (
    bucket_id = 'branding' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "branding: own files delete" on storage.objects;
create policy "branding: own files delete" on storage.objects
  for delete using (
    bucket_id = 'branding' and (storage.foldername(name))[1] = auth.uid()::text
  );

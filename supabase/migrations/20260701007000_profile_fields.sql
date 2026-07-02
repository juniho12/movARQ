-- Perfil completo: nome, escritório, contato.
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists office_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists website text;

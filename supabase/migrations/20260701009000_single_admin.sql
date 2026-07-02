-- Só yukio_jr@hotmail.com é admin; qualquer outro admin vira usuário comum.

update public.profiles set role = 'user'
  where role = 'admin'
    and id not in (
      select id from auth.users where email = 'yukio_jr@hotmail.com'
    );

update public.profiles set role = 'admin'
  where id in (select id from auth.users where email = 'yukio_jr@hotmail.com');

-- Bootstrap reconhece apenas esse e-mail.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_role text;
begin
  select owner_id into v_owner from public.team_invites
    where lower(email) = lower(new.email) order by created_at desc limit 1;
  v_role := case when new.email = 'yukio_jr@hotmail.com' then 'admin' else 'user' end;
  insert into public.profiles (id, email, role, owner_id, credits)
    values (new.id, new.email, v_role, v_owner, case when v_owner is null then 5 else 0 end);
  delete from public.team_invites where lower(email) = lower(new.email);
  return new;
end; $$;

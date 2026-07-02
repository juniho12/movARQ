-- Corrige o admin bootstrap para o e-mail real usado no app.
-- (yukioo.jr@gmail.com era o e-mail da conta Claude, não o login da plataforma.)

update public.profiles set role = 'admin'
  where id in (
    select id from auth.users
    where email in ('yukio_jr@hotmail.com', 'yukioo.jr@gmail.com')
  );

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, role)
  values (
    new.id,
    new.email,
    case
      when new.email in ('yukio_jr@hotmail.com', 'yukioo.jr@gmail.com') then 'admin'
      else 'user'
    end
  );
  return new;
end; $$;

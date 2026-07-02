-- ============================================================================
-- Times / assentos + pool de créditos por conta.
-- Conta = dono (owner_id null). Membros (owner_id setado) compartilham os
-- créditos e a assinatura do dono. Gasto é logado por usuário (ledger.user_id).
-- Assentos: Free 1 · Essencial 2 · Pro 5.
-- ============================================================================

-- 1) Vínculo dono ↔ membro.
alter table public.profiles
  add column if not exists owner_id uuid references auth.users (id) on delete cascade;
create index if not exists profiles_owner_idx on public.profiles (owner_id);

-- 2) Assentos por plano.
alter table public.plans add column if not exists seats integer not null default 1;
update public.plans set seats = 1 where id = 'free';
update public.plans set seats = 2 where id = 'pro';       -- Essencial
update public.plans set seats = 5 where id = 'business';  -- Pro

-- 3) Ledger: conta afetada (dono) além do usuário que agiu.
alter table public.credit_ledger add column if not exists account_id uuid;

-- 4) Resolve o dono da conta de um usuário (o próprio, se for dono).
create or replace function public.account_owner(p_uid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(owner_id, id) from public.profiles where id = p_uid;
$$;

-- 5) Créditos da conta (pool do dono) — para exibição no app.
create or replace function public.account_credits() returns integer
language sql stable security definer set search_path = '' as $$
  select credits from public.profiles where id = public.account_owner(auth.uid());
$$;
grant execute on function public.account_credits() to authenticated;

-- 6) apply_credit_delta opera no POOL do dono e loga o ator (membro).
create or replace function public.apply_credit_delta(
  p_user uuid, p_delta integer, p_reason text, p_actor uuid default null, p_meta jsonb default '{}'
) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_account uuid; new_balance integer;
begin
  v_account := public.account_owner(p_user);
  update public.profiles set credits = credits + p_delta
    where id = v_account and credits + p_delta >= 0
    returning credits into new_balance;
  if new_balance is null then return null; end if;
  insert into public.credit_ledger (user_id, account_id, delta, balance_after, reason, actor, meta)
    values (p_user, v_account, p_delta, new_balance, p_reason, p_actor, coalesce(p_meta, '{}'));
  return new_balance;
end; $$;

-- 7) Convites de time.
create table if not exists public.team_invites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);
create index if not exists team_invites_email_idx on public.team_invites (lower(email));
alter table public.team_invites enable row level security;
grant select, insert, delete on public.team_invites to authenticated;

drop policy if exists "own team invites" on public.team_invites;
create policy "own team invites" on public.team_invites
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- 8) handle_new_user: vincula ao dono se houver convite; membro começa com 0 créditos.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_role text;
begin
  select owner_id into v_owner from public.team_invites
    where lower(email) = lower(new.email) order by created_at desc limit 1;
  v_role := case
    when new.email in ('yukio_jr@hotmail.com', 'yukioo.jr@gmail.com') then 'admin'
    else 'user' end;
  insert into public.profiles (id, email, role, owner_id, credits)
    values (new.id, new.email, v_role, v_owner, case when v_owner is null then 5 else 0 end);
  delete from public.team_invites where lower(email) = lower(new.email);
  return new;
end; $$;

-- 9) Uso de assentos da conta (usados / total do plano).
create or replace function public.account_seat_usage(p_owner uuid)
returns table (used integer, seats integer)
language sql stable security definer set search_path = '' as $$
  select
    1 + (select count(*)::int from public.profiles where owner_id = p_owner) as used,
    coalesce((
      select pl.seats from public.subscriptions s
      join public.plans pl on pl.id = s.plan_id
      where s.user_id = p_owner and s.status = 'active'
      order by s.created_at desc limit 1
    ), 1) as seats;
$$;
grant execute on function public.account_seat_usage(uuid) to authenticated;

-- 10) Dono lê os perfis dos seus membros (para listar o time).
drop policy if exists "owner reads members" on public.profiles;
create policy "owner reads members" on public.profiles
  for select using (owner_id = auth.uid());

-- 11) Dono remove um membro (desvincula → volta a ser conta própria).
create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set owner_id = null
    where id = p_member and owner_id = auth.uid();
end; $$;
grant execute on function public.remove_member(uuid) to authenticated;

-- 12) Ledger: dono lê o consumo da conta.
drop policy if exists "account ledger read" on public.credit_ledger;
create policy "account ledger read" on public.credit_ledger
  for select using (
    account_id = auth.uid() or user_id = auth.uid() or public.is_admin(auth.uid())
  );

-- 13) Consumo por membro no período (dono da conta).
create or replace function public.account_usage_by_member(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d_end date := p_to + 1; result jsonb;
begin
  select coalesce(jsonb_agg(t), '[]'::jsonb) into result from (
    select coalesce(p.email, '—') as email, sum(-l.delta)::int as credits
    from public.credit_ledger l
    left join public.profiles p on p.id = l.user_id
    where l.account_id = auth.uid() and l.reason = 'usage'
      and l.created_at >= p_from and l.created_at < d_end
    group by p.email
    order by sum(-l.delta) desc
  ) t;
  return result;
end; $$;
grant execute on function public.account_usage_by_member(date, date) to authenticated;

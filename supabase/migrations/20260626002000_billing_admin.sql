-- ============================================================================
-- Billing + Admin: papéis, controle de acesso, planos, assinaturas, compras,
-- e um ledger de créditos. Cobrança em modo SCAFFOLD (credita na hora; os
-- campos stripe_* ficam prontos para plugar o Stripe depois).
-- ============================================================================

-- 1) Perfil: papel, acesso, email denormalizado e id de cliente Stripe.
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists stripe_customer_id text;

update public.profiles p
  set email = u.email
  from auth.users u
  where u.id = p.id and p.email is null;

-- Admin bootstrap (idempotente).
update public.profiles set role = 'admin'
  where id in (select id from auth.users where email = 'yukioo.jr@gmail.com');

-- handle_new_user passa a gravar email e promover o admin bootstrap.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, role)
  values (
    new.id,
    new.email,
    case when new.email = 'yukioo.jr@gmail.com' then 'admin' else 'user' end
  );
  return new;
end; $$;

-- 2) Helper de papel (security definer evita recursão de RLS).
create or replace function public.is_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_uid and role = 'admin');
$$;

-- 3) Ledger de créditos (auditoria de toda mudança).
create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  delta integer not null,
  balance_after integer not null,
  reason text not null,            -- signup|subscription|purchase|usage|refund|admin_adjust
  actor uuid,                      -- quem aplicou (admin), se aplicável
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

-- 4) Núcleo: aplica delta atomicamente (não deixa negativo) e registra no ledger.
create or replace function public.apply_credit_delta(
  p_user uuid, p_delta integer, p_reason text, p_actor uuid default null, p_meta jsonb default '{}'
) returns integer
language plpgsql security definer set search_path = '' as $$
declare new_balance integer;
begin
  update public.profiles
    set credits = credits + p_delta
    where id = p_user and credits + p_delta >= 0
    returning credits into new_balance;
  if new_balance is null then return null; end if;
  insert into public.credit_ledger (user_id, delta, balance_after, reason, actor, meta)
    values (p_user, p_delta, new_balance, p_reason, p_actor, coalesce(p_meta, '{}'));
  return new_balance;
end; $$;

-- 5) Recria spend/add usando o ledger (mantém a chamada de 2 args via default).
drop function if exists public.spend_credits(uuid, integer);
drop function if exists public.add_credits(uuid, integer);

create function public.spend_credits(p_user uuid, p_amount integer, p_reason text default 'usage')
returns integer language plpgsql security definer set search_path = '' as $$
begin return public.apply_credit_delta(p_user, -p_amount, p_reason, null); end; $$;

create function public.add_credits(p_user uuid, p_amount integer, p_reason text default 'refund')
returns integer language plpgsql security definer set search_path = '' as $$
begin return public.apply_credit_delta(p_user, p_amount, p_reason, null); end; $$;

revoke execute on function public.apply_credit_delta(uuid, integer, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.spend_credits(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.add_credits(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.apply_credit_delta(uuid, integer, text, uuid, jsonb) to service_role;
grant execute on function public.spend_credits(uuid, integer, text) to service_role;
grant execute on function public.add_credits(uuid, integer, text) to service_role;

-- 6) Planos e pacotes de crédito (catálogo).
create table if not exists public.plans (
  id text primary key,
  name text not null,
  monthly_credits integer not null,
  price_cents integer not null default 0,
  stripe_price_id text,
  active boolean not null default true,
  sort integer not null default 0
);
create table if not exists public.credit_packs (
  id text primary key,
  name text not null,
  credits integer not null,
  price_cents integer not null,
  stripe_price_id text,
  active boolean not null default true,
  sort integer not null default 0
);

insert into public.plans (id, name, monthly_credits, price_cents, sort) values
  ('free', 'Free', 5, 0, 0),
  ('pro', 'Pro', 60, 4900, 1),
  ('business', 'Business', 200, 14900, 2)
on conflict (id) do nothing;

insert into public.credit_packs (id, name, credits, price_cents, sort) values
  ('pack_10', '10 créditos', 10, 1900, 0),
  ('pack_50', '50 créditos', 50, 7900, 1),
  ('pack_100', '100 créditos', 100, 14900, 2)
on conflict (id) do nothing;

-- 7) Assinaturas e compras.
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id text not null references public.plans (id),
  status text not null default 'active',   -- active|canceled|past_due
  current_period_end timestamptz,
  stripe_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id, created_at desc);

create table if not exists public.credit_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  pack_id text references public.credit_packs (id),
  credits integer not null,
  price_cents integer not null,
  status text not null default 'paid',     -- pending|paid|failed (scaffold = paid)
  stripe_payment_intent_id text,
  created_at timestamptz not null default now()
);
create index if not exists credit_purchases_user_idx on public.credit_purchases (user_id, created_at desc);

-- 8) RPCs do usuário: assinar e comprar (scaffold credita na hora).
create or replace function public.start_subscription(p_plan text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_credits integer; v_new integer;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'conta inativa';
  end if;
  select monthly_credits into v_credits from public.plans where id = p_plan and active;
  if v_credits is null then raise exception 'plano inválido'; end if;

  update public.subscriptions set status = 'canceled', updated_at = now()
    where user_id = auth.uid() and status = 'active';

  insert into public.subscriptions (user_id, plan_id, status, current_period_end)
    values (auth.uid(), p_plan, 'active', now() + interval '30 days');

  v_new := public.apply_credit_delta(
    auth.uid(), v_credits, 'subscription', null, jsonb_build_object('plan', p_plan)
  );
  return v_new;
end; $$;
grant execute on function public.start_subscription(text) to authenticated;

create or replace function public.purchase_pack(p_pack text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_credits integer; v_price integer; v_new integer;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'conta inativa';
  end if;
  select credits, price_cents into v_credits, v_price
    from public.credit_packs where id = p_pack and active;
  if v_credits is null then raise exception 'pacote inválido'; end if;

  insert into public.credit_purchases (user_id, pack_id, credits, price_cents, status)
    values (auth.uid(), p_pack, v_credits, v_price, 'paid');

  v_new := public.apply_credit_delta(
    auth.uid(), v_credits, 'purchase', null, jsonb_build_object('pack', p_pack)
  );
  return v_new;
end; $$;
grant execute on function public.purchase_pack(text) to authenticated;

-- 9) Admin: ajuste manual de créditos (com ledger + actor).
create or replace function public.admin_adjust_credits(p_target uuid, p_delta integer, p_reason text default 'admin_adjust')
returns integer language plpgsql security definer set search_path = '' as $$
declare v_new integer;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden'; end if;
  v_new := public.apply_credit_delta(p_target, p_delta, p_reason, auth.uid());
  if v_new is null then raise exception 'saldo insuficiente'; end if;
  return v_new;
end; $$;
grant execute on function public.admin_adjust_credits(uuid, integer, text) to authenticated;

-- 10) RLS + grants das novas tabelas.
alter table public.plans enable row level security;
alter table public.credit_packs enable row level security;
alter table public.subscriptions enable row level security;
alter table public.credit_purchases enable row level security;
alter table public.credit_ledger enable row level security;

grant select on public.plans, public.credit_packs to anon, authenticated;
grant select on public.subscriptions, public.credit_purchases, public.credit_ledger to authenticated;

drop policy if exists "plans read" on public.plans;
create policy "plans read" on public.plans for select using (true);

drop policy if exists "packs read" on public.credit_packs;
create policy "packs read" on public.credit_packs for select using (true);

drop policy if exists "ledger own or admin" on public.credit_ledger;
create policy "ledger own or admin" on public.credit_ledger for select
  using (auth.uid() = user_id or public.is_admin(auth.uid()));

drop policy if exists "subs own or admin" on public.subscriptions;
create policy "subs own or admin" on public.subscriptions for select
  using (auth.uid() = user_id or public.is_admin(auth.uid()));

drop policy if exists "purchases own or admin" on public.credit_purchases;
create policy "purchases own or admin" on public.credit_purchases for select
  using (auth.uid() = user_id or public.is_admin(auth.uid()));

-- Admin pode ler e editar todos os perfis (além da policy "own profile").
drop policy if exists "admin read profiles" on public.profiles;
create policy "admin read profiles" on public.profiles for select
  using (public.is_admin(auth.uid()));

drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- ============================================================================
-- Painel admin: métricas de faturamento/custo + liberar assinatura + custo/crédito.
-- ============================================================================

-- 1) Configuração da plataforma (linha única). credit_cost_cents = custo que a
--    plataforma tem por crédito gerado (proxy do custo no fal.ai), em centavos.
create table if not exists public.platform_settings (
  id boolean primary key default true,
  credit_cost_cents integer not null default 50,
  constraint single_row check (id)
);
insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

alter table public.platform_settings enable row level security;
grant select, update on public.platform_settings to authenticated;

drop policy if exists "settings admin read" on public.platform_settings;
create policy "settings admin read" on public.platform_settings for select
  using (public.is_admin(auth.uid()));

drop policy if exists "settings admin update" on public.platform_settings;
create policy "settings admin update" on public.platform_settings for update
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- 2) Métricas agregadas (somente admin).
create or replace function public.admin_metrics()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  m_start timestamptz := date_trunc('month', now());
  result jsonb;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden'; end if;

  select credit_cost_cents into v_cost from public.platform_settings limit 1;
  v_cost := coalesce(v_cost, 0);

  select jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'active_subscriptions', (select count(*) from public.subscriptions where status = 'active'),
    'mrr_cents', coalesce((
      select sum(pl.price_cents)
      from public.subscriptions s
      join public.plans pl on pl.id = s.plan_id
      where s.status = 'active'
    ), 0),
    'purchases_month_cents', coalesce((
      select sum(price_cents) from public.credit_purchases
      where status = 'paid' and created_at >= m_start
    ), 0),
    'credits_used_total', coalesce((
      select sum(-delta) from public.credit_ledger where reason = 'usage'
    ), 0),
    'credits_used_month', coalesce((
      select sum(-delta) from public.credit_ledger
      where reason = 'usage' and created_at >= m_start
    ), 0),
    'credit_cost_cents', v_cost
  ) into result;

  return result;
end; $$;
grant execute on function public.admin_metrics() to authenticated;

-- 3) Liberar / estender assinatura de um usuário (somente admin).
--    Estende a partir do fim atual se ainda houver assinatura ativa.
create or replace function public.admin_grant_subscription(
  p_target uuid, p_plan text, p_days integer, p_grant_credits boolean default true
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_credits integer;
  v_existing timestamptz;
  v_end timestamptz;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden'; end if;
  select monthly_credits into v_credits from public.plans where id = p_plan and active;
  if v_credits is null then raise exception 'plano inválido'; end if;

  select current_period_end into v_existing
    from public.subscriptions
    where user_id = p_target and status = 'active'
    order by created_at desc limit 1;

  v_end := greatest(coalesce(v_existing, now()), now()) + (p_days || ' days')::interval;

  update public.subscriptions set status = 'canceled', updated_at = now()
    where user_id = p_target and status = 'active';
  insert into public.subscriptions (user_id, plan_id, status, current_period_end)
    values (p_target, p_plan, 'active', v_end);

  if p_grant_credits then
    perform public.apply_credit_delta(
      p_target, v_credits, 'subscription', auth.uid(),
      jsonb_build_object('plan', p_plan, 'granted_by_admin', true)
    );
  end if;

  return v_end;
end; $$;
grant execute on function public.admin_grant_subscription(uuid, text, integer, boolean) to authenticated;

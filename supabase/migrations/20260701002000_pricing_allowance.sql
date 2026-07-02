-- Pricing por MARGEM: cada plano dá um "vale" em créditos (o custo-teto no fal).
-- Créditos concedidos = vale / custo_por_credito. Margem = preço - vale.

alter table public.plans
  add column if not exists credit_allowance_cents integer not null default 0;

-- Free = teste (créditos vêm do cadastro). Essencial R$49,90 (vale R$14,97 → 70%).
-- Pro R$149,00 (vale R$40,00 → ~73%). Mantemos os ids p/ não quebrar FKs.
update public.plans set name = 'Free',      price_cents = 0,     credit_allowance_cents = 0,    active = true, sort = 0 where id = 'free';
update public.plans set name = 'Essencial', price_cents = 4990,  credit_allowance_cents = 1497, active = true, sort = 1 where id = 'pro';
update public.plans set name = 'Pro',       price_cents = 14900, credit_allowance_cents = 4000, active = true, sort = 2 where id = 'business';

-- Assinar: concede créditos = vale / custo_por_credito (arredonda pra baixo).
create or replace function public.start_subscription(p_plan text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_allow integer;
  v_cost integer;
  v_credits integer;
  v_new integer;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'conta inativa';
  end if;
  select credit_allowance_cents into v_allow from public.plans where id = p_plan and active;
  if v_allow is null then raise exception 'plano inválido'; end if;

  select credit_cost_cents into v_cost from public.platform_settings limit 1;
  v_cost := coalesce(v_cost, 0);
  v_credits := case when v_cost > 0 then floor(v_allow::numeric / v_cost)::int else 0 end;

  update public.subscriptions set status = 'canceled', updated_at = now()
    where user_id = auth.uid() and status = 'active';
  insert into public.subscriptions (user_id, plan_id, status, current_period_end)
    values (auth.uid(), p_plan, 'active', now() + interval '30 days');

  if v_credits > 0 then
    v_new := public.apply_credit_delta(
      auth.uid(), v_credits, 'subscription', null,
      jsonb_build_object('plan', p_plan, 'allowance_cents', v_allow)
    );
  else
    select credits into v_new from public.profiles where id = auth.uid();
  end if;
  return v_new;
end; $$;

-- Liberar/estender assinatura (admin): mesma conversão vale → créditos.
create or replace function public.admin_grant_subscription(
  p_target uuid, p_plan text, p_days integer, p_grant_credits boolean default true
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_allow integer;
  v_cost integer;
  v_credits integer;
  v_existing timestamptz;
  v_end timestamptz;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden'; end if;
  select credit_allowance_cents into v_allow from public.plans where id = p_plan and active;
  if v_allow is null then raise exception 'plano inválido'; end if;

  select credit_cost_cents into v_cost from public.platform_settings limit 1;
  v_cost := coalesce(v_cost, 0);
  v_credits := case when v_cost > 0 then floor(v_allow::numeric / v_cost)::int else 0 end;

  select current_period_end into v_existing
    from public.subscriptions
    where user_id = p_target and status = 'active'
    order by created_at desc limit 1;
  v_end := greatest(coalesce(v_existing, now()), now()) + (p_days || ' days')::interval;

  update public.subscriptions set status = 'canceled', updated_at = now()
    where user_id = p_target and status = 'active';
  insert into public.subscriptions (user_id, plan_id, status, current_period_end)
    values (p_target, p_plan, 'active', v_end);

  if p_grant_credits and v_credits > 0 then
    perform public.apply_credit_delta(
      p_target, v_credits, 'subscription', auth.uid(),
      jsonb_build_object('plan', p_plan, 'granted_by_admin', true, 'allowance_cents', v_allow)
    );
  end if;
  return v_end;
end; $$;

-- Mostra/concede QUANTIDADE de créditos (não o R$). monthly_credits é derivado
-- do vale (credit_allowance_cents) ÷ custo_por_credito, e recalculado quando o
-- custo muda. Free só pode comprar o pacote de teste (10 créditos).

create or replace function public.recompute_plan_credits() returns void
language plpgsql security definer set search_path = '' as $$
declare v_cost integer;
begin
  select credit_cost_cents into v_cost from public.platform_settings limit 1;
  v_cost := coalesce(v_cost, 0);
  update public.plans
    set monthly_credits = case
      when v_cost > 0 then floor(credit_allowance_cents::numeric / v_cost)::int
      else 0 end;
end; $$;

-- Recalcula os créditos dos planos quando o custo por crédito muda.
create or replace function public.on_settings_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.recompute_plan_credits();
  return new;
end; $$;

drop trigger if exists settings_recompute_plans on public.platform_settings;
create trigger settings_recompute_plans
  after update on public.platform_settings
  for each row execute function public.on_settings_change();

select public.recompute_plan_credits();

-- Assinar: concede a quantidade de créditos do plano (monthly_credits).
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

  if v_credits > 0 then
    v_new := public.apply_credit_delta(
      auth.uid(), v_credits, 'subscription', null, jsonb_build_object('plan', p_plan)
    );
  else
    select credits into v_new from public.profiles where id = auth.uid();
  end if;
  return v_new;
end; $$;

create or replace function public.admin_grant_subscription(
  p_target uuid, p_plan text, p_days integer, p_grant_credits boolean default true
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_credits integer; v_existing timestamptz; v_end timestamptz;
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

  if p_grant_credits and v_credits > 0 then
    perform public.apply_credit_delta(
      p_target, v_credits, 'subscription', auth.uid(),
      jsonb_build_object('plan', p_plan, 'granted_by_admin', true)
    );
  end if;
  return v_end;
end; $$;

-- Comprar pacote: usuário sem plano pago (Free) só pode o pacote de teste.
create or replace function public.purchase_pack(p_pack text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_credits integer; v_price integer; v_new integer; v_paid boolean;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_active) then
    raise exception 'conta inativa';
  end if;
  select credits, price_cents into v_credits, v_price
    from public.credit_packs where id = p_pack and active;
  if v_credits is null then raise exception 'pacote inválido'; end if;

  select exists (
    select 1 from public.subscriptions s
    join public.plans pl on pl.id = s.plan_id
    where s.user_id = auth.uid() and s.status = 'active' and pl.price_cents > 0
  ) into v_paid;

  if not v_paid and p_pack <> 'pack_10' then
    raise exception 'No plano Free você só pode comprar o pacote de teste (10 créditos). Assine um plano para comprar mais.';
  end if;

  insert into public.credit_purchases (user_id, pack_id, credits, price_cents, status)
    values (auth.uid(), p_pack, v_credits, v_price, 'paid');
  v_new := public.apply_credit_delta(
    auth.uid(), v_credits, 'purchase', null, jsonb_build_object('pack', p_pack)
  );
  return v_new;
end; $$;

-- Relatório de uso de créditos por período (somente admin):
-- créditos consumidos, custo estimado, compras no período e top gastadores.

create or replace function public.admin_usage_report(p_from date, p_to date)
returns jsonb
language plpgsql
security definer set search_path = ''
as $$
declare
  v_cost integer;
  d_end date := p_to + 1; -- intervalo [p_from, p_to] inclusivo
  result jsonb;
begin
  if not public.is_admin(auth.uid()) then raise exception 'forbidden'; end if;

  select credit_cost_cents into v_cost from public.platform_settings limit 1;
  v_cost := coalesce(v_cost, 0);

  select jsonb_build_object(
    'credits_used', coalesce((
      select sum(-delta) from public.credit_ledger
      where reason = 'usage' and created_at >= p_from and created_at < d_end
    ), 0),
    'purchases_cents', coalesce((
      select sum(price_cents) from public.credit_purchases
      where status = 'paid' and created_at >= p_from and created_at < d_end
    ), 0),
    'credit_cost_cents', v_cost,
    'top_spenders', coalesce((
      select jsonb_agg(t) from (
        select p.email as email, sum(-l.delta)::int as credits
        from public.credit_ledger l
        join public.profiles p on p.id = l.user_id
        where l.reason = 'usage' and l.created_at >= p_from and l.created_at < d_end
        group by p.email
        order by sum(-l.delta) desc
        limit 10
      ) t
    ), '[]'::jsonb)
  ) into result;

  return result;
end; $$;

grant execute on function public.admin_usage_report(date, date) to authenticated;

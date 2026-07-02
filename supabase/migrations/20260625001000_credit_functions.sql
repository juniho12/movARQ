-- Fase 3 — funções atômicas de crédito.
-- Chamadas pelas Edge Functions (service role). O decremento é atômico: a
-- condição `credits >= p_amount` no UPDATE evita corrida e saldo negativo.

create function public.spend_credits(p_user uuid, p_amount integer)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  remaining integer;
begin
  update public.profiles
    set credits = credits - p_amount
    where id = p_user and credits >= p_amount
    returning credits into remaining;
  -- NULL quando não havia saldo suficiente (nenhuma linha atualizada).
  return remaining;
end; $$;

-- Devolução de crédito em falha e helper addCredits(userId, n) do §11.
create function public.add_credits(p_user uuid, p_amount integer)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  remaining integer;
begin
  update public.profiles
    set credits = credits + p_amount
    where id = p_user
    returning credits into remaining;
  return remaining;
end; $$;

-- Só o service role (Edge Functions) executa estas funções.
revoke execute on function public.spend_credits(uuid, integer) from public, anon, authenticated;
revoke execute on function public.add_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, integer) to service_role;
grant execute on function public.add_credits(uuid, integer) to service_role;

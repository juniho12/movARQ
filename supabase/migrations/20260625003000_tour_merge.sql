-- Fase 5 — orquestração atômica do modo tour.
-- Marca um segmento como concluído e, se foi o último, reivindica o job para o
-- merge de forma atômica: o UPDATE condicional `status = 'processing'` garante
-- que apenas UM chamador concorrente vença e dispare o merge uma única vez.

create function public.complete_segment_and_maybe_merge(p_segment uuid, p_url text)
returns table (
  should_merge boolean,
  job_id uuid,
  user_id uuid,
  segment_urls text[]
)
language plpgsql
security definer set search_path = ''
as $$
declare
  v_job_id uuid;
  v_user_id uuid;
  v_pending integer;
  v_urls text[];
begin
  -- Conclui o segmento (idempotente: ignora se já estava completed).
  update public.job_segments
    set status = 'completed', output_video_url = p_url
    where id = p_segment and status <> 'completed'
    returning job_id into v_job_id;

  if v_job_id is null then
    select s.job_id into v_job_id
      from public.job_segments s where s.id = p_segment;
  end if;

  if v_job_id is null then
    return; -- segmento inexistente
  end if;

  -- Ainda há segmentos pendentes deste job?
  select count(*) into v_pending
    from public.job_segments s
    where s.job_id = v_job_id and s.status <> 'completed';

  if v_pending > 0 then
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  -- Último segmento: reivindica processing → merging (só um vencedor).
  update public.video_jobs j
    set status = 'merging'
    where j.id = v_job_id and j.status = 'processing'
    returning j.user_id into v_user_id;

  if not found then
    -- Outro chamador já reivindicou (ou job não está mais em processing).
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  select array_agg(s.output_video_url order by s.seq) into v_urls
    from public.job_segments s where s.job_id = v_job_id;

  return query select true, v_job_id, v_user_id, v_urls;
end; $$;

revoke execute on function public.complete_segment_and_maybe_merge(uuid, text) from public, anon, authenticated;
grant execute on function public.complete_segment_and_maybe_merge(uuid, text) to service_role;

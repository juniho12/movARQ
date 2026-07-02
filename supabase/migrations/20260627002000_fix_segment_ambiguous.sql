-- Corrige "column reference job_id is ambiguous" em complete_segment_and_maybe_merge.
-- O RETURNS TABLE declara um OUT param "job_id" que colidia com a coluna
-- job_segments.job_id no RETURNING. Qualificamos as colunas com alias de tabela.

create or replace function public.complete_segment_and_maybe_merge(p_segment uuid, p_url text)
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
  update public.job_segments js
    set status = 'completed', output_video_url = p_url
    where js.id = p_segment and js.status <> 'completed'
    returning js.job_id into v_job_id;

  if v_job_id is null then
    select s.job_id into v_job_id
      from public.job_segments s where s.id = p_segment;
  end if;

  if v_job_id is null then
    return; -- segmento inexistente
  end if;

  select count(*) into v_pending
    from public.job_segments s
    where s.job_id = v_job_id and s.status <> 'completed';

  if v_pending > 0 then
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  update public.video_jobs j
    set status = 'merging'
    where j.id = v_job_id and j.status = 'processing'
    returning j.user_id into v_user_id;

  if not found then
    return query select false, v_job_id, null::uuid, null::text[];
    return;
  end if;

  select array_agg(s.output_video_url order by s.seq) into v_urls
    from public.job_segments s where s.job_id = v_job_id;

  return query select true, v_job_id, v_user_id, v_urls;
end; $$;

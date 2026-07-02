// Edge Function: fal-webhook (Fases 4 e 5 — SINGLE, SEGMENT, MERGE).
// verify_jwt = false (ver config.toml). Protegida pelo ?secret=.
//
// Payload do fal: { request_id, status: "OK"|"ERROR", payload }
//   single/segment: payload = { video: { url }, seed }
//   merge:          payload = { video: { url, ... } }

import { fal } from 'npm:@fal-ai/client';
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET')!;
const FAL_KEY = Deno.env.get('FAL_KEY')!;

const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

interface FalHook {
  status?: string;
  payload?: { video?: { url?: string } };
  error?: unknown;
}

// Marca o job como failed de forma atômica (só o 1º chamador vence) e devolve
// o crédito cobrado: 1 no single, nº de segmentos (= N-1) no tour.
async function failJob(jobId: string, message: string) {
  const { data: rows } = await service
    .from('video_jobs')
    .update({ status: 'failed', error: message })
    .eq('id', jobId)
    .in('status', ['queued', 'processing', 'merging'])
    .select('id, user_id, mode');
  if (!rows || rows.length === 0) return; // já finalizado por outro callback

  const job = rows[0];
  let cost = 1;
  if (job.mode === 'tour') {
    const { count } = await service
      .from('job_segments')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', jobId);
    cost = count ?? 1;
  }
  await service.rpc('add_credits', { p_user: job.user_id, p_amount: cost });
}

// Baixa o MP4 e sobe ao bucket "videos" como saída final do job.
async function finalizeJob(jobId: string, userId: string, videoUrl: string) {
  const res = await fetch(videoUrl);
  if (!res.ok) throw new Error(`download falhou: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());

  const path = `${userId}/${jobId}.mp4`;
  const { error: upErr } = await service.storage
    .from('videos')
    .upload(path, bytes, { contentType: 'video/mp4', upsert: true });
  if (upErr) throw new Error(`upload falhou: ${upErr.message}`);

  await service
    .from('video_jobs')
    .update({ status: 'completed', output_video_url: path, error: null })
    .eq('id', jobId);
}

const ok = () => new Response('ok', { status: 200 });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const type = url.searchParams.get('type');
  const secret = url.searchParams.get('secret');
  const jobId = url.searchParams.get('job');
  const segmentId = url.searchParams.get('segment');

  if (secret !== WEBHOOK_SECRET) {
    return new Response('forbidden', { status: 403 });
  }

  let hook: FalHook;
  try {
    hook = await req.json();
  } catch {
    return new Response('bad request', { status: 400 });
  }

  // ===================== SINGLE =====================
  if (type === 'single') {
    if (!jobId) return new Response('missing job', { status: 400 });

    const { data: job } = await service
      .from('video_jobs')
      .select('id, user_id, status')
      .eq('id', jobId)
      .single();
    if (!job) return new Response('unknown job', { status: 404 });
    if (job.status === 'completed' || job.status === 'failed') return ok();

    if (hook.status !== 'OK') {
      await failJob(jobId, `fal error: ${JSON.stringify(hook.error ?? hook)}`);
      return ok();
    }
    const videoUrl = hook.payload?.video?.url;
    if (!videoUrl) {
      await failJob(jobId, 'fal OK mas sem video.url');
      return ok();
    }
    try {
      await finalizeJob(job.id, job.user_id, videoUrl);
    } catch (e) {
      await failJob(jobId, String(e));
    }
    return ok();
  }

  // ===================== SEGMENT (tour) =====================
  if (type === 'segment') {
    if (!segmentId) return new Response('missing segment', { status: 400 });

    const { data: seg } = await service
      .from('job_segments')
      .select('id, job_id, status, video_jobs!inner(status)')
      .eq('id', segmentId)
      .single();
    if (!seg) return new Response('unknown segment', { status: 404 });

    const jobStatus = (seg.video_jobs as unknown as { status: string }).status;
    if (jobStatus === 'failed' || jobStatus === 'completed') return ok();
    if (seg.status === 'completed') return ok();

    if (hook.status !== 'OK') {
      // Uma falha de segmento derruba o job inteiro.
      await service
        .from('job_segments')
        .update({ status: 'failed' })
        .eq('id', segmentId);
      await failJob(
        seg.job_id,
        `segmento falhou: ${JSON.stringify(hook.error ?? hook)}`,
      );
      return ok();
    }
    const segUrl = hook.payload?.video?.url;
    if (!segUrl) {
      await service
        .from('job_segments')
        .update({ status: 'failed' })
        .eq('id', segmentId);
      await failJob(seg.job_id, 'segmento OK mas sem video.url');
      return ok();
    }

    // Conclui o segmento e, atomicamente, decide se dispara o merge.
    const { data: result, error: rpcErr } = await service.rpc(
      'complete_segment_and_maybe_merge',
      { p_segment: segmentId, p_url: segUrl },
    );
    if (rpcErr) {
      await failJob(seg.job_id, `rpc falhou: ${rpcErr.message}`);
      return ok();
    }
    const row = Array.isArray(result) ? result[0] : result;
    if (!row?.should_merge) return ok();

    const urls: string[] = row.segment_urls ?? [];

    // Tour de 2 fotos = 1 segmento: não há o que juntar, ele já é o vídeo final.
    if (urls.length === 1) {
      try {
        await finalizeJob(row.job_id, row.user_id, urls[0]);
      } catch (e) {
        await failJob(row.job_id, String(e));
      }
      return ok();
    }

    // 2+ segmentos: submete o merge na ordem.
    try {
      fal.config({ credentials: FAL_KEY });
      await fal.queue.submit('fal-ai/ffmpeg-api/merge-videos', {
        input: { video_urls: urls },
        webhookUrl:
          `${SUPABASE_URL}/functions/v1/fal-webhook` +
          `?type=merge&job=${row.job_id}&secret=${WEBHOOK_SECRET}`,
      });
    } catch (e) {
      await failJob(row.job_id, `falha ao submeter merge: ${String(e)}`);
    }
    return ok();
  }

  // ===================== MERGE (tour) =====================
  if (type === 'merge') {
    if (!jobId) return new Response('missing job', { status: 400 });

    const { data: job } = await service
      .from('video_jobs')
      .select('id, user_id, status')
      .eq('id', jobId)
      .single();
    if (!job) return new Response('unknown job', { status: 404 });
    if (job.status === 'completed' || job.status === 'failed') return ok();

    if (hook.status !== 'OK') {
      await failJob(jobId, `merge error: ${JSON.stringify(hook.error ?? hook)}`);
      return ok();
    }
    const videoUrl = hook.payload?.video?.url;
    if (!videoUrl) {
      await failJob(jobId, 'merge OK mas sem video.url');
      return ok();
    }
    try {
      await finalizeJob(job.id, job.user_id, videoUrl);
    } catch (e) {
      await failJob(jobId, String(e));
    }
    return ok();
  }

  return new Response('unknown type', { status: 400 });
});

// Edge Function: generate-video (Fases 3 e 5 — modos SINGLE e TOUR).
// Exige JWT (verify_jwt = true, padrão). Sobe o job, decrementa crédito de
// forma atômica e submete a geração ao fal com webhook → fal-webhook.

import { fal } from 'npm:@fal-ai/client';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';
import {
  LIGHT_PROMPTS,
  MOVEMENT_PROMPTS,
  TOUR_PROMPT,
  TOUR_PROMPT_NIGHT,
} from '../_shared/prompts.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const FAL_KEY = Deno.env.get('FAL_KEY')!;
const FAL_MODEL = Deno.env.get('FAL_MODEL')!;
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET')!;

const SINGLE_DURATION = '8';
const LIGHT_DURATION = '10'; // transição de luz mais longa
const TOUR_DURATION = '5'; // transição curta entre 2 frames
const SIGNED_URL_TTL = 3600; // 1h — folga para o fal baixar os frames.
const MAX_PHOTOS = 5;

// Multiplicador de créditos por resolução (acompanha o custo real no fal:
// custo ∝ área de pixels). 480p=1×, 720p≈2×, 1080p≈5×.
const RES_MULTIPLIER: Record<string, number> = {
  '480p': 1,
  '720p': 2,
  '1080p': 5,
};
const DEFAULT_RESOLUTION = '480p';

interface Body {
  mode: 'single' | 'tour' | 'light';
  image_paths: string[];
  movement_type?: string;
  direction?: string; // light: day_to_night | night_to_day
  lighting?: string; // tour: day | night
  resolution?: string;
}

function webhookUrl(params: Record<string, string>): string {
  const q = new URLSearchParams({ ...params, secret: WEBHOOK_SECRET });
  return `${SUPABASE_URL}/functions/v1/fal-webhook?${q}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // --- Autenticação do usuário ---
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'missing authorization' }, 401);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
  } = await userClient.auth.getUser();
  if (!user) return json({ error: 'unauthorized' }, 401);

  // --- Validação do payload ---
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  const { mode, image_paths, movement_type, direction } = body;
  const resolution = body.resolution ?? DEFAULT_RESOLUTION;

  if (mode !== 'single' && mode !== 'tour' && mode !== 'light') {
    return json({ error: 'invalid mode' }, 400);
  }
  if (!(resolution in RES_MULTIPLIER)) {
    return json({ error: 'resolução inválida' }, 400);
  }
  if (!Array.isArray(image_paths) || image_paths.length === 0) {
    return json({ error: 'sem imagens' }, 400);
  }
  if ((mode === 'single' || mode === 'light') && image_paths.length !== 1) {
    return json({ error: 'este modo requer exatamente 1 foto' }, 400);
  }
  if (mode === 'tour' && (image_paths.length < 2 || image_paths.length > MAX_PHOTOS)) {
    return json({ error: 'tour requer de 2 a 5 fotos' }, 400);
  }
  if (mode === 'single' && (!movement_type || !(movement_type in MOVEMENT_PROMPTS))) {
    return json({ error: 'movement_type inválido' }, 400);
  }
  if (mode === 'light' && (!direction || !(direction in LIGHT_PROMPTS))) {
    return json({ error: 'direction inválido' }, 400);
  }
  // Todos os caminhos têm que pertencer ao próprio usuário.
  if (!image_paths.every((p) => p.startsWith(`${user.id}/`))) {
    return json({ error: 'caminho de imagem inválido' }, 403);
  }

  const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Controle de acesso: conta bloqueada (membro ou dono) não gera.
  const { data: prof } = await service
    .from('profiles')
    .select('is_active, owner_id')
    .eq('id', user.id)
    .single();
  if (prof && prof.is_active === false) {
    return json({ error: 'conta inativa' }, 403);
  }
  if (prof?.owner_id) {
    const { data: owner } = await service
      .from('profiles')
      .select('is_active')
      .eq('id', prof.owner_id)
      .single();
    if (owner && owner.is_active === false) {
      return json({ error: 'conta inativa' }, 403);
    }
  }

  const baseSegments = mode === 'tour' ? image_paths.length - 1 : 1;
  const cost = baseSegments * RES_MULTIPLIER[resolution];

  // --- Decremento atômico de crédito ---
  const { data: remaining, error: spendErr } = await service.rpc('spend_credits', {
    p_user: user.id,
    p_amount: cost,
  });
  if (spendErr) return json({ error: 'falha ao debitar crédito' }, 500);
  if (remaining === null) return json({ error: 'créditos insuficientes' }, 402);

  const refund = async () => {
    await service.rpc('add_credits', { p_user: user.id, p_amount: cost });
  };

  // --- Signed URLs dos frames ---
  const { data: signedList, error: signErr } = await service.storage
    .from('renders')
    .createSignedUrls(image_paths, SIGNED_URL_TTL);
  if (signErr || !signedList || signedList.some((s) => !s.signedUrl)) {
    await refund();
    return json({ error: 'falha ao gerar signed urls' }, 500);
  }
  const urls = signedList.map((s) => s.signedUrl!);

  fal.config({ credentials: FAL_KEY });

  // ============== SINGLE / LIGHT (1 foto, sem merge) ==============
  if (mode === 'single' || mode === 'light') {
    const isLight = mode === 'light';
    const prompt = isLight ? LIGHT_PROMPTS[direction!] : MOVEMENT_PROMPTS[movement_type!];
    const mv = isLight ? direction : movement_type; // guardado em movement_type

    const { data: job, error: jobErr } = await service
      .from('video_jobs')
      .insert({
        user_id: user.id,
        mode,
        source_image_urls: image_paths,
        prompt,
        movement_type: mv,
        model: FAL_MODEL,
        resolution,
        status: 'processing',
      })
      .select('id')
      .single();
    if (jobErr || !job) {
      await refund();
      return json({ error: 'falha ao criar job' }, 500);
    }

    try {
      await fal.queue.submit(FAL_MODEL, {
        input: {
          image_url: urls[0],
          prompt,
          resolution,
          duration: isLight ? LIGHT_DURATION : SINGLE_DURATION,
          generate_audio: false,
          camera_fixed: false,
        },
        webhookUrl: webhookUrl({ type: 'single', job: job.id }),
      });
    } catch (e) {
      await refund();
      await service
        .from('video_jobs')
        .update({ status: 'failed', error: String(e) })
        .eq('id', job.id);
      return json({ error: 'falha ao submeter ao provedor' }, 500);
    }

    return json({ job_id: job.id }, 200);
  }

  // ====================== TOUR ======================
  const tourPrompt = body.lighting === 'night' ? TOUR_PROMPT_NIGHT : TOUR_PROMPT;
  const { data: job, error: jobErr } = await service
    .from('video_jobs')
    .insert({
      user_id: user.id,
      mode: 'tour',
      source_image_urls: image_paths,
      prompt: tourPrompt,
      movement_type: body.lighting === 'night' ? 'night' : 'day',
      model: FAL_MODEL,
      resolution,
      status: 'processing',
    })
    .select('id')
    .single();
  if (jobErr || !job) {
    await refund();
    return json({ error: 'falha ao criar job' }, 500);
  }

  // N-1 segmentos: foto[i] (start) → foto[i+1] (end).
  const segmentRows = urls.slice(0, -1).map((_, i) => ({
    job_id: job.id,
    seq: i,
    start_image_url: image_paths[i],
    end_image_url: image_paths[i + 1],
    status: 'queued',
  }));
  const { data: segments, error: segErr } = await service
    .from('job_segments')
    .insert(segmentRows)
    .select('id, seq');
  if (segErr || !segments) {
    await refund();
    await service
      .from('video_jobs')
      .update({ status: 'failed', error: 'falha ao criar segmentos' })
      .eq('id', job.id);
    return json({ error: 'falha ao criar segmentos' }, 500);
  }

  // Submete cada segmento ao fal.
  try {
    for (const seg of segments) {
      const { request_id } = await fal.queue.submit(FAL_MODEL, {
        input: {
          image_url: urls[seg.seq],
          end_image_url: urls[seg.seq + 1],
          prompt: tourPrompt,
          resolution,
          duration: TOUR_DURATION,
          generate_audio: false,
          camera_fixed: false,
        },
        webhookUrl: webhookUrl({ type: 'segment', segment: seg.id }),
      });
      await service
        .from('job_segments')
        .update({ status: 'processing', fal_request_id: request_id })
        .eq('id', seg.id);
    }
  } catch (e) {
    await refund();
    await service
      .from('job_segments')
      .update({ status: 'failed' })
      .eq('job_id', job.id)
      .neq('status', 'completed');
    await service
      .from('video_jobs')
      .update({ status: 'failed', error: String(e) })
      .eq('id', job.id);
    return json({ error: 'falha ao submeter segmentos' }, 500);
  }

  return json({ job_id: job.id }, 200);
});

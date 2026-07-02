// Edge Function: public-presentation (verify_jwt = false).
// Serve UMA apresentação para o cliente final (sem login), via token de share.
// Valida token + expiração e devolve os slides com URLs assinadas (service role).
// Não expõe nada além da apresentação daquele token.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const SIGN_TTL = 60 * 60 * 12; // 12h de validade das URLs assinadas

interface Slide {
  type: 'cover' | 'image' | 'video';
  url?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  let token: string | undefined;
  try {
    ({ token } = await req.json());
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (!token) return json({ error: 'missing token' }, 400);

  // --- Valida o token + expiração ---
  const { data: share } = await service
    .from('presentation_shares')
    .select('presentation_id, expires_at')
    .eq('id', token)
    .single();
  if (!share) return json({ error: 'not_found' }, 404);
  if (new Date(share.expires_at).getTime() < Date.now()) {
    return json({ error: 'expired' }, 410);
  }

  const { data: pres } = await service
    .from('presentations')
    .select('*')
    .eq('id', share.presentation_id)
    .single();
  if (!pres) return json({ error: 'not_found' }, 404);

  // --- Modo ordenado (items) ---
  const items: Array<{ type: string; path?: string; job_id?: string }> =
    pres.items ?? [];
  if (items.length > 0) {
    const imagePaths = items
      .filter((it) => it.type === 'image' && it.path)
      .map((it) => it.path as string);
    const jobIds = items
      .filter((it) => it.type === 'video' && it.job_id)
      .map((it) => it.job_id as string);

    const imgMap: Record<string, string> = {};
    if (imagePaths.length > 0) {
      const { data } = await service.storage
        .from('renders')
        .createSignedUrls(imagePaths, SIGN_TTL);
      data?.forEach((d) => {
        if (d.path && d.signedUrl) imgMap[d.path] = d.signedUrl;
      });
    }
    const vidMap: Record<string, string> = {};
    if (jobIds.length > 0) {
      const { data: js } = await service
        .from('video_jobs')
        .select('id, status, output_video_url')
        .in('id', jobIds);
      for (const j of js ?? []) {
        if (j.status !== 'completed' || !j.output_video_url) continue;
        const { data } = await service.storage
          .from('videos')
          .createSignedUrl(j.output_video_url, SIGN_TTL);
        if (data?.signedUrl) vidMap[j.id] = data.signedUrl;
      }
    }
    const orderedSlides: Slide[] = [{ type: 'cover' }];
    for (const it of items) {
      if (it.type === 'image' && it.path && imgMap[it.path]) {
        orderedSlides.push({ type: 'image', url: imgMap[it.path] });
      } else if (it.type === 'video' && it.job_id && vidMap[it.job_id]) {
        orderedSlides.push({ type: 'video', url: vidMap[it.job_id] });
      }
    }
    return json({
      title: pres.title || 'Apresentação',
      client: pres.client || '',
      logoUrl: pres.logo_url,
      slides: orderedSlides,
    });
  }

  // --- Modo legado (capa → renders → vídeos) ---
  let jobs: Array<{
    id: string;
    status: string;
    source_image_urls: string[] | null;
    output_video_url: string | null;
  }> = [];
  if (pres.video_job_ids?.length) {
    const { data } = await service
      .from('video_jobs')
      .select('id, status, source_image_urls, output_video_url')
      .in('id', pres.video_job_ids);
    jobs = data ?? [];
  }
  const ordered = (pres.video_job_ids ?? [])
    .map((id: string) => jobs.find((j) => j.id === id))
    .filter((j: unknown): j is (typeof jobs)[number] => Boolean(j));

  const renderPaths: string[] = [
    ...ordered.flatMap((j) => j.source_image_urls ?? []),
    ...(pres.extra_render_paths ?? []),
  ];
  const imageUrls: string[] = [];
  if (renderPaths.length > 0) {
    const { data } = await service.storage
      .from('renders')
      .createSignedUrls(renderPaths, SIGN_TTL);
    data?.forEach((d) => d.signedUrl && imageUrls.push(d.signedUrl));
  }

  const videoUrls: string[] = [];
  for (const j of ordered) {
    if (j.status !== 'completed' || !j.output_video_url) continue;
    const { data } = await service.storage
      .from('videos')
      .createSignedUrl(j.output_video_url, SIGN_TTL);
    if (data?.signedUrl) videoUrls.push(data.signedUrl);
  }

  const slides: Slide[] = [
    { type: 'cover' },
    ...imageUrls.map((url): Slide => ({ type: 'image', url })),
    ...videoUrls.map((url): Slide => ({ type: 'video', url })),
  ];

  return json({
    title: pres.title || 'Apresentação',
    client: pres.client || '',
    logoUrl: pres.logo_url,
    slides,
  });
});

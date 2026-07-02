import { supabase } from './supabase';
import type { PdfVideo } from './pdf';
import type { PresentationItem, VideoJob } from './types';

const WATCH_TTL = 60 * 60 * 24 * 30; // 30 dias — link durável no PDF
const SIGN_TTL = 3600;

export type Slide =
  | { type: 'cover' }
  | { type: 'image'; url: string }
  | { type: 'video'; url: string };

export interface PresentationSlides {
  title: string;
  client: string;
  logoUrl: string | null;
  slides: Slide[];
}

// Monta os slides para o modo apresentação.
// Se houver `items` (ordem definida pelo usuário), respeita a ordem; senão usa
// o layout legado (capa → todos os renders → todos os vídeos).
export async function loadPresentationSlides(p: {
  title: string;
  client: string | null;
  logo_url: string | null;
  video_job_ids: string[];
  extra_render_paths: string[];
  items?: PresentationItem[];
}): Promise<PresentationSlides> {
  const meta = {
    title: p.title || 'Apresentação',
    client: p.client ?? '',
    logoUrl: p.logo_url,
  };

  // --- Modo ordenado (items) ---
  if (p.items && p.items.length > 0) {
    const imagePaths = p.items
      .filter((it): it is { type: 'image'; path: string } => it.type === 'image')
      .map((it) => it.path);
    const jobIds = p.items
      .filter((it): it is { type: 'video'; job_id: string } => it.type === 'video')
      .map((it) => it.job_id);

    const imgMap: Record<string, string> = {};
    if (imagePaths.length > 0) {
      const { data } = await supabase.storage
        .from('renders')
        .createSignedUrls(imagePaths, SIGN_TTL);
      data?.forEach((d) => {
        if (d.path && d.signedUrl) imgMap[d.path] = d.signedUrl;
      });
    }

    const vidMap: Record<string, string> = {};
    if (jobIds.length > 0) {
      const { data: js } = await supabase
        .from('video_jobs')
        .select('id, status, output_video_url')
        .in('id', jobIds);
      for (const j of js ?? []) {
        if (j.status !== 'completed' || !j.output_video_url) continue;
        const { data } = await supabase.storage
          .from('videos')
          .createSignedUrl(j.output_video_url, SIGN_TTL);
        if (data?.signedUrl) vidMap[j.id] = data.signedUrl;
      }
    }

    const slides: Slide[] = [{ type: 'cover' }];
    for (const it of p.items) {
      if (it.type === 'image' && imgMap[it.path]) {
        slides.push({ type: 'image', url: imgMap[it.path] });
      } else if (it.type === 'video' && vidMap[it.job_id]) {
        slides.push({ type: 'video', url: vidMap[it.job_id] });
      }
    }
    return { ...meta, slides };
  }

  // --- Modo legado ---
  let jobs: VideoJob[] = [];
  if (p.video_job_ids.length > 0) {
    const { data } = await supabase
      .from('video_jobs')
      .select('*')
      .in('id', p.video_job_ids);
    jobs = data ?? [];
  }
  const ordered = p.video_job_ids
    .map((id) => jobs.find((j) => j.id === id))
    .filter((j): j is VideoJob => Boolean(j));

  // Renders (dos jobs + extras) → imagens assinadas.
  const renderPaths = [
    ...ordered.flatMap((j) => j.source_image_urls ?? []),
    ...p.extra_render_paths,
  ];
  const imageUrls: string[] = [];
  if (renderPaths.length > 0) {
    const { data } = await supabase.storage
      .from('renders')
      .createSignedUrls(renderPaths, SIGN_TTL);
    data?.forEach((d) => d.signedUrl && imageUrls.push(d.signedUrl));
  }

  // Vídeos concluídos → urls assinadas.
  const videoUrls: string[] = [];
  for (const j of ordered) {
    if (j.status !== 'completed' || !j.output_video_url) continue;
    const { data } = await supabase.storage
      .from('videos')
      .createSignedUrl(j.output_video_url, SIGN_TTL);
    if (data?.signedUrl) videoUrls.push(data.signedUrl);
  }

  const slides: Slide[] = [
    { type: 'cover' },
    ...imageUrls.map((url): Slide => ({ type: 'image', url })),
    ...videoUrls.map((url): Slide => ({ type: 'video', url })),
  ];

  return {
    title: p.title || 'Apresentação',
    client: p.client ?? '',
    logoUrl: p.logo_url,
    slides,
  };
}

// Monta e baixa o PDF de uma apresentação a partir dos jobs + renders extras.
// Reusado tanto na criação quanto ao re-exportar da lista.
export async function exportPresentationPdf(opts: {
  title: string;
  client: string;
  logoUrl?: string | null;
  videoJobIds: string[];
  extraRenderPaths: string[];
}): Promise<void> {
  // Busca os jobs e preserva a ordem de seleção.
  let jobs: VideoJob[] = [];
  if (opts.videoJobIds.length > 0) {
    const { data } = await supabase
      .from('video_jobs')
      .select('*')
      .in('id', opts.videoJobIds);
    jobs = data ?? [];
  }
  const ordered = opts.videoJobIds
    .map((id) => jobs.find((j) => j.id === id))
    .filter((j): j is VideoJob => Boolean(j));

  // Renders: dos jobs + extras (todos no bucket renders).
  const renderPaths = [
    ...ordered.flatMap((j) => j.source_image_urls ?? []),
    ...opts.extraRenderPaths,
  ];
  const renderUrls: string[] = [];
  if (renderPaths.length > 0) {
    const { data } = await supabase.storage
      .from('renders')
      .createSignedUrls(renderPaths, SIGN_TTL);
    data?.forEach((d) => d.signedUrl && renderUrls.push(d.signedUrl));
  }

  // Vídeos: link durável + poster (1ª foto do job).
  const videos: PdfVideo[] = [];
  for (const j of ordered) {
    if (j.status !== 'completed' || !j.output_video_url) continue;
    const { data: w } = await supabase.storage
      .from('videos')
      .createSignedUrl(j.output_video_url, WATCH_TTL);
    if (!w?.signedUrl) continue;
    let poster: string | null = null;
    const first = j.source_image_urls?.[0];
    if (first) {
      const { data: p } = await supabase.storage
        .from('renders')
        .createSignedUrl(first, SIGN_TTL);
      poster = p?.signedUrl ?? null;
    }
    videos.push({
      label: `${j.mode === 'tour' ? 'Tour' : 'Single'} · ${new Date(
        j.created_at,
      ).toLocaleDateString('pt-BR')}`,
      posterUrl: poster,
      watchUrl: w.signedUrl,
    });
  }

  const { buildPresentationPdf } = await import('./pdf');
  await buildPresentationPdf({
    title: opts.title || 'Apresentação',
    client: opts.client,
    logoUrl: opts.logoUrl,
    renders: renderUrls,
    videos,
    fileName: `${(opts.title || 'apresentacao')
      .toLowerCase()
      .replace(/\s+/g, '-')}.pdf`,
  });
}

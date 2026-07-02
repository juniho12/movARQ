// Download direto (força o salvamento mesmo com URL assinada cross-origin) e
// conversão MP4 → GIF feita no próprio navegador (gif.js, carregado sob demanda).

function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function downloadBlob(blob: Blob, filename: string) {
  const obj = URL.createObjectURL(blob);
  triggerDownload(obj, filename);
  setTimeout(() => URL.revokeObjectURL(obj), 5000);
}

export async function downloadUrl(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download falhou: ${res.status}`);
  downloadBlob(await res.blob(), filename);
}

// Normaliza uma imagem para JPEG "limpo" antes de enviar ao provedor de vídeo:
// achata transparência (fundo branco), converte para RGB/sRGB via canvas,
// reduz o tamanho e usa dimensões pares. Evita 422 do modelo com PNG alpha,
// CMYK, perfis de cor incomuns ou imagens enormes.
export async function normalizeImageToJpeg(
  file: File,
  maxDim = 1600,
  quality = 0.9,
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('falha ao ler a imagem'));
      im.src = url;
    });

    const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    let w = Math.round(img.naturalWidth * ratio);
    let h = Math.round(img.naturalHeight * ratio);
    w -= w % 2; // dimensões pares
    h -= h % 2;
    w = Math.max(2, w);
    h = Math.max(2, h);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; // achata alpha em branco
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    if (!blob) throw new Error('falha ao normalizar a imagem');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = time;
  });
}

// Carrega uma imagem por URL como objeto same-origin (evita "taint" no canvas).
async function loadImageObjUrl(url: string): Promise<HTMLImageElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`falha ao carregar imagem: ${res.status}`);
  const objUrl = URL.createObjectURL(await res.blob());
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('falha ao decodificar imagem'));
      im.src = objUrl;
    });
  } finally {
    // objUrl é revogado depois; mantém vivo até o onload já ocorrer.
    setTimeout(() => URL.revokeObjectURL(objUrl), 10000);
  }
}

// Desenha o logo no canto inferior direito do canvas (marca d'água).
function drawLogo(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  w: number,
  h: number,
) {
  const pad = Math.round(w * 0.03);
  const lw = Math.round(w * 0.18);
  const lh = Math.round((logo.naturalHeight / logo.naturalWidth) * lw);
  ctx.globalAlpha = 0.9;
  ctx.drawImage(logo, w - lw - pad, h - lh - pad, lw, lh);
  ctx.globalAlpha = 1;
}

// Converte um MP4 (URL) em GIF capturando frames a `fps`, reescalando até maxWidth.
// Se `logoUrl` for passado, embute o logo no canto inferior direito.
export async function mp4ToGif(
  videoUrl: string,
  opts: {
    fps?: number;
    maxWidth?: number;
    logoUrl?: string | null;
    onProgress?: (p: number) => void;
  } = {},
): Promise<Blob> {
  const fps = opts.fps ?? 10;
  const maxWidth = opts.maxWidth ?? 480;
  const logo = opts.logoUrl ? await loadImageObjUrl(opts.logoUrl) : null;

  const [{ default: GIF }, workerMod] = await Promise.all([
    import('gif.js'),
    import('gif.js/dist/gif.worker.js?url'),
  ]);

  // Carrega o vídeo como object URL (same-origin → canvas não fica "tainted").
  const res = await fetch(videoUrl);
  if (!res.ok) throw new Error(`download falhou: ${res.status}`);
  const objUrl = URL.createObjectURL(await res.blob());

  const video = document.createElement('video');
  video.src = objUrl;
  video.muted = true;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('falha ao ler o vídeo'));
  });

  const scale = Math.min(1, maxWidth / video.videoWidth);
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const gif = new GIF({
    workers: 2,
    quality: 10,
    width: w,
    height: h,
    workerScript: workerMod.default,
  });
  if (opts.onProgress) gif.on('progress', opts.onProgress);

  const delay = Math.round(1000 / fps);
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  for (let t = 0; t < duration; t += 1 / fps) {
    await seek(video, t);
    ctx.drawImage(video, 0, 0, w, h);
    if (logo) drawLogo(ctx, logo, w, h);
    gif.addFrame(ctx, { copy: true, delay });
  }

  const blob = await new Promise<Blob>((resolve) => {
    gif.on('finished', (b) => resolve(b));
    gif.render();
  });

  URL.revokeObjectURL(objUrl);
  return blob;
}

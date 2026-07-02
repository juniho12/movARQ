import { jsPDF } from 'jspdf';

// Gera o PDF da apresentação no navegador (download direto). PDF não reproduz
// vídeo, então cada vídeo entra como poster + link clicável para assistir online.

export interface PdfVideo {
  label: string;
  posterUrl?: string | null; // imagem (renders) usada como poster
  watchUrl: string; // link durável para o MP4
}

export interface PresentationSpec {
  title: string;
  client: string;
  logoUrl?: string | null; // logo (bucket público branding)
  renders: string[]; // URLs de imagens (renders)
  videos: PdfVideo[];
  fileName?: string;
}

interface LoadedImage {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

function dataUrlSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = dataUrl;
  });
}

// Baixa a imagem (evita canvas/taint) e devolve dataURL + dimensões.
async function loadImage(url: string): Promise<LoadedImage | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await blobToDataUrl(blob);
    const { width, height } = await dataUrlSize(dataUrl);
    const format: 'JPEG' | 'PNG' = blob.type.includes('png') ? 'PNG' : 'JPEG';
    return { dataUrl, format, width, height };
  } catch {
    return null;
  }
}

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 40;
const CONTENT_W = A4.w - MARGIN * 2;

// Encaixa (w,h) dentro de (maxW,maxH) preservando proporção.
function fit(w: number, h: number, maxW: number, maxH: number) {
  const ratio = Math.min(maxW / w, maxH / h);
  return { w: w * ratio, h: h * ratio };
}

export async function buildPresentationPdf(spec: PresentationSpec): Promise<void> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  // ---------------- Capa ----------------
  let y = 110;
  if (spec.logoUrl) {
    const logo = await loadImage(spec.logoUrl);
    if (logo) {
      const size = fit(logo.width, logo.height, 200, 90);
      doc.addImage(logo.dataUrl, logo.format, (A4.w - size.w) / 2, 70, size.w, size.h);
      y = 70 + size.h + 50;
    }
  }

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.text(spec.title || 'Apresentação', A4.w / 2, y, { align: 'center', maxWidth: CONTENT_W });

  if (spec.client) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(14);
    doc.setTextColor(107, 114, 128);
    doc.text(spec.client, A4.w / 2, y + 30, { align: 'center' });
  }

  doc.setFontSize(10);
  doc.setTextColor(156, 163, 175);
  doc.text(
    new Date().toLocaleDateString('pt-BR'),
    A4.w / 2,
    A4.h - MARGIN,
    { align: 'center' },
  );

  // ---------------- Renders ----------------
  let renderIndex = 0;
  for (const url of spec.renders) {
    const img = await loadImage(url);
    if (!img) continue;
    renderIndex++;
    doc.addPage();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(17, 24, 39);
    doc.text(`Render ${renderIndex}`, MARGIN, MARGIN + 4);

    const box = fit(img.width, img.height, CONTENT_W, A4.h - MARGIN * 2 - 30);
    const x = (A4.w - box.w) / 2;
    doc.addImage(img.dataUrl, img.format, x, MARGIN + 20, box.w, box.h);
  }

  // ---------------- Vídeos ----------------
  if (spec.videos.length > 0) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(17, 24, 39);
    doc.text('Vídeos', MARGIN, MARGIN + 10);

    let vy = MARGIN + 40;
    const posterW = 220;
    const posterH = 124;

    for (const v of spec.videos) {
      if (vy + posterH > A4.h - MARGIN) {
        doc.addPage();
        vy = MARGIN + 10;
      }

      if (v.posterUrl) {
        const poster = await loadImage(v.posterUrl);
        if (poster) {
          const box = fit(poster.width, poster.height, posterW, posterH);
          doc.addImage(poster.dataUrl, poster.format, MARGIN, vy, box.w, box.h);
        }
      }

      const tx = MARGIN + posterW + 20;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(17, 24, 39);
      doc.text(v.label, tx, vy + 24, { maxWidth: CONTENT_W - posterW - 20 });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(37, 99, 235);
      doc.textWithLink('▶  Assistir ao vídeo', tx, vy + 50, { url: v.watchUrl });

      vy += posterH + 28;
    }
  }

  doc.save(spec.fileName || 'apresentacao.pdf');
}

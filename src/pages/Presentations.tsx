import { useEffect, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useProfile } from '../lib/useProfile';
import { Spinner } from '../components/Loading';
import type { PresentationItem, VideoJob } from '../lib/types';

interface LocalItem {
  key: string;
  type: 'video' | 'image';
  jobId?: string; // video
  path?: string; // imagem já no storage (render do job)
  file?: File; // imagem a subir
  objUrl?: string; // preview de upload
  thumbPath?: string; // caminho no storage para thumbnail
  label: string;
}

export default function Presentations() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const { profile } = useProfile();
  const userId = session!.user.id;

  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [items, setItems] = useState<LocalItem[]>([]);
  const [title, setTitle] = useState('');
  const [client, setClient] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from('video_jobs')
      .select('*')
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (!active) return;
        if (data) setJobs(data);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Assina thumbnails (caminhos no bucket renders) usados nos jobs e itens.
  useEffect(() => {
    const paths = new Set<string>();
    jobs.forEach((j) => j.source_image_urls?.[0] && paths.add(j.source_image_urls[0]));
    items.forEach((it) => it.thumbPath && paths.add(it.thumbPath));
    const missing = [...paths].filter((p) => !(p in thumbs));
    if (missing.length === 0) return;
    supabase.storage
      .from('renders')
      .createSignedUrls(missing, 3600)
      .then(({ data }) => {
        if (!data) return;
        setThumbs((prev) => {
          const next = { ...prev };
          for (const d of data) if (d.path && d.signedUrl) next[d.path] = d.signedUrl;
          return next;
        });
      });
  }, [jobs, items, thumbs]);

  useEffect(() => {
    return () => items.forEach((it) => it.objUrl && URL.revokeObjectURL(it.objUrl));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addJob(job: VideoJob) {
    const date = new Date(job.created_at).toLocaleDateString('pt-BR');
    const renders: LocalItem[] = (job.source_image_urls ?? []).map((path) => ({
      key: crypto.randomUUID(),
      type: 'image',
      path,
      thumbPath: path,
      label: 'Render',
    }));
    const video: LocalItem = {
      key: crypto.randomUUID(),
      type: 'video',
      jobId: job.id,
      thumbPath: job.source_image_urls?.[0],
      label: `Vídeo · ${date}`,
    };
    setItems((prev) => [...prev, ...renders, video]);
  }

  function onPickImages(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    if (e.target) e.target.value = '';
    const valid = picked.filter((f) => f.type === 'image/jpeg' || f.type === 'image/png');
    setItems((prev) => [
      ...prev,
      ...valid.map((file) => ({
        key: crypto.randomUUID(),
        type: 'image' as const,
        file,
        objUrl: URL.createObjectURL(file),
        label: 'Imagem',
      })),
    ]);
  }

  function removeItem(key: string) {
    setItems((prev) => {
      const t = prev.find((i) => i.key === key);
      if (t?.objUrl) URL.revokeObjectURL(t.objUrl);
      return prev.filter((i) => i.key !== key);
    });
  }

  function reorder(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setItems(next);
  }

  function thumbOf(it: LocalItem): string | undefined {
    if (it.objUrl) return it.objUrl;
    if (it.thumbPath) return thumbs[it.thumbPath];
    return undefined;
  }

  const canSave = items.length > 0 && !busy;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const folder = crypto.randomUUID();
      let uploadIdx = 0;
      const stored: PresentationItem[] = [];
      const extraPaths: string[] = [];
      const videoJobIds: string[] = [];

      for (const it of items) {
        if (it.type === 'video' && it.jobId) {
          stored.push({ type: 'video', job_id: it.jobId });
          if (!videoJobIds.includes(it.jobId)) videoJobIds.push(it.jobId);
        } else if (it.type === 'image') {
          let path = it.path;
          if (!path && it.file) {
            const ext = it.file.type === 'image/png' ? 'png' : 'jpg';
            path = `${userId}/presentations/${folder}/${uploadIdx++}.${ext}`;
            const { error: upErr } = await supabase.storage
              .from('renders')
              .upload(path, it.file, { contentType: it.file.type, upsert: false });
            if (upErr) throw new Error(upErr.message);
            extraPaths.push(path);
          }
          if (path) stored.push({ type: 'image', path });
        }
      }

      const { error: insErr } = await supabase.from('presentations').insert({
        user_id: userId,
        title: title.trim() || 'Apresentação',
        client: client.trim() || null,
        logo_url: profile?.logo_url ?? null,
        video_job_ids: videoJobIds,
        extra_render_paths: extraPaths,
        items: stored,
      });
      if (insErr) throw new Error(insErr.message);

      navigate('/app/presentations');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'falha ao salvar');
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-white">Criar apresentação</h1>
        <Link to="/app/presentations" className="text-sm text-gray-400 hover:text-gray-200">
          Voltar
        </Link>
      </header>

      <div className="grid gap-3 md:grid-cols-2">
        <input
          placeholder="Título da apresentação"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
        />
        <input
          placeholder="Nome do cliente"
          value={client}
          onChange={(e) => setClient(e.target.value)}
          className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
        />
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-gray-800 bg-gray-900/40 p-3">
        <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded bg-white">
          {profile?.logo_url ? (
            <img src={profile.logo_url} alt="Logo" className="h-full w-full object-contain" />
          ) : (
            <span className="text-[10px] text-gray-400">logo</span>
          )}
        </div>
        <p className="text-xs text-gray-400">
          {profile?.logo_url
            ? 'Logo do cliente na capa da apresentação.'
            : 'Sem logo definido. '}
          {!profile?.logo_url && (
            <Link to="/app/profile" className="text-white underline">
              Definir no Perfil
            </Link>
          )}
        </p>
      </div>

      {/* Conteúdo ordenado */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">
          Conteúdo da apresentação{' '}
          <span className="text-xs font-normal text-gray-500">
            (arraste ou use ▲▼ para ordenar)
          </span>
        </p>
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-800 p-6 text-center text-sm text-gray-500">
            Adicione vídeos e imagens abaixo. A capa é gerada automaticamente.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((it, i) => (
              <li
                key={it.key}
                draggable
                onDragStart={() => setDragIndex(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) reorder(dragIndex, i);
                  setDragIndex(null);
                }}
                className={`flex cursor-grab items-center gap-3 rounded-lg border border-gray-800 bg-gray-900/50 p-2 ${
                  dragIndex === i ? 'opacity-50' : ''
                }`}
              >
                <span className="w-5 text-center text-xs text-gray-500">{i + 1}</span>
                <div className="relative h-10 w-14 overflow-hidden rounded bg-gray-800">
                  {thumbOf(it) && (
                    <img src={thumbOf(it)} alt="" className="h-full w-full object-cover" />
                  )}
                  {it.type === 'video' && (
                    <span className="absolute inset-0 flex items-center justify-center text-white">
                      ▶
                    </span>
                  )}
                </div>
                <span className="flex-1 text-sm text-gray-300">{it.label}</span>
                <div className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => reorder(i, i - 1)}
                    disabled={i === 0}
                    className="px-1 text-xs text-gray-400 hover:text-white disabled:opacity-30"
                    aria-label="Mover para cima"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => reorder(i, i + 1)}
                    disabled={i === items.length - 1}
                    className="px-1 text-xs text-gray-400 hover:text-white disabled:opacity-30"
                    aria-label="Mover para baixo"
                  >
                    ▼
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => removeItem(it.key)}
                  className="px-2 text-sm text-gray-500 hover:text-red-400"
                  aria-label="Remover"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Adicionar vídeos */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Adicionar vídeo</p>
        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner className="h-5 w-5" />
          </div>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-gray-500">
            Nenhum vídeo concluído ainda.{' '}
            <Link to="/app/new" className="text-white underline">
              Gerar um vídeo
            </Link>
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {jobs.map((job) => {
              const t = job.source_image_urls?.[0];
              const thumb = t ? thumbs[t] : undefined;
              return (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => addJob(job)}
                  className="flex items-center gap-2 rounded-lg border border-gray-800 p-2 text-left transition hover:border-gray-600"
                >
                  <div className="h-8 w-12 overflow-hidden rounded bg-gray-800">
                    {thumb && <img src={thumb} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <span className="text-xs text-gray-300">
                    + {job.mode === 'tour' ? 'Tour' : job.mode === 'light' ? 'Dia↔Noite' : 'Single'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <p className="text-xs text-gray-500">
          Adiciona o vídeo e seus renders à lista (você reordena/remove como quiser).
        </p>
      </div>

      {/* Adicionar imagens */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Adicionar imagem</p>
        <label className="cursor-pointer rounded-lg border border-dashed border-gray-700 px-4 py-4 text-center text-sm text-gray-300 transition hover:border-gray-500">
          Selecionar imagens (JPEG/PNG)
          <input
            type="file"
            accept="image/jpeg,image/png"
            multiple
            onChange={onPickImages}
            className="hidden"
          />
        </label>
      </div>

      {/* Salvar */}
      <div className="flex items-center justify-between border-t border-gray-800 pt-4">
        <p className="text-sm text-gray-500">{items.length} slide(s) + capa</p>
        <button
          type="button"
          disabled={!canSave}
          onClick={save}
          className="btn-brand flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
          {busy ? 'Salvando…' : 'Salvar apresentação'}
        </button>
      </div>
      {error && <p className="text-sm text-amber-400">{error}</p>}
    </div>
  );
}

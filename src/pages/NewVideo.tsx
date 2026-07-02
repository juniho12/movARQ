import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useProfile } from '../lib/useProfile';
import { Spinner } from '../components/Loading';
import { normalizeImageToJpeg } from '../lib/media';

const MIN_PHOTOS = 2;
const MAX_PHOTOS = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png'];

const RESOLUTIONS = [
  { id: '480p', label: '480p', hint: 'Padrão', mult: 1 },
  { id: '720p', label: '720p HD', hint: '2× créditos', mult: 2 },
  { id: '1080p', label: '1080p Full HD', hint: '5× créditos', mult: 5 },
] as const;
type ResolutionId = (typeof RESOLUTIONS)[number]['id'];

interface Photo {
  id: string;
  file: File;
  url: string;
}

function validateFiles(files: File[]): string | null {
  for (const f of files) {
    if (!ACCEPTED.includes(f.type)) return `"${f.name}": use JPEG ou PNG.`;
    if (f.size > MAX_BYTES) return `"${f.name}": maior que 10 MB.`;
  }
  return null;
}

export default function NewVideo() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const { profile, loading } = useProfile();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [tourLight, setTourLight] = useState<'day' | 'night' | 'both'>('day');
  const [resolution, setResolution] = useState<ResolutionId>('480p');
  const [error, setError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => photos.forEach((p) => URL.revokeObjectURL(p.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const credits = profile?.credits ?? 0;
  const resMult = RESOLUTIONS.find((r) => r.id === resolution)?.mult ?? 1;
  const baseSegments = Math.max(photos.length - 1, 0);
  const bothMult = tourLight === 'both' ? 2 : 1;
  const cost = baseSegments * resMult * bothMult;
  const enoughPhotos = photos.length >= MIN_PHOTOS;
  const enoughCredits = credits >= cost && cost > 0;
  const canGenerate = enoughPhotos && enoughCredits;

  function addFiles(picked: File[]) {
    setError(null);
    if (picked.length === 0) return;
    const invalid = validateFiles(picked);
    if (invalid) {
      setError(invalid);
      return;
    }
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`Máximo de ${MAX_PHOTOS} fotos.`);
      return;
    }
    const added = picked.slice(0, room).map((file) => ({
      id: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
    }));
    if (picked.length > room) {
      setError(`Adicionadas ${room} de ${picked.length} (limite ${MAX_PHOTOS}).`);
    }
    setPhotos((prev) => [...prev, ...added]);
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    if (e.target) e.target.value = '';
    addFiles(picked);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (busy) return;
    const dropped = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('image/'),
    );
    if (dropped.length === 0) {
      setError('Solte apenas imagens JPEG ou PNG.');
      return;
    }
    addFiles(dropped);
  }

  function removePhoto(id: string) {
    const t = photos.find((p) => p.id === id);
    if (t) URL.revokeObjectURL(t.url);
    setPhotos(photos.filter((p) => p.id !== id));
  }

  function reorder(from: number, to: number) {
    if (to < 0 || to >= photos.length || from === to) return;
    const next = [...photos];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    setPhotos(next);
  }

  async function onGenerate() {
    if (!canGenerate || !session) return;
    setBusy(true);
    setError(null);
    const userId = session.user.id;
    const uploadId = crypto.randomUUID();
    try {
      const paths: string[] = [];
      for (let i = 0; i < photos.length; i++) {
        const blob = await normalizeImageToJpeg(photos[i].file);
        const path = `${userId}/${uploadId}/${i}.jpg`;
        const { error: upErr } = await supabase.storage
          .from('renders')
          .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (upErr) throw new Error(`upload falhou: ${upErr.message}`);
        paths.push(path);
      }

      const submit = async (lighting: string): Promise<string> => {
        const { data, error: fnErr } = await supabase.functions.invoke<{
          job_id: string;
        }>('generate-video', {
          body: { mode: 'tour', image_paths: paths, resolution, lighting },
        });
        if (fnErr) {
          let detail = fnErr.message;
          const ctx = (fnErr as { context?: Response }).context;
          if (ctx && typeof ctx.json === 'function') {
            try {
              const b = await ctx.json();
              if (b?.error) detail = b.error;
            } catch {
              /* ignora */
            }
          }
          throw new Error(detail);
        }
        if (!data?.job_id) throw new Error('resposta sem job_id');
        return data.job_id;
      };

      const lightings = tourLight === 'both' ? ['day', 'night'] : [tourLight];
      let firstJob = '';
      for (const L of lightings) {
        const jid = await submit(L);
        if (!firstJob) firstJob = jid;
      }
      navigate(tourLight === 'both' ? '/app' : `/app/job/${firstJob}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'falha ao gerar');
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-white">Novo vídeo (Tour)</h1>
        <Link to="/app" className="text-sm text-gray-400 hover:text-gray-200">
          Voltar
        </Link>
      </header>

      <p className="text-sm text-gray-400">
        Envie de {MIN_PHOTOS} a {MAX_PHOTOS} fotos do ambiente, em ordem. O sistema
        gera um percurso contínuo que "dá a volta" pelo espaço. Custo: nº de fotos − 1
        (× resolução).
      </p>

      {/* Upload */}
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          disabled={busy || photos.length >= MAX_PHOTOS}
          className={`flex flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-8 text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
            dragOver
              ? 'border-accent bg-accent/10 text-white'
              : 'border-gray-700 text-gray-300 hover:border-gray-500'
          }`}
        >
          <span className="text-lg">⤓</span>
          <span>Arraste as fotos aqui ou clique ({photos.length}/{MAX_PHOTOS})</span>
          <span className="text-xs text-gray-500">JPEG ou PNG, até 10 MB</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png"
          multiple
          onChange={onPick}
          className="hidden"
        />
        {error && <p className="text-sm text-amber-400">{error}</p>}
      </div>

      {/* Previews + reordenação */}
      {photos.length > 0 && (
        <ul className="flex flex-col gap-2">
          {photos.map((p, i) => (
            <li
              key={p.id}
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
              <img src={p.url} alt={p.file.name} className="h-14 w-20 rounded object-cover" />
              <span className="flex-1 truncate text-sm text-gray-300">{p.file.name}</span>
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
                  disabled={i === photos.length - 1}
                  className="px-1 text-xs text-gray-400 hover:text-white disabled:opacity-30"
                  aria-label="Mover para baixo"
                >
                  ▼
                </button>
              </div>
              <button
                type="button"
                onClick={() => removePhoto(p.id)}
                className="px-2 text-sm text-gray-500 hover:text-red-400"
                aria-label="Remover"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {photos.length >= MIN_PHOTOS && (
        <p className="text-xs text-gray-500">
          A ordem acima é o caminho do percurso. Arraste ou use ▲▼ para reordenar.
        </p>
      )}

      {/* Iluminação */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Iluminação</p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'day', label: 'Dia' },
              { id: 'night', label: 'Noite' },
              { id: 'both', label: 'Ambos (2 vídeos)' },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setTourLight(o.id)}
              className={`rounded-lg border p-3 text-sm font-medium transition ${
                tourLight === o.id
                  ? 'border-accent bg-gray-800 text-white'
                  : 'border-gray-800 text-gray-300 hover:border-gray-600'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {tourLight === 'both' && (
          <p className="text-xs text-gray-500">
            Gera dois tours (dia e noite) — custo dobrado.
          </p>
        )}
      </div>

      {/* Qualidade */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Qualidade</p>
        <div className="grid grid-cols-3 gap-2">
          {RESOLUTIONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setResolution(r.id)}
              className={`rounded-lg border p-3 text-left transition ${
                resolution === r.id
                  ? 'border-accent bg-gray-800'
                  : 'border-gray-800 hover:border-gray-600'
              }`}
            >
              <span className="block text-sm font-medium text-white">{r.label}</span>
              <span className="block text-xs text-gray-400">{r.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Custo + ação */}
      <div className="mt-2 flex items-center justify-between border-t border-gray-800 pt-4">
        <div className="text-sm">
          <span className="text-gray-400">Custo: </span>
          <span className="font-medium text-white">
            {cost} crédito{cost === 1 ? '' : 's'}
          </span>
          <span className="text-gray-500"> · você tem {loading ? '…' : credits}</span>
          {!enoughCredits && cost > 0 && enoughPhotos && (
            <span className="ml-2 text-red-400">Créditos insuficientes</span>
          )}
        </div>
        <button
          type="button"
          disabled={!canGenerate || busy}
          onClick={onGenerate}
          className="btn-brand flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
          {busy ? 'Enviando…' : 'Gerar'}
        </button>
      </div>
    </div>
  );
}

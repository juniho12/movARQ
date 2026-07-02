import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { StatusBadge } from '../components/StatusBadge';
import { Spinner } from '../components/Loading';
import { useProfile } from '../lib/useProfile';
import { downloadBlob, downloadUrl, mp4ToGif } from '../lib/media';
import type { JobSegment, VideoJob } from '../lib/types';

const PENDING = ['queued', 'processing', 'merging'];

export default function JobView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useProfile();
  const logoUrl = profile?.logo_url ?? null;
  const [job, setJob] = useState<VideoJob | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [segments, setSegments] = useState<JobSegment[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [dl, setDl] = useState<'idle' | 'mp4' | 'gif'>('idle');
  const [dlError, setDlError] = useState<string | null>(null);

  async function retry() {
    if (!job) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const { data, error } = await supabase.functions.invoke<{ job_id: string }>(
        'generate-video',
        {
          body: {
            mode: job.mode,
            image_paths: job.source_image_urls,
            resolution: job.resolution,
          },
        },
      );
      if (error || !data?.job_id) throw new Error('retry failed');
      navigate(`/app/job/${data.job_id}`);
    } catch {
      setRetryError('Não foi possível iniciar agora. Tente de novo em instantes.');
      setRetrying(false);
    }
  }

  async function handleDownload(kind: 'mp4' | 'gif') {
    if (!videoUrl) return;
    setDl(kind);
    setDlError(null);
    try {
      if (kind === 'mp4') {
        await downloadUrl(videoUrl, `${id}.mp4`);
      } else {
        const gif = await mp4ToGif(videoUrl, { fps: 10, maxWidth: 480, logoUrl });
        downloadBlob(gif, `${id}.gif`);
      }
    } catch (e) {
      setDlError(e instanceof Error ? e.message : 'falha no download');
    } finally {
      setDl('idle');
    }
  }

  // Carga inicial + assinatura Realtime do job e dos segmentos.
  useEffect(() => {
    if (!id) return;
    let active = true;

    supabase
      .from('video_jobs')
      .select('*')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        if (!active) return;
        if (!data) {
          setNotFound(true);
          return;
        }
        setJob(data);
      });

    supabase
      .from('job_segments')
      .select('*')
      .eq('job_id', id)
      .order('seq')
      .then(({ data }) => {
        if (active && data) setSegments(data);
      });

    const channel = supabase
      .channel(`job-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'video_jobs', filter: `id=eq.${id}` },
        (payload) => setJob(payload.new as VideoJob),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job_segments', filter: `job_id=eq.${id}` },
        (payload) => {
          setSegments((prev) => {
            const row = (payload.new ?? payload.old) as JobSegment;
            const exists = prev.some((s) => s.id === row.id);
            const next = exists
              ? prev.map((s) => (s.id === row.id ? (payload.new as JobSegment) : s))
              : [...prev, payload.new as JobSegment];
            return next.sort((a, b) => a.seq - b.seq);
          });
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [id]);

  // Quando completa, assina a URL do vídeo final.
  useEffect(() => {
    if (job?.status !== 'completed' || !job.output_video_url) return;
    let active = true;
    supabase.storage
      .from('videos')
      .createSignedUrl(job.output_video_url, 3600)
      .then(({ data }) => {
        if (active) setVideoUrl(data?.signedUrl ?? null);
      });
    return () => {
      active = false;
    };
  }, [job?.status, job?.output_video_url]);

  const doneSegments = segments.filter((s) => s.status === 'completed').length;

  function statusText(j: VideoJob): string {
    if (j.status === 'queued') return 'Na fila…';
    if (j.status === 'merging') return 'Juntando os trechos…';
    if (j.status === 'processing') {
      if (j.mode === 'tour' && segments.length > 0) {
        return `Gerando trecho ${Math.min(doneSegments + 1, segments.length)} de ${segments.length}…`;
      }
      return 'Gerando o vídeo…';
    }
    return '';
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-white">Seu vídeo</h1>
        <Link to="/app" className="text-sm text-gray-400 hover:text-gray-200">
          Voltar
        </Link>
      </header>

      {notFound && <p className="text-sm text-gray-400">Job não encontrado.</p>}

      {job && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <StatusBadge status={job.status} />
            <span className="text-sm text-gray-400">{statusText(job)}</span>
          </div>

          {PENDING.includes(job.status) && (
            <div className="h-1 w-full overflow-hidden rounded bg-gray-800">
              <div
                className="h-full bg-gray-400 transition-all"
                style={{
                  width:
                    job.mode === 'tour' && segments.length > 0
                      ? `${(doneSegments / segments.length) * 100}%`
                      : '40%',
                }}
              />
            </div>
          )}

          {job.status === 'failed' && (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-gray-800 bg-gray-900/40 p-5">
              <div>
                <p className="text-sm font-medium text-white">
                  Não conseguimos gerar seu vídeo desta vez.
                </p>
                <p className="mt-1 text-sm text-gray-400">
                  Seu crédito foi devolvido — você pode tentar de novo com as mesmas fotos.
                </p>
              </div>
              <button
                type="button"
                onClick={retry}
                disabled={retrying}
                className="btn-brand flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50"
              >
                {retrying && (
                  <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />
                )}
                {retrying ? 'Reenviando…' : 'Tentar novamente'}
              </button>
              {retryError && <p className="text-sm text-amber-400">{retryError}</p>}
            </div>
          )}

          {job.status === 'completed' && videoUrl && (
            <div className="flex flex-col gap-3">
              <div className="relative overflow-hidden rounded-lg border border-gray-800">
                <video src={videoUrl} controls autoPlay loop className="w-full" />
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt=""
                    className="pointer-events-none absolute bottom-[3%] right-[3%] w-[18%] opacity-90"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload('mp4')}
                  disabled={dl !== 'idle'}
                  className="btn-brand flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50"
                >
                  {dl === 'mp4' && (
                    <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />
                  )}
                  Baixar MP4
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('gif')}
                  disabled={dl !== 'idle'}
                  className="flex items-center gap-2 rounded-lg border border-gray-700 px-4 py-2 text-sm text-white transition hover:bg-gray-800 disabled:opacity-50"
                >
                  {dl === 'gif' && <Spinner className="h-3.5 w-3.5" />}
                  {dl === 'gif' ? 'Gerando GIF…' : 'Baixar GIF'}
                </button>
              </div>
              {dlError && <p className="text-sm text-amber-400">{dlError}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

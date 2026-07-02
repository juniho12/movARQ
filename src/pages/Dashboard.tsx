import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useProfile } from '../lib/useProfile';
import { StatusBadge } from '../components/StatusBadge';
import { Spinner } from '../components/Loading';
import type { VideoJob } from '../lib/types';

export default function Dashboard() {
  const { session } = useAuth();
  const { profile } = useProfile();
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const userId = session!.user.id;

  // Carrega os jobs e mantém a lista viva via Realtime.
  useEffect(() => {
    let active = true;

    supabase
      .from('video_jobs')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (!active) return;
        if (data) setJobs(data);
        setJobsLoading(false);
      });

    const channel = supabase
      .channel('dashboard-jobs')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'video_jobs',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          setJobs((prev) => {
            if (payload.eventType === 'INSERT') {
              return [payload.new as VideoJob, ...prev];
            }
            if (payload.eventType === 'UPDATE') {
              return prev.map((j) =>
                j.id === (payload.new as VideoJob).id
                  ? (payload.new as VideoJob)
                  : j,
              );
            }
            if (payload.eventType === 'DELETE') {
              return prev.filter((j) => j.id !== (payload.old as VideoJob).id);
            }
            return prev;
          });
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  // Thumbnails: assina a 1ª foto de cada job no bucket renders.
  useEffect(() => {
    const paths = jobs
      .map((j) => j.source_image_urls?.[0])
      .filter((p): p is string => Boolean(p) && !(p in thumbs));
    if (paths.length === 0) return;

    supabase.storage
      .from('renders')
      .createSignedUrls(paths, 3600)
      .then(({ data }) => {
        if (!data) return;
        setThumbs((prev) => {
          const next = { ...prev };
          for (const item of data) {
            if (item.path && item.signedUrl) next[item.path] = item.signedUrl;
          }
          return next;
        });
      });
  }, [jobs, thumbs]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white">Meus vídeos</h1>
          <p className="text-sm text-gray-500">
            Acompanhe e baixe seus vídeos gerados.
          </p>
        </div>
        <Link
          to="/app/new"
          className="btn-brand rounded-lg px-4 py-2 text-sm font-medium transition"
        >
          Novo vídeo
        </Link>
      </header>

      {profile && profile.credits <= 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <p className="text-sm text-amber-200">
            {profile.credits === 0
              ? 'Seus créditos acabaram.'
              : 'Seus créditos estão acabando.'}{' '}
            Compre mais para continuar gerando vídeos.
          </p>
          <Link
            to="/app/billing"
            className="btn-brand rounded-lg px-3 py-1.5 text-sm font-medium transition"
          >
            Comprar créditos
          </Link>
        </div>
      )}

      {jobsLoading ? (
        <div className="flex justify-center py-12">
          <Spinner className="h-5 w-5" />
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-800 p-10 text-center">
          <p className="text-sm text-gray-400">
            Você ainda não gerou nenhum vídeo.
          </p>
          <Link
            to="/app/new"
            className="mt-4 inline-block rounded-lg bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-gray-200"
          >
            Criar meu primeiro vídeo
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {jobs.map((job) => {
            const thumbPath = job.source_image_urls?.[0];
            const thumb = thumbPath ? thumbs[thumbPath] : undefined;
            return (
              <li key={job.id}>
                <Link
                  to={`/app/job/${job.id}`}
                  className="flex items-center gap-3 rounded-lg border border-gray-800 bg-gray-900/50 p-2 transition duration-200 hover:-translate-y-0.5 hover:border-gray-600 hover:bg-gray-900"
                >
                  <div className="h-12 w-16 overflow-hidden rounded bg-gray-800">
                    {thumb && (
                      <img src={thumb} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-white">
                      {job.mode === 'tour'
                        ? 'Tour'
                        : job.mode === 'light'
                          ? 'Dia↔Noite'
                          : 'Single'}
                    </p>
                    <p className="text-xs text-gray-500">
                      {new Date(job.created_at).toLocaleString('pt-BR')}
                    </p>
                  </div>
                  <StatusBadge status={job.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

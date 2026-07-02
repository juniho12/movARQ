import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Spinner } from '../components/Loading';
import type { Presentation } from '../lib/types';

export default function PresentationsList() {
  const { session } = useAuth();
  const [items, setItems] = useState<Presentation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyShare, setBusyShare] = useState<string | null>(null);
  const [shared, setShared] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from('presentations')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (!active) return;
        if (data) setItems(data);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function share(p: Presentation) {
    setBusyShare(p.id);
    setError(null);
    const expires = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const { data, error: e } = await supabase
      .from('presentation_shares')
      .insert({ presentation_id: p.id, created_by: session!.user.id, expires_at: expires })
      .select('id')
      .single();
    if (e || !data) {
      setError(e?.message ?? 'falha ao gerar link');
      setBusyShare(null);
      return;
    }
    const url = `${window.location.origin}/p/${data.id}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* clipboard pode falhar sem https/permite; o link fica visível mesmo assim */
    }
    setShared({ id: p.id, url });
    setBusyShare(null);
  }

  async function remove(id: string) {
    const { error: delErr } = await supabase.from('presentations').delete().eq('id', id);
    if (delErr) {
      setError(delErr.message);
      return;
    }
    setItems((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white">Apresentações</h1>
          <p className="text-sm text-gray-500">Suas apresentações salvas.</p>
        </div>
        <Link
          to="/app/presentations/new"
          className="btn-brand rounded-lg px-4 py-2 text-sm font-medium transition"
        >
          Nova apresentação
        </Link>
      </header>

      {error && <p className="text-sm text-amber-400">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner className="h-5 w-5" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-800 p-10 text-center">
          <p className="text-sm text-gray-400">
            Você ainda não criou nenhuma apresentação.
          </p>
          <Link
            to="/app/presentations/new"
            className="btn-brand mt-4 inline-block rounded-lg px-4 py-2 text-sm font-medium transition"
          >
            Criar minha primeira apresentação
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-2 rounded-lg border border-gray-800 bg-gray-900/50 p-3"
            >
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <p className="text-sm font-medium text-white">{p.title}</p>
                  <p className="text-xs text-gray-500">
                    {p.client ? `${p.client} · ` : ''}
                    {p.video_job_ids.length} vídeo(s) ·{' '}
                    {p.extra_render_paths.length} render(s) extra(s) ·{' '}
                    {new Date(p.created_at).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => share(p)}
                  disabled={busyShare === p.id}
                  className="flex items-center gap-2 rounded-lg border border-gray-700 px-3 py-1.5 text-sm text-white transition hover:bg-gray-800 disabled:opacity-50"
                >
                  {busyShare === p.id && <Spinner className="h-3.5 w-3.5" />}
                  Compartilhar
                </button>
                <Link
                  to={`/app/present/${p.id}`}
                  className="btn-brand flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium transition"
                >
                  ▶ Apresentar
                </Link>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  className="px-2 text-sm text-gray-500 hover:text-red-400"
                  aria-label="Excluir"
                >
                  ✕
                </button>
              </div>

              {shared?.id === p.id && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                  <span className="text-xs text-emerald-300">
                    Link copiado! Válido por 48h:
                  </span>
                  <input
                    readOnly
                    value={shared.url}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-xs text-gray-200 outline-none"
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

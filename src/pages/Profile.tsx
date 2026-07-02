import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useProfile } from '../lib/useProfile';
import { Spinner } from '../components/Loading';
import TeamPage from './TeamPage';

const LOGO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
};
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

export default function Profile() {
  const { session } = useAuth();
  const { profile } = useProfile();
  const isOwner = profile ? !profile.owner_id : false;
  const userId = session!.user.id;
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [fullName, setFullName] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase
        .from('profiles')
        .select('logo_url, full_name, office_name, phone, website')
        .eq('id', userId)
        .single(),
      supabase.rpc('account_credits'),
    ]).then(([prof, acct]) => {
      if (!active) return;
      const data = prof.data;
      setCredits((acct.data as number | null) ?? null);
      setLogoUrl(data?.logo_url ?? null);
      setFullName(data?.full_name ?? '');
      setOfficeName(data?.office_name ?? '');
      setPhone(data?.phone ?? '');
      setWebsite(data?.website ?? '');
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  async function saveProfile() {
    setSavingProfile(true);
    setProfileSaved(false);
    setError(null);
    const { error: e } = await supabase
      .from('profiles')
      .update({
        full_name: fullName.trim() || null,
        office_name: officeName.trim() || null,
        phone: phone.trim() || null,
        website: website.trim() || null,
      })
      .eq('id', userId);
    if (e) setError(e.message);
    else {
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 2500);
    }
    setSavingProfile(false);
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;

    if (!(file.type in LOGO_EXT)) {
      setError('Use JPEG, PNG, SVG ou WebP.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError('Logo maior que 5 MB.');
      return;
    }

    setBusy(true);
    try {
      const path = `${userId}/logo-${Date.now()}.${LOGO_EXT[file.type]}`;
      const { error: upErr } = await supabase.storage
        .from('branding')
        .upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) throw new Error(upErr.message);

      const publicUrl = supabase.storage.from('branding').getPublicUrl(path)
        .data.publicUrl;

      const { error: dbErr } = await supabase
        .from('profiles')
        .update({ logo_url: publicUrl })
        .eq('id', userId);
      if (dbErr) throw new Error(dbErr.message);

      setLogoUrl(publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'falha no upload');
    } finally {
      setBusy(false);
    }
  }

  async function removeLogo() {
    setBusy(true);
    setError(null);
    const { error: dbErr } = await supabase
      .from('profiles')
      .update({ logo_url: null })
      .eq('id', userId);
    if (dbErr) setError(dbErr.message);
    else setLogoUrl(null);
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-white">Perfil</h1>
        <p className="text-sm text-gray-500">
          Conta e o logo usado nas apresentações.
        </p>
      </header>

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner className="h-5 w-5" />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4">
            <p className="text-sm text-gray-400">Conta</p>
            <p className="mt-1 text-sm text-white">{session!.user.email}</p>
            <p className="mt-3 text-sm text-gray-400">Créditos</p>
            <p className="text-sm text-white">{credits ?? 0}</p>
          </div>

          {/* Dados do escritório */}
          <div className="flex flex-col gap-3 rounded-xl border border-gray-800 bg-gray-900/40 p-4">
            <p className="text-sm font-medium text-white">Dados do escritório</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-gray-400">
                Seu nome
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nome completo"
                  className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-400">
                Nome do escritório
                <input
                  value={officeName}
                  onChange={(e) => setOfficeName(e.target.value)}
                  placeholder="Ex.: mov ARQ."
                  className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-400">
                Telefone
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(00) 00000-0000"
                  className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-gray-400">
                Site
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://…"
                  className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
                />
              </label>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={saveProfile}
                disabled={savingProfile}
                className="btn-brand flex items-center gap-2 self-start rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50"
              >
                {savingProfile && (
                  <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />
                )}
                Salvar dados
              </button>
              {profileSaved && (
                <span className="text-sm text-emerald-400">Salvo!</span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4">
            <p className="text-sm font-medium text-white">Logo do cliente</p>
            <p className="mt-1 text-xs text-gray-500">
              Aparece na capa das apresentações e como marca d'água nos vídeos. JPEG, PNG, SVG ou WebP, até 5 MB.
            </p>

            <div className="mt-4 flex items-center gap-4">
              <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-lg border border-gray-800 bg-white">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-gray-400">sem logo</span>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={busy}
                  className="btn-brand flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50"
                >
                  {busy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
                  {logoUrl ? 'Trocar logo' : 'Enviar logo'}
                </button>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={removeLogo}
                    disabled={busy}
                    className="text-xs text-gray-400 hover:text-red-400 disabled:opacity-50"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/svg+xml,image/webp"
              onChange={onPick}
              className="hidden"
            />
            {error && <p className="mt-3 text-sm text-amber-400">{error}</p>}
          </div>

          {/* Time — só o dono da conta vê */}
          {isOwner && (
            <div className="border-t border-gray-800 pt-6">
              <TeamPage />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

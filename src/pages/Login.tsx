import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { Brand } from '../components/Brand';

type Mode = 'sign-in' | 'sign-up';

export default function Login() {
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);

    const fn =
      mode === 'sign-in'
        ? supabase.auth.signInWithPassword({ email, password })
        : supabase.auth.signUp({ email, password });

    const { data, error } = await fn;
    setBusy(false);

    if (error) {
      setError(error.message);
      return;
    }
    // Quando a confirmação de e-mail está desativada (dev), o signUp já cria a
    // sessão e o redirecionamento acontece via onAuthStateChange. Caso esteja
    // ativada, não há sessão e mostramos um aviso.
    if (mode === 'sign-up' && !data.session) {
      setInfo('Conta criada. Verifique seu e-mail para confirmar o acesso.');
    }
  }

  return (
    <div className="animate-fade mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <Brand size="lg" />
        <p className="text-sm text-gray-400">
          {mode === 'sign-in' ? 'Entre na sua conta' : 'Crie sua conta'}
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <input
          type="email"
          required
          autoComplete="email"
          placeholder="E-mail"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
        />
        <input
          type="password"
          required
          minLength={6}
          autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
          placeholder="Senha"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
        />

        {error && <p className="text-sm text-red-400">{error}</p>}
        {info && <p className="text-sm text-emerald-400">{info}</p>}

        <button
          type="submit"
          disabled={busy}
          className="btn-brand mt-1 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50"
        >
          {busy
            ? 'Aguarde…'
            : mode === 'sign-in'
              ? 'Entrar'
              : 'Criar conta'}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in');
          setError(null);
          setInfo(null);
        }}
        className="text-center text-sm text-gray-400 hover:text-gray-200"
      >
        {mode === 'sign-in'
          ? 'Não tem conta? Criar uma'
          : 'Já tem conta? Entrar'}
      </button>
    </div>
  );
}

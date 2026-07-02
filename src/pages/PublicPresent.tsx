import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Spinner } from '../components/Loading';
import { Brand } from '../components/Brand';
import { Slideshow } from '../components/Slideshow';
import type { PresentationSlides } from '../lib/presentation';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; data: PresentationSlides }
  | { kind: 'expired' }
  | { kind: 'invalid' };

export default function PublicPresent() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    supabase.functions
      .invoke<PresentationSlides>('public-presentation', { body: { token } })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          // 410 = expirado; demais = inválido/não encontrado.
          const ctx = (error as { context?: Response }).context;
          if (ctx?.status === 410) setState({ kind: 'expired' });
          else setState({ kind: 'invalid' });
          return;
        }
        if (data?.slides) setState({ kind: 'ok', data });
        else setState({ kind: 'invalid' });
      });
    return () => {
      active = false;
    };
  }, [token]);

  if (state.kind === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  if (state.kind !== 'ok') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-black px-6 text-center">
        <Brand size="md" />
        <p className="max-w-md text-sm text-gray-400">
          {state.kind === 'expired'
            ? 'Este link de apresentação expirou. Peça um novo link ao arquiteto.'
            : 'Apresentação não encontrada ou o link é inválido.'}
        </p>
      </div>
    );
  }

  // Sem onExit: cliente final só assiste (sem botão sair / navegação pra plataforma).
  return <Slideshow data={state.data} />;
}

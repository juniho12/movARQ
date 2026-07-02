import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Spinner } from './Loading';
import type { CreditPack } from '../lib/types';

function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

// Pacote liberado para quem está no Free (só teste).
const FREE_PACK = 'pack_10';

export function CreditPurchaseModal({
  open,
  isPaid,
  onClose,
  onPurchased,
}: {
  open: boolean;
  isPaid: boolean;
  onClose: () => void;
  onPurchased: () => void;
}) {
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDone(null);
    supabase
      .from('credit_packs')
      .select('*')
      .eq('active', true)
      .order('sort')
      .then(({ data }) => setPacks(data ?? []));
  }, [open]);

  if (!open) return null;

  async function buy(pack: CreditPack) {
    setBusy(pack.id);
    setError(null);
    setDone(null);
    const { error: e } = await supabase.rpc('purchase_pack', { p_pack: pack.id });
    if (e) setError(e.message);
    else {
      setDone(`${pack.credits} créditos adicionados!`);
      onPurchased();
    }
    setBusy(null);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="animate-in w-full max-w-md rounded-2xl border border-gray-800 bg-gray-950 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Comprar créditos</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              1 crédito = 1 trecho de vídeo. Não expiram.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-white"
            aria-label="Fechar"
          >
            ✕
          </button>
        </header>

        {!isPaid && (
          <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            No plano Free você pode comprar apenas o pacote de teste (10 créditos).
            Assine um plano para liberar os demais.
          </p>
        )}

        <ul className="mt-4 flex flex-col gap-2">
          {packs.map((pack) => {
            const locked = !isPaid && pack.id !== FREE_PACK;
            return (
              <li
                key={pack.id}
                className={`flex items-center justify-between rounded-xl border p-3 ${
                  locked ? 'border-gray-800 opacity-50' : 'border-gray-700'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-white">
                    {pack.credits} créditos
                  </p>
                  <p className="text-xs text-gray-500">{brl(pack.price_cents)}</p>
                </div>
                <button
                  type="button"
                  disabled={locked || busy !== null}
                  onClick={() => buy(pack)}
                  className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${
                    locked
                      ? 'border border-gray-700 text-gray-400'
                      : 'btn-brand'
                  }`}
                >
                  {busy === pack.id && (
                    <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />
                  )}
                  {locked ? 'Bloqueado' : 'Comprar'}
                </button>
              </li>
            );
          })}
        </ul>

        {error && <p className="mt-3 text-sm text-amber-400">{error}</p>}
        {done && <p className="mt-3 text-sm text-emerald-400">{done}</p>}
      </div>
    </div>
  );
}

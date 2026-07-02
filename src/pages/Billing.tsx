import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Spinner } from '../components/Loading';
import { CreditPurchaseModal } from '../components/CreditPurchaseModal';
import type { CreditLedgerEntry, Plan, Subscription } from '../lib/types';

function brl(cents: number): string {
  return cents === 0
    ? 'Grátis'
    : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const REASON: Record<string, string> = {
  signup: 'Cadastro',
  subscription: 'Assinatura',
  purchase: 'Compra',
  usage: 'Uso',
  refund: 'Estorno',
  admin_adjust: 'Ajuste do admin',
};

export default function Billing() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const [credits, setCredits] = useState<number | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [sub, setSub] = useState<Subscription | null>(null);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [{ data: prof }, { data: sb }, { data: lg }] = await Promise.all([
      supabase.from('profiles').select('credits').eq('id', userId).single(),
      supabase
        .from('subscriptions')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1),
      supabase
        .from('credit_ledger')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);
    setCredits(prof?.credits ?? 0);
    setSub(sb?.[0] ?? null);
    setLedger(lg ?? []);
  }, [userId]);

  useEffect(() => {
    let active = true;
    supabase
      .from('plans')
      .select('*')
      .eq('active', true)
      .order('sort')
      .then(({ data }) => {
        if (active) setPlans(data ?? []);
      });
    reload().finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reload]);

  async function subscribe(plan: Plan) {
    setBusy(plan.id);
    setError(null);
    const { error: e } = await supabase.rpc('start_subscription', { p_plan: plan.id });
    if (e) setError(e.message);
    else await reload();
    setBusy(null);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  const currentPlan = plans.find((p) => p.id === sub?.plan_id);
  const isPaid = !!currentPlan && currentPlan.price_cents > 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-white">Assinatura e créditos</h1>
        <p className="text-sm text-gray-500">
          Assine um plano para receber créditos ou compre avulso quando precisar.
        </p>
      </header>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
        Cobrança em modo demonstração — os créditos são liberados na hora. A
        integração com o Stripe entra depois (os ganchos já estão prontos).
      </div>

      {/* Resumo */}
      <div className="flex items-center justify-between rounded-xl border border-gray-800 bg-gray-900/50 p-4">
        <div>
          <p className="text-sm text-gray-400">Plano atual</p>
          <p className="text-lg font-semibold text-white">
            {currentPlan?.name ?? 'Nenhum'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm text-gray-400">Créditos</p>
          <p className="text-2xl font-semibold text-white">{credits}</p>
        </div>
      </div>

      {error && <p className="text-sm text-amber-400">{error}</p>}

      {/* Planos */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-white">Planos</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {plans.map((plan) => {
            const isCurrent = plan.id === sub?.plan_id;
            return (
              <div
                key={plan.id}
                className={`flex flex-col gap-3 rounded-xl border p-4 transition ${
                  isCurrent ? 'border-accent/50 bg-gray-900' : 'border-gray-800 bg-gray-900/40'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-white">{plan.name}</p>
                  <p className="text-2xl font-semibold text-white">{brl(plan.price_cents)}</p>
                  <p className="text-xs text-gray-500">
                    {plan.monthly_credits > 0
                      ? `${plan.monthly_credits} créditos / mês`
                      : 'créditos de teste no cadastro'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy === plan.id || isCurrent}
                  onClick={() => subscribe(plan)}
                  className="btn-brand mt-auto flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50"
                >
                  {busy === plan.id && (
                    <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />
                  )}
                  {isCurrent ? 'Plano atual' : 'Assinar'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Comprar créditos avulsos (modal) */}
      <section className="flex flex-col items-start gap-2">
        <h2 className="text-sm font-medium text-white">Comprar créditos avulsos</h2>
        <p className="text-sm text-gray-500">
          Acabaram os créditos? Compre um pacote a qualquer momento.
          {!isPaid && ' No plano Free, só o pacote de teste (10 créditos).'}
        </p>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="btn-brand rounded-lg px-4 py-2 text-sm font-medium transition"
        >
          Comprar créditos
        </button>
      </section>

      <CreditPurchaseModal
        open={modalOpen}
        isPaid={isPaid}
        onClose={() => setModalOpen(false)}
        onPurchased={reload}
      />

      {/* Histórico */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-white">Histórico de créditos</h2>
        {ledger.length === 0 ? (
          <p className="text-sm text-gray-500">Sem movimentações ainda.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-800 rounded-lg border border-gray-800">
            {ledger.map((e) => (
              <li key={e.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span className="text-gray-300">{REASON[e.reason] ?? e.reason}</span>
                <span className="flex items-center gap-3">
                  <span className={e.delta >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {e.delta >= 0 ? '+' : ''}
                    {e.delta}
                  </span>
                  <span className="text-xs text-gray-500">
                    {new Date(e.created_at).toLocaleDateString('pt-BR')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

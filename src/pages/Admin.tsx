import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { Spinner } from '../components/Loading';
import type { Plan, Profile } from '../lib/types';

interface Metrics {
  total_users: number;
  active_subscriptions: number;
  mrr_cents: number;
  purchases_month_cents: number;
  credits_used_total: number;
  credits_used_month: number;
  credit_cost_cents: number;
}

interface SubInfo {
  plan_id: string;
  current_period_end: string | null;
}

interface UsageReport {
  credits_used: number;
  purchases_cents: number;
  credit_cost_cents: number;
  top_spenders: { email: string | null; credits: number }[];
}

function brl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

// YYYY-MM-DD no fuso local (evita off-by-one do toISOString em UTC).
function isoDate(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

export default function Admin() {
  const [users, setUsers] = useState<Profile[]>([]);
  const [subs, setSubs] = useState<Record<string, SubInfo>>({});
  const [plans, setPlans] = useState<Plan[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [deltas, setDeltas] = useState<Record<string, string>>({});
  const [grant, setGrant] = useState<Record<string, { plan: string; days: string }>>({});
  const [costInput, setCostInput] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [from, setFrom] = useState(() =>
    isoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
  );
  const [to, setTo] = useState(() => isoDate(new Date()));
  const [report, setReport] = useState<UsageReport | null>(null);
  const [reportBusy, setReportBusy] = useState(false);

  async function loadReport() {
    setReportBusy(true);
    const { data, error: e } = await supabase.rpc('admin_usage_report', {
      p_from: from,
      p_to: to,
    });
    if (e) setError(e.message);
    else setReport(data as UsageReport);
    setReportBusy(false);
  }

  const loadAll = useCallback(async () => {
    const [u, s, p, m, cfg] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, email, credits, role, is_active, logo_url, owner_id, created_at')
        .order('created_at', { ascending: false }),
      supabase
        .from('subscriptions')
        .select('user_id, plan_id, current_period_end')
        .eq('status', 'active'),
      supabase.from('plans').select('*').order('sort'),
      supabase.rpc('admin_metrics'),
      supabase.from('platform_settings').select('credit_cost_cents').limit(1).single(),
    ]);
    if (u.error) setError(u.error.message);
    if (u.data) setUsers(u.data);
    const map: Record<string, SubInfo> = {};
    (s.data ?? []).forEach((row) => {
      map[row.user_id] = { plan_id: row.plan_id, current_period_end: row.current_period_end };
    });
    setSubs(map);
    if (p.data) setPlans(p.data);
    if (m.data) {
      setMetrics(m.data as Metrics);
      setCostInput(((m.data as Metrics).credit_cost_cents / 100).toFixed(2));
    }
    if (cfg.data) setCostInput((cfg.data.credit_cost_cents / 100).toFixed(2));
  }, []);

  useEffect(() => {
    loadAll().finally(() => setLoading(false));
  }, [loadAll]);

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function adjustCredits(u: Profile) {
    const delta = parseInt(deltas[u.id], 10);
    if (!delta) return;
    setBusyId(u.id);
    setError(null);
    const { error: e } = await supabase.rpc('admin_adjust_credits', {
      p_target: u.id,
      p_delta: delta,
    });
    if (e) setError(e.message);
    else {
      setDeltas((prev) => ({ ...prev, [u.id]: '' }));
      await loadAll();
    }
    setBusyId(null);
  }

  async function grantSub(u: Profile) {
    const g = grant[u.id] ?? { plan: plans[1]?.id ?? plans[0]?.id, days: '30' };
    const days = parseInt(g.days, 10);
    if (!g.plan || !days) return;
    setBusyId(u.id);
    setError(null);
    const { error: e } = await supabase.rpc('admin_grant_subscription', {
      p_target: u.id,
      p_plan: g.plan,
      p_days: days,
      p_grant_credits: true,
    });
    if (e) setError(e.message);
    else await loadAll();
    setBusyId(null);
  }

  async function toggleActive(u: Profile) {
    setError(null);
    const next = !u.is_active;
    const { error: e } = await supabase
      .from('profiles')
      .update({ is_active: next })
      .eq('id', u.id);
    if (e) setError(e.message);
    else setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_active: next } : x)));
  }

  async function sendInvite() {
    const email = inviteEmail.trim();
    if (!email) return;
    setInviteBusy(true);
    setInviteMsg(null);
    const { data, error: e } = await supabase.functions.invoke<{ ok: boolean }>(
      'admin-invite',
      { body: { email } },
    );
    if (e) setInviteMsg({ ok: false, text: e.message });
    else if (data?.ok) {
      setInviteMsg({ ok: true, text: `Convite enviado para ${email}.` });
      setInviteEmail('');
    }
    setInviteBusy(false);
  }

  async function saveCost() {
    const cents = Math.round(parseFloat(costInput.replace(',', '.')) * 100);
    if (Number.isNaN(cents)) return;
    setError(null);
    const { error: e } = await supabase
      .from('platform_settings')
      .update({ credit_cost_cents: cents })
      .eq('id', true);
    if (e) setError(e.message);
    else await loadAll();
  }

  const filtered = users.filter((u) =>
    (u.email ?? '').toLowerCase().includes(query.toLowerCase()),
  );

  const cost = metrics?.credit_cost_cents ?? 0;
  const revenueMonth = (metrics?.mrr_cents ?? 0) + (metrics?.purchases_month_cents ?? 0);
  const costMonth = (metrics?.credits_used_month ?? 0) * cost;
  const costTotal = (metrics?.credits_used_total ?? 0) * cost;
  const planName = (id: string) => plans.find((p) => p.id === id)?.name ?? id;

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-white">Administração</h1>
        <p className="text-sm text-gray-500">
          Faturamento, custos, créditos e acesso dos usuários.
        </p>
      </header>

      {error && <p className="text-sm text-amber-400">{error}</p>}

      {/* Métricas */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Faturamento do mês" value={brl(revenueMonth)}>
          assinaturas {brl(metrics?.mrr_cents ?? 0)} · compras{' '}
          {brl(metrics?.purchases_month_cents ?? 0)}
        </Card>
        <Card label="Custo de créditos (mês)" value={brl(costMonth)}>
          {metrics?.credits_used_month ?? 0} créditos · total {brl(costTotal)}
        </Card>
        <Card label="Resultado do mês (est.)" value={brl(revenueMonth - costMonth)}>
          faturamento − custo de créditos
        </Card>
        <Card label="Usuários" value={String(metrics?.total_users ?? 0)}>
          {metrics?.active_subscriptions ?? 0} assinatura(s) ativa(s)
        </Card>
      </div>

      {/* Custo por crédito */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <div className="flex-1">
          <p className="text-sm font-medium text-white">Custo por crédito (R$)</p>
          <p className="text-xs text-gray-500">
            Usado para estimar o custo dos créditos consumidos (proxy do custo no fal.ai).
          </p>
        </div>
        <input
          type="number"
          step="0.01"
          value={costInput}
          onChange={(e) => setCostInput(e.target.value)}
          className="w-28 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
        />
        <button
          type="button"
          onClick={saveCost}
          className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-gray-200"
        >
          Salvar
        </button>
      </div>

      {/* Uso de créditos por período */}
      <section className="flex flex-col gap-3 rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium text-white">Uso de créditos por período</p>
            <p className="text-xs text-gray-500">
              Consumo, custo e quem mais gastou no intervalo.
            </p>
          </div>
          <label className="flex flex-col text-xs text-gray-400">
            De
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-sm text-white outline-none focus:border-gray-500"
            />
          </label>
          <label className="flex flex-col text-xs text-gray-400">
            Até
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-sm text-white outline-none focus:border-gray-500"
            />
          </label>
          <button
            type="button"
            onClick={loadReport}
            disabled={reportBusy}
            className="btn-brand flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50"
          >
            {reportBusy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
            Aplicar
          </button>
        </div>

        {report && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card label="Créditos gastos" value={String(report.credits_used)}>
                no período
              </Card>
              <Card
                label="Custo dos créditos"
                value={brl(report.credits_used * report.credit_cost_cents)}
              >
                no período
              </Card>
              <Card label="Compras no período" value={brl(report.purchases_cents)}>
                créditos avulsos
              </Card>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-white">
                Quem mais gastou créditos
              </p>
              {report.top_spenders.length === 0 ? (
                <p className="text-sm text-gray-500">Sem consumo no período.</p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-gray-800">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-gray-800 text-xs uppercase text-gray-500">
                      <tr>
                        <th className="p-2 pl-3">#</th>
                        <th className="p-2">Usuário</th>
                        <th className="p-2">Créditos</th>
                        <th className="p-2">Custo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800">
                      {report.top_spenders.map((s, i) => (
                        <tr key={s.email ?? i} className="text-gray-300">
                          <td className="p-2 pl-3 text-gray-500">{i + 1}</td>
                          <td className="max-w-[220px] truncate p-2" title={s.email ?? ''}>
                            {s.email ?? '—'}
                          </td>
                          <td className="p-2 font-medium text-white">{s.credits}</td>
                          <td className="p-2">
                            {brl(s.credits * report.credit_cost_cents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Convidar usuário por e-mail */}
      <div className="flex flex-col gap-2 rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <p className="text-sm font-medium text-white">Convidar usuário</p>
        <p className="text-xs text-gray-500">
          Envia um convite por e-mail para a pessoa criar a conta na plataforma.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="email"
            placeholder="email@cliente.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="w-64 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
          />
          <button
            type="button"
            onClick={sendInvite}
            disabled={inviteBusy || !inviteEmail.trim()}
            className="btn-brand flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50"
          >
            {inviteBusy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
            Enviar convite
          </button>
        </div>
        {inviteMsg && (
          <p className={`text-sm ${inviteMsg.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
            {inviteMsg.text}
          </p>
        )}
      </div>

      <input
        placeholder="Buscar por e-mail…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="max-w-xs rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500"
      />

      {/* Usuários */}
      <div className="overflow-x-auto rounded-xl border border-gray-800">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-800 text-xs uppercase text-gray-500">
            <tr>
              <th className="p-3">Usuário</th>
              <th className="p-3">Créditos</th>
              <th className="p-3">Atribuir</th>
              <th className="p-3">Assinatura</th>
              <th className="p-3">Liberar assinatura</th>
              <th className="p-3">Papel</th>
              <th className="p-3">Acesso</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {filtered.map((u) => {
              const sub = subs[u.id];
              const g = grant[u.id] ?? { plan: plans[1]?.id ?? plans[0]?.id ?? '', days: '30' };
              return (
                <tr key={u.id} className="align-top text-gray-300">
                  <td className="max-w-[180px] truncate p-3" title={u.email ?? ''}>
                    {u.email ?? u.id.slice(0, 8)}
                  </td>
                  <td className="p-3 font-medium text-white">{u.credits}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        placeholder="±"
                        value={deltas[u.id] ?? ''}
                        onChange={(e) =>
                          setDeltas((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                        className="w-16 rounded border border-gray-700 bg-gray-900 px-2 py-1 text-sm text-white outline-none focus:border-gray-500"
                      />
                      <button
                        type="button"
                        onClick={() => adjustCredits(u)}
                        disabled={busyId === u.id}
                        className="rounded bg-white px-2 py-1 text-xs font-medium text-black transition hover:bg-gray-200 disabled:opacity-50"
                      >
                        OK
                      </button>
                    </div>
                  </td>
                  <td className="p-3">
                    {sub ? (
                      <div>
                        <p className="text-white">{planName(sub.plan_id)}</p>
                        <p className="text-xs text-gray-500">
                          até{' '}
                          {sub.current_period_end
                            ? new Date(sub.current_period_end).toLocaleDateString('pt-BR')
                            : '—'}
                        </p>
                      </div>
                    ) : (
                      <span className="text-gray-600">—</span>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-1">
                      <select
                        value={g.plan}
                        onChange={(e) =>
                          setGrant((prev) => ({
                            ...prev,
                            [u.id]: { ...g, plan: e.target.value },
                          }))
                        }
                        className="rounded border border-gray-700 bg-gray-900 px-1 py-1 text-xs text-white outline-none focus:border-gray-500"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={g.days}
                        onChange={(e) =>
                          setGrant((prev) => ({
                            ...prev,
                            [u.id]: { ...g, days: e.target.value },
                          }))
                        }
                        className="w-12 rounded border border-gray-700 bg-gray-900 px-1 py-1 text-xs text-white outline-none focus:border-gray-500"
                        title="dias"
                      />
                      <button
                        type="button"
                        onClick={() => grantSub(u)}
                        disabled={busyId === u.id}
                        className="rounded border border-gray-700 px-2 py-1 text-xs text-white transition hover:bg-gray-800 disabled:opacity-50"
                      >
                        Liberar
                      </button>
                    </div>
                  </td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        u.role === 'admin'
                          ? 'bg-accent/20 text-accent'
                          : 'bg-gray-700 text-gray-300'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => toggleActive(u)}
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        u.is_active
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {u.is_active ? 'Ativo' : 'Bloqueado'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="mt-1 text-xl font-semibold text-white">{value}</p>
      <p className="mt-1 text-xs text-gray-500">{children}</p>
    </div>
  );
}

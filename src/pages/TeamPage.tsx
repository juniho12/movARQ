import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { Spinner } from '../components/Loading';

interface Member {
  id: string;
  email: string | null;
  created_at: string;
}

function isoDate(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function TeamPage() {
  const { session } = useAuth();
  const userId = session!.user.id;

  const [seats, setSeats] = useState<{ used: number; seats: number } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [usage, setUsage] = useState<{ email: string; credits: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const monthStart = isoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const today = isoDate(new Date());

  const load = useCallback(async () => {
    const [seat, mem, use] = await Promise.all([
      supabase.rpc('account_seat_usage', { p_owner: userId }),
      supabase
        .from('profiles')
        .select('id, email, created_at')
        .eq('owner_id', userId)
        .order('created_at'),
      supabase.rpc('account_usage_by_member', { p_from: monthStart, p_to: today }),
    ]);
    const s = Array.isArray(seat.data) ? seat.data[0] : seat.data;
    setSeats(s ?? null);
    setMembers(mem.data ?? []);
    setUsage((use.data as { email: string; credits: number }[]) ?? []);
  }, [userId, monthStart, today]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  async function invite() {
    const email = inviteEmail.trim();
    if (!email) return;
    setInviteBusy(true);
    setMsg(null);
    const { data, error } = await supabase.functions.invoke<{ ok: boolean }>('team-invite', {
      body: { email },
    });
    if (error) {
      let detail = 'Não foi possível convidar.';
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        try {
          const b = await ctx.json();
          if (b?.error) detail = b.error;
        } catch {
          /* ignora */
        }
      }
      setMsg({ ok: false, text: detail });
    } else if (data?.ok) {
      setMsg({ ok: true, text: `Convite enviado para ${email}.` });
      setInviteEmail('');
      await load();
    }
    setInviteBusy(false);
  }

  async function removeMember(id: string) {
    await supabase.rpc('remove_member', { p_member: id });
    await load();
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  const full = seats ? seats.used >= seats.seats : false;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold text-white">Time</h1>
        <p className="text-sm text-gray-500">
          Membros compartilham os créditos e a assinatura da conta.
        </p>
      </header>

      {/* Assentos */}
      <div className="flex items-center justify-between rounded-xl border border-gray-800 bg-gray-900/50 p-4">
        <div>
          <p className="text-sm text-gray-400">Assentos usados</p>
          <p className="text-2xl font-semibold text-white">
            {seats?.used ?? 1} / {seats?.seats ?? 1}
          </p>
        </div>
        <p className="max-w-xs text-right text-xs text-gray-500">
          {full
            ? 'Todos os assentos ocupados. Faça upgrade do plano para adicionar mais membros.'
            : 'Convide membros até o limite do seu plano.'}
        </p>
      </div>

      {/* Convidar */}
      <div className="flex flex-col gap-2 rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        <p className="text-sm font-medium text-white">Convidar membro</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="email"
            placeholder="email@membro.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            disabled={full}
            className="w-64 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-white outline-none focus:border-gray-500 disabled:opacity-50"
          />
          <button
            type="button"
            onClick={invite}
            disabled={inviteBusy || full || !inviteEmail.trim()}
            className="btn-brand flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50"
          >
            {inviteBusy && <Spinner className="h-3.5 w-3.5 border-white/40 border-t-white" />}
            Enviar convite
          </button>
        </div>
        {msg && (
          <p className={`text-sm ${msg.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
            {msg.text}
          </p>
        )}
      </div>

      {/* Membros */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Membros</p>
        {members.length === 0 ? (
          <p className="text-sm text-gray-500">
            Nenhum membro ainda — você é o único na conta.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between rounded-lg border border-gray-800 bg-gray-900/50 p-3"
              >
                <div>
                  <p className="text-sm text-white">{m.email ?? m.id.slice(0, 8)}</p>
                  <p className="text-xs text-gray-500">
                    Desde {new Date(m.created_at).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeMember(m.id)}
                  className="text-sm text-gray-400 hover:text-red-400"
                >
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Consumo por membro (mês) */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-white">Consumo de créditos no mês</p>
        {usage.length === 0 ? (
          <p className="text-sm text-gray-500">Sem consumo neste mês.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-gray-800">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-800 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-2 pl-3">Usuário</th>
                  <th className="p-2">Créditos gastos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800">
                {usage.map((u) => (
                  <tr key={u.email} className="text-gray-300">
                    <td className="p-2 pl-3">{u.email}</td>
                    <td className="p-2 font-medium text-white">{u.credits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

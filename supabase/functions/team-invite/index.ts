// Edge Function: team-invite. Dono da conta convida um membro por e-mail,
// respeitando os assentos do plano. Exige JWT (verify_jwt = true).

import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SITE_URL = Deno.env.get('SITE_URL');

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'missing authorization' }, 401);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
  } = await userClient.auth.getUser();
  if (!user) return json({ error: 'unauthorized' }, 401);

  const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Só dono de conta (owner_id null) convida. Membro não convida.
  const { data: prof } = await service
    .from('profiles')
    .select('owner_id, is_active')
    .eq('id', user.id)
    .single();
  if (!prof || prof.owner_id) return json({ error: 'apenas o dono da conta convida' }, 403);
  if (prof.is_active === false) return json({ error: 'conta inativa' }, 403);

  let email: string | undefined;
  try {
    ({ email } = await req.json());
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (!email || !EMAIL_RE.test(email)) return json({ error: 'e-mail inválido' }, 400);

  // Assentos disponíveis?
  const { data: seat } = await service.rpc('account_seat_usage', { p_owner: user.id });
  const row = Array.isArray(seat) ? seat[0] : seat;
  if (row && row.used >= row.seats) {
    return json(
      { error: `Sem assentos disponíveis (${row.used}/${row.seats}). Faça upgrade do plano.` },
      402,
    );
  }

  // Registra o convite (vincula o membro ao dono quando ele se cadastrar).
  const { error: invErr } = await service
    .from('team_invites')
    .insert({ owner_id: user.id, email });
  if (invErr) return json({ error: invErr.message }, 500);

  // Envia o convite por e-mail.
  const { error: mailErr } = await service.auth.admin.inviteUserByEmail(
    email,
    SITE_URL ? { redirectTo: `${SITE_URL}/login` } : undefined,
  );
  if (mailErr) return json({ error: mailErr.message }, 400);

  return json({ ok: true }, 200);
});

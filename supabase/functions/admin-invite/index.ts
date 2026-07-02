// Edge Function: admin-invite.
// Envia convite por e-mail (Supabase auth admin API). Só admin pode chamar.
// Exige JWT (verify_jwt = true, padrão); a checagem de papel é feita aqui dentro.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SITE_URL = Deno.env.get('SITE_URL'); // opcional: base de redirecionamento

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // --- Autenticação do chamador ---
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

  // --- Só admin convida ---
  const { data: prof } = await service
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (prof?.role !== 'admin') return json({ error: 'forbidden' }, 403);

  // --- Validação ---
  let email: string | undefined;
  try {
    ({ email } = await req.json());
  } catch {
    return json({ error: 'invalid json' }, 400);
  }
  if (!email || !EMAIL_RE.test(email)) {
    return json({ error: 'e-mail inválido' }, 400);
  }

  // --- Envia o convite ---
  const { error } = await service.auth.admin.inviteUserByEmail(
    email,
    SITE_URL ? { redirectTo: `${SITE_URL}/login` } : undefined,
  );
  if (error) return json({ error: error.message }, 400);

  return json({ ok: true }, 200);
});

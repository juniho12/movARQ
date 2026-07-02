import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth';
import type { Profile } from './types';

// Busca o profile do usuário logado (créditos). Reusado no dashboard e no /new.
export function useProfile() {
  const { session } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!session) return;
    let active = true;
    Promise.all([
      supabase
        .from('profiles')
        .select('id, credits, logo_url, role, is_active, email, owner_id, created_at')
        .eq('id', session.user.id)
        .single(),
      supabase.rpc('account_credits'),
    ]).then(([prof, acct]) => {
      if (!active) return;
      // Créditos exibidos = pool da conta (do dono), não os do membro.
      const data = prof.data
        ? { ...prof.data, credits: (acct.data as number | null) ?? prof.data.credits }
        : null;
      setProfile(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session]);

  return { profile, loading };
}

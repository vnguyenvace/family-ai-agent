import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { supabase, type Member } from './supabase';

type SessionState = {
  loading: boolean;
  session: Session | null;
  /** The signed-in person's family member row; null until they create or join a household. */
  member: Member | null;
  refreshMember: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMember = useCallback(async (s: Session | null) => {
    if (!s) {
      setMember(null);
      return;
    }
    const { data, error } = await supabase
      .from('family_members')
      .select('*')
      .eq('auth_user_id', s.user.id)
      .maybeSingle();
    if (error) console.warn('Failed to load member', error.message);
    setMember(data ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadMember(data.session);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // Defer DB calls out of the auth callback, as supabase-js recommends.
      setTimeout(() => loadMember(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadMember]);

  const value: SessionState = {
    loading,
    session,
    member,
    refreshMember: () => loadMember(session),
    signOut: async () => {
      await supabase.auth.signOut();
    },
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

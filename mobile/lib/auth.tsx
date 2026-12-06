import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { supabase, supabaseConfigError } from './supabase';

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  error: string | null;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
let authErrorReporter: ((message: string) => void) | null = null;

export function reportAuthError(message: string) {
  authErrorReporter?.(message);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setError(supabaseConfigError);
      setLoading(false);
      return;
    }

    let active = true;
    let authEventReceived = false;
    authErrorReporter = setError;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (active) {
        if (event !== 'INITIAL_SESSION') {
          authEventReceived = true;
        }
        setSession(nextSession);
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          setError(null);
        }
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) {
          return;
        }
        if (sessionError) {
          setError(sessionError.message);
        } else {
          setError(null);
        }
        if (!authEventReceived) {
          setSession(data.session);
        }
        setLoading(false);
      })
      .catch((sessionError: unknown) => {
        if (active) {
          setError(
            sessionError instanceof Error
              ? sessionError.message
              : 'Unable to load your session.',
          );
          setLoading(false);
        }
      });

    return () => {
      active = false;
      if (authErrorReporter === setError) {
        authErrorReporter = null;
      }
      subscription.unsubscribe();
    };
  }, []);

  async function signOut() {
    if (!supabase) {
      throw new Error(supabaseConfigError ?? 'Supabase is not configured.');
    }
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      throw signOutError;
    }
  }

  return (
    <AuthContext.Provider value={{ session, loading, error, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return context;
}

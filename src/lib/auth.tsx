import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import { supabase, Profile } from './supabase';

interface AuthState {
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  isStaff: boolean;
}

const AuthContext = createContext<AuthState>({
  profile: null,
  loading: true,
  signIn: async () => null,
  signOut: async () => {},
  refresh: async () => {},
  isStaff: false,
});

const STAFF_ROLES = new Set([
  'super_admin', 'commissioner', 'department_head', 'operations_controller',
  'field_officer', 'maintenance_engineer', 'iot_admin', 'data_analyst',
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    setProfile(data ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await loadProfile();
      } finally {
        setLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setProfile(null);
      if (event === 'SIGNED_IN') (async () => { await loadProfile(); })();
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return error.message;
    await loadProfile();
    return null;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        signIn,
        signOut,
        refresh: loadProfile,
        isStaff: !!profile && STAFF_ROLES.has(profile.role),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

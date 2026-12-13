import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import { supabase, Profile } from './supabase';
import { STAFF_ROLES } from './rbac';

interface AuthState {
  profile: Profile | null;
  loading: boolean;
  signIn: (identifier: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  isStaff: boolean;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
}

const AuthContext = createContext<AuthState>({
  profile: null,
  loading: true,
  signIn: async () => null,
  signOut: async () => {},
  refresh: async () => {},
  isStaff: false,
  hasPermission: () => false,
  hasAnyPermission: () => false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    setProfile(user ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await loadProfile();
      } finally {
        setLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event, user) => {
      if (event === 'SIGNED_OUT') setProfile(null);
      if (event === 'SIGNED_IN') {
        if (user) setProfile(user);
        else loadProfile();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const signIn = async (identifier: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: identifier, password });
    if (error) return error.message;
    await loadProfile();
    return null;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
  };

  const hasPermission = useCallback(
    (permission: string) => {
      if (!profile) return false;
      return Array.isArray(profile.permissions) && profile.permissions.includes(permission);
    },
    [profile]
  );

  const hasAnyPermission = useCallback(
    (permissions: string[]) => {
      if (!profile) return false;
      const set = new Set(profile.permissions ?? []);
      return permissions.some((p) => set.has(p));
    },
    [profile]
  );

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        signIn,
        signOut,
        refresh: loadProfile,
        isStaff: !!profile && STAFF_ROLES.has(profile.role),
        hasPermission,
        hasAnyPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

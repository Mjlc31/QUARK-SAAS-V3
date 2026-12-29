import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, ApiResult } from '../types';
import { finalKey, finalUrl, refreshSessionSingleFlight, supabase } from '../lib/supabaseClient';
import { limparRascunho } from '../lib/contractDraft';
import { dropLiveCache } from '../lib/live';

// Cópias antigas com dados de clientes (CRM e financeiro): saem na abertura do app e ao sair da conta.
const dropOldCopies = () => ['quark_crm_kanban_v4', 'quark_financial_transactions'].forEach(dropLiveCache);
dropOldCopies();

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isRecoveryMode: boolean;
  isSupabaseConnected: boolean;
  login: (email: string, password: string) => Promise<ApiResult<void>>;
  signUp: (name: string, email: string, password: string) => Promise<ApiResult<void>>;
  resetPassword: (email: string) => Promise<ApiResult<void>>;
  updatePassword: (password: string) => Promise<ApiResult<void>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const offlineUserStr = localStorage.getItem('quark_offline_user');
      if (offlineUserStr) return JSON.parse(offlineUserStr);
      
      const sbSession = localStorage.getItem('quark-auth-token');
      if (sbSession) {
         const parsed = JSON.parse(sbSession);
         if (parsed?.user) {
            const isPartner = parsed.user.email === 'arthurmoraesp12@gmail.com' || parsed.user.email === 'ctt.andersonalves@gmail.com' || parsed.user.email?.includes('admin');
            return {
              id: parsed.user.id,
              email: parsed.user.email!,
              name: parsed.user.user_metadata?.name || parsed.user.email?.split('@')[0] || 'Usuário',
              role: isPartner ? 'Admin' : 'Sales',
              avatarInitials: (parsed.user.user_metadata?.name || parsed.user.email || 'U').substring(0, 2).toUpperCase()
            };
         }
      }
    } catch (e) {}
    return null;
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(() => {
    return Boolean(finalUrl && finalKey);
  });

  const resolveUserProfile = async (sessionUser: any): Promise<User> => {
    const isPartnerAdmin = 
      sessionUser.email === 'arthurmoraesp12@gmail.com' || 
      sessionUser.email === 'ctt.andersonalves@gmail.com' ||
      sessionUser.email?.includes('admin');

    let profileName = sessionUser.user_metadata?.name || sessionUser.email?.split('@')[0] || 'Usuário';
    let profileRole: User['role'] = isPartnerAdmin ? 'Admin' : 'Sales';
    let profileInitials = (profileName || sessionUser.email || 'U').substring(0, 2).toUpperCase();

    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('name, role, avatar_initials')
        .eq('id', sessionUser.id)
        .maybeSingle();

      if (profile) {
        if (profile.name) profileName = profile.name;
        if (profile.role) profileRole = profile.role as User['role'];
        if (profile.avatar_initials) profileInitials = profile.avatar_initials;
      }
    } catch (e) {
      console.warn('Could not fetch profile, using defaults:', e);
    }

    if (isPartnerAdmin) {
      profileRole = 'Admin';
    }

    return {
      id: sessionUser.id,
      email: sessionUser.email!,
      name: profileName,
      role: profileRole,
      avatarInitials: profileInitials
    };
  };

  useEffect(() => {
    if (window.location.hash && window.location.hash.includes('type=recovery')) {
      setIsRecoveryMode(true);
    }

    checkSupabaseConnection();

    let initialLoadHandled = false;

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        initialLoadHandled = true;
        const currentUser = await resolveUserProfile(session.user);
        setUser(currentUser);
      } else {
        const offlineUserStr = localStorage.getItem('quark_offline_user');
        if (offlineUserStr) {
          initialLoadHandled = true;
          setUser(JSON.parse(offlineUserStr));
        } else {
          // Token ausente ou expirado no boot: evita sessão "zumbi" sem JWT válido
          setUser(null);
        }
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setIsRecoveryMode(true);
      if (event === 'SIGNED_OUT') dropOldCopies();

      if (session?.user) {
        if (initialLoadHandled && event === 'INITIAL_SESSION') return;
        initialLoadHandled = true;
        localStorage.removeItem('quark_offline_user');
        setIsSupabaseConnected(true);

        // NUNCA aguardar queries Supabase dentro do callback de onAuthStateChange (causa deadlock em signInWithPassword no supabase-js v2)
        const sessionUser = session.user;
        setTimeout(() => {
          resolveUserProfile(sessionUser).then((newUser) => {
            setUser(newUser);
            checkSupabaseConnection();
          }).catch(() => {});
        }, 0);
      } else if (!localStorage.getItem('quark_offline_user')) {
        setUser(null);
      }
    });

    const onAuthExpired = () => {
      setIsSupabaseConnected(false);
      if (!localStorage.getItem('quark_offline_user')) {
        setUser(null);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkSupabaseConnection();
      }
    };
    const onOnline = () => {
      void checkSupabaseConnection();
    };
    const onOffline = () => {
      setIsSupabaseConnected(false);
    };

    window.addEventListener('quark:auth-expired', onAuthExpired);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const connInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkSupabaseConnection();
      }
    }, 30000);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener('quark:auth-expired', onAuthExpired);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(connInterval);
    };
  }, []);

  const checkSupabaseConnection = async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsSupabaseConnected(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const { data: sess } = await supabase.auth.getSession();
      let token = sess?.session?.access_token ?? null;
      const expiresAtMs = (sess?.session?.expires_at ?? 0) * 1000;

      // Se o JWT estiver expirado ou a menos de 60s de expirar, renova proativamente antes de testar o banco
      if (token && expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
        token = await refreshSessionSingleFlight();
      }

      if (!token) {
        setIsSupabaseConnected(false);
        return;
      }

      const { error } = await supabase
        .from('opportunities')
        .select('id', { head: true, count: 'exact' })
        .limit(1)
        .abortSignal(controller.signal);

      const isConnected =
        !error ||
        (error.code !== 'PGRST301' &&
          error.code !== '42501' &&
          !error.message?.includes('fetch') &&
          !error.message?.includes('network') &&
          !error.message?.includes('AbortError'));
      setIsSupabaseConnected(isConnected);
      if (!isConnected) console.warn("⚠️ Supabase status notice:", error?.message);
    } catch {
      setIsSupabaseConnected(false);
    } finally {
      clearTimeout(timer);
    }
  };

  const login = async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const isAuthError = error.message.includes('Invalid login credentials') || error.message.includes('not found') || error.status === 400 || error.status === 422;
        if (isAuthError) return { error: { message: error.message, status: error.status } };

        setIsSupabaseConnected(false);
        const fallbackUser: User = { id: 'offline-user-id', email, name: 'Modo Offline', role: 'Admin', avatarInitials: email.substring(0, 2).toUpperCase() };
        setUser(fallbackUser);
        localStorage.setItem('quark_offline_user', JSON.stringify(fallbackUser));
        return { error: null };
      }
      setIsSupabaseConnected(true);
      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return { error: { message } };
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async (name: string, email: string, password: string) => {
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signUp({ email, password, options: { data: { name } } });
      if (error) {
        if (error.message.includes('already registered') || error.status === 422) return { error: { message: error.message } };
        setIsSupabaseConnected(false);
        const fallbackUser: User = { id: 'offline-user-id', email, name, role: 'Admin', avatarInitials: name.substring(0, 2).toUpperCase() };
        setUser(fallbackUser);
        localStorage.setItem('quark_offline_user', JSON.stringify(fallbackUser));
        return { error: null };
      }
      setIsSupabaseConnected(true);
      return { error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return { error: { message } };
    } finally {
      setIsLoading(false);
    }
  };

  const resetPassword = async (email: string) => {
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      return { error: error ? { message: error.message } : null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return { error: { message } };
    } finally {
      setIsLoading(false);
    }
  };

  const updatePassword = async (password: string) => {
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (!error) {
        setIsRecoveryMode(false);
        window.history.replaceState(null, '', window.location.pathname);
      }
      return { error: error ? { message: error.message } : null };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return { error: { message } };
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    localStorage.removeItem('quark_offline_user');
    dropOldCopies();
    limparRascunho();
    await supabase.auth.signOut();
    setUser(null);
    setIsRecoveryMode(false);
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, isRecoveryMode, isSupabaseConnected, login, signUp, resetPassword, updatePassword, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

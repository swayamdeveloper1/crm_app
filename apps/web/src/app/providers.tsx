import { createContext, useContext, useEffect, useState } from 'react';
import { authService } from '../services/authService';

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  loginName?: string;
  isActive?: boolean;
  roles?: string[];
  teamId?: string | null;
  permissions?: { code: string; scope: string }[];
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  login: (credentials: { email: string; password: string }) => Promise<{ user: AuthUser; token: string }>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('crm_auth_token');
    if (!token) {
      setLoading(false);
      return;
    }

    authService.getCurrentUser()
      .then((res) => setUser(res.data as AuthUser))
      .catch(() => {
        localStorage.removeItem('crm_auth_token');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (!localStorage.getItem('crm_auth_token')) return;
      authService.getCurrentUser()
        .then((res) => setUser(res.data as AuthUser))
        .catch((err: unknown) => {
          const status = typeof err === 'object' && err !== null && 'status' in err ? Number((err as { status?: number }).status) : 0;
          if (status === 401) {
            localStorage.removeItem('crm_auth_token');
            setUser(null);
          }
        });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const login = async (credentials: { email: string; password: string }) => {
    const data = await authService.login(credentials);
    setUser(data.user);
    return data;
  };

  const logout = async () => {
    await authService.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return value;
}

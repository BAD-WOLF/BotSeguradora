import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, onTokenChange, refresh, setToken } from './api';
import type { Tenant, User } from './types';

interface AuthState {
  user: User | null;
  tenant: Tenant | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: Record<string, string>) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  /** entra com a sessão devolvida pela API (confirmar e-mail, redefinir senha) */
  acceptSession: (accessToken: string) => Promise<void>;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    try {
      const me = await api<{ user: User; tenant: Tenant }>('/auth/me');
      setUser(me.user);
      setTenant(me.tenant);
    } catch {
      setUser(null);
      setTenant(null);
    }
  };

  useEffect(() => {
    // sessão persiste via cookie httpOnly de refresh
    refresh()
      .then((ok) => (ok ? reload() : undefined))
      .finally(() => setLoading(false));
    return onTokenChange((t) => {
      if (!t) setUser(null);
    });
  }, []);

  const value: AuthState = {
    user,
    tenant,
    loading,
    reload,
    async acceptSession(accessToken) {
      setToken(accessToken);
      await reload();
    },
    async login(email, password) {
      const r = await api<{ accessToken: string }>('/auth/login', { body: { email, password } });
      setToken(r.accessToken);
      await reload();
    },
    async register(data) {
      const r = await api<{ accessToken: string }>('/auth/register', { body: data });
      setToken(r.accessToken);
      await reload();
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      setToken(null);
      setUser(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

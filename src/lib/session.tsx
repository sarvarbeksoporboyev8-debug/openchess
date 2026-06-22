// Session context — current user + auth actions, shared across the app.
import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { api, User, setToken } from "./api";

interface SessionCtx {
  user: User | null;
  loading: boolean;
  login: (usernameOrEmail: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  social: (provider: "google" | "apple", idToken: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    try { const { user } = await api.me(); if (!user) setToken(null); setUser(user); } // clear a dead token at boot
    catch { setUser(null); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);
  // when any API call hits an expired session, drop the user immediately
  useEffect(() => {
    const onUnauth = () => setUser(null);
    window.addEventListener("oc:unauthorized", onUnauth);
    return () => window.removeEventListener("oc:unauthorized", onUnauth);
  }, []);

  const login = async (id: string, pw: string) => { const { user } = await api.login(id, pw); setUser(user); };
  const register = async (u: string, e: string, pw: string) => { const { user } = await api.register(u, e, pw); setUser(user); };
  const social = async (provider: "google" | "apple", idToken: string, name?: string) => { const { user } = await api.social(provider, idToken, name); setUser(user); };
  const logout = async () => { await api.logout(); setUser(null); };

  return <Ctx.Provider value={{ user, loading, login, register, social, logout, refresh }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession must be used within SessionProvider");
  return c;
}

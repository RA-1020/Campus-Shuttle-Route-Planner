import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, setCsrfToken } from '../api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | error

  const refresh = useCallback(async () => {
    try {
      const data = await get('/auth/me');
      setCsrfToken(data.csrfToken);
      setUser(data.user);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const value = useMemo(() => ({
    user,
    status,
    isAdmin: user?.role === 'admin',
    refresh,
    signIn: async (email, password) => (await post('/auth/login', { email, password })).user,
    register: async (name, email, password) => (await post('/auth/register', { name, email, password })).user,
    setUser,
    signOut: async () => { await post('/auth/logout'); setUser(null); },
  }), [user, status, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

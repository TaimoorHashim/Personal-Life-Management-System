import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage, isUnauthorized, type User } from './api';

type Session = {
  user: User | null | undefined;
  error: string;
  setUser: (value: User | null) => void;
  reload: () => Promise<void>;
};
const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    setError('');
    try {
      setUser(await api.me());
    } catch (cause) {
      if (isUnauthorized(cause)) setUser(null);
      else setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const root = document.documentElement;
    const theme = user?.settings.theme ?? 'SYSTEM';
    if (theme === 'SYSTEM') delete root.dataset.theme;
    else root.dataset.theme = theme.toLowerCase();
  }, [user?.settings.theme]);

  return <SessionContext.Provider value={{ user, setUser, error, reload }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('SessionProvider missing');
  return session;
}

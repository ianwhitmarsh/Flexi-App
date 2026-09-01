/** App-wide session/account context. Wraps the active backend. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { Backend } from './backend';
import { getBackend } from './getBackend';
import { getPushToken } from './push';
import type { Account, Impersonation } from './types';

interface SessionValue {
  backend: Backend;
  account: Account | null;
  loading: boolean;
  isLive: boolean;
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Set while Flexi support is inside someone's account. */
  actingAs: Impersonation | null;
  /** Hand the app back to whoever was signed in before support opened it. */
  stopActingAs: () => Promise<void>;
  /**
   * Where to land after a support session ends — the back-office record it was
   * opened from. Held here rather than navigated from the banner because the
   * account goes null in the same tick, and the auth gate would otherwise win
   * the race and send a now-accountless app to the welcome screen.
   */
  supportReturn: { kind: string; id: string } | null;
  clearSupportReturn: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const backend = useMemo(() => getBackend(), []);
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [actingAs, setActingAs] = useState<Impersonation | null>(null);
  const [supportReturn, setSupportReturn] = useState<{ kind: string; id: string } | null>(null);

  const refresh = useCallback(async () => {
    const [acc, acting] = await Promise.all([backend.getAccount(), backend.getActingAs()]);
    setAccount(acc);
    setActingAs(acting);
  }, [backend]);

  const stopActingAs = useCallback(async () => {
    const target = actingAs
      ? { kind: actingAs.role === 'worker' ? 'worker' : 'business', id: actingAs.userId }
      : null;
    await backend.adminStopActingAs();
    setSupportReturn(target);
    await refresh();
  }, [backend, refresh, actingAs]);

  const clearSupportReturn = useCallback(() => setSupportReturn(null), []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [acc, acting] = await Promise.all([backend.getAccount(), backend.getActingAs()]);
        if (!active) return;
        setAccount(acc);
        setActingAs(acting);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [backend]);

  // Register this device for offer pushes once we know who's signed in.
  const userId = account?.session.userId;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    (async () => {
      const token = await getPushToken();
      if (!active || !token) return;
      try {
        await backend.registerPushToken(token);
      } catch {
        // Push is a nicety; never block the session on it.
      }
    })();
    return () => {
      active = false;
    };
  }, [backend, userId]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      await backend.signIn(email, password);
      await refresh();
    },
    [backend, refresh],
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      await backend.signUp(email, password);
      await refresh();
    },
    [backend, refresh],
  );

  const signOut = useCallback(async () => {
    await backend.signOut();
    setAccount(null);
  }, [backend]);

  const value = useMemo<SessionValue>(
    () => ({
      backend,
      account,
      loading,
      isLive: backend.isLive,
      refresh,
      signIn,
      signUp,
      signOut,
      actingAs,
      stopActingAs,
      supportReturn,
      clearSupportReturn,
    }),
    [backend, account, loading, refresh, signIn, signUp, signOut, actingAs, stopActingAs, supportReturn, clearSupportReturn],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}

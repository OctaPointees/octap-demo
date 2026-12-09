"use client";

import { createOctapAuth, type OctapAuth, type OctapUser } from "@octap/browser-sdk";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { setTokenGetter } from "@/lib/api";
import type { PublicOctapEnv } from "@/lib/env.public";

export type AuthStatus = "unconfigured" | "loading" | "signed-in" | "signed-out";

interface AuthContextValue {
  /** Null when the store's OctaP organization ID isn't set. */
  auth: OctapAuth | null;
  user: OctapUser | null;
  status: AuthStatus;
  /** True after a session ended on its own (expiry, or the server refused the token). */
  sessionExpired: boolean;
  /** Call when the server answers 401 to a signed-in request. Signs out and shows the notice. */
  expireSession: () => void;
  signOut: () => Promise<void>;
  /** OctaP's receipt site, for "View receipt" links; null when the store isn't set up. */
  receiptUrl: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let authSingleton: OctapAuth | null | undefined;

/** One OctapAuth per page. The session sits in sessionStorage (`persistence: 'session'`). */
function getAuth(env: PublicOctapEnv | null): OctapAuth | null {
  if (authSingleton !== undefined) return authSingleton;
  authSingleton = env
    ? createOctapAuth({
        organizationId: env.organizationId,
        ...(env.apiUrl ? { apiBaseUrl: env.apiUrl } : {}),
        persistence: "session",
      })
    : null;
  return authSingleton;
}

/** `config` is read by the server per request and passed down, so server and browser agree on it. */
export function AuthProvider({ config, children }: { config: PublicOctapEnv | null; children: ReactNode }) {
  const [user, setUser] = useState<OctapUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => (config ? "loading" : "unconfigured"));
  const [sessionExpired, setSessionExpired] = useState(false);
  // set while the customer signs out on purpose, so that sign-out is not shown as an expiry
  const signingOut = useRef(false);
  const lastUser = useRef<OctapUser | null>(null);

  useEffect(() => {
    // the SDK touches window/sessionStorage, so create it only in the browser
    const instance = getAuth(config);
    if (!instance) return;
    setTokenGetter(() => (instance.currentUser ? instance.getIdToken() : null));
    const unsubscribe = instance.onAuthStateChanged((next) => {
      if (!next && lastUser.current && !signingOut.current) setSessionExpired(true);
      if (next) setSessionExpired(false);
      signingOut.current = false;
      lastUser.current = next;
      setUser(next);
      setStatus(next ? "signed-in" : "signed-out");
    });
    return () => {
      unsubscribe();
      setTokenGetter(null);
    };
    // config comes from the server once per page load and never changes afterwards
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // status only leaves "loading" inside the SDK listener, which runs in the browser,
  // so the SDK is never created during server rendering
  const auth = status === "signed-in" || status === "signed-out" ? getAuth(config) : null;

  const signOut = useCallback(async () => {
    if (!auth) return;
    signingOut.current = true;
    setSessionExpired(false);
    await auth.signOut();
  }, [auth]);

  const expireSession = useCallback(() => {
    if (!auth || !auth.currentUser) return;
    setSessionExpired(true);
    signingOut.current = true; // the notice is already set; skip the listener's own check
    void auth.signOut();
  }, [auth]);

  const value = useMemo<AuthContextValue>(
    () => ({ auth, user, status, sessionExpired, expireSession, signOut, receiptUrl: config?.receiptUrl ?? null }),
    [auth, user, status, sessionExpired, expireSession, signOut, config],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

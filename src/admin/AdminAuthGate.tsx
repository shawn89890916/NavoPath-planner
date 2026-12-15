import { useEffect, useState, type ReactNode } from "react";
import { Button, Input } from "../components/UiPrimitives";
import { callAdminAction, errorText, isConfigured, onAccessDenied, onAuthStateChange, signInWithPassword, signOut } from "./adminApi";
import type { AdminSession } from "./types";
import type { Messages } from "./i18n";

export function Brand() {
  return <span className="brand"><img src="/navopath-icon.png" alt="" width="36" height="36" />NavoPath Admin</span>;
}

export function AdminAuthGate({ t, tools, children }: {
  t: Messages; tools: ReactNode; children: (session: AdminSession, logout: () => void) => ReactNode;
}) {
  const [token, setToken] = useState<string | null>();
  const [verified, setVerified] = useState<{ token: string; session: AdminSession }>();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => onAuthStateChange(setToken), []);
  useEffect(() => {
    setError(undefined);
    setVerified(undefined);
    if (!token) return;
    let active = true;
    const stop = onAccessDenied((current, failure) => {
      if (token === current) {
        active = false;
        setVerified(undefined);
        setError(failure);
      }
    });
    callAdminAction<AdminSession>("session.me").then(value => {
      if (active) setVerified({ token, session: value });
    }).catch(e => { if (active) setError(e); });
    return () => { active = false; stop(); };
  }, [token, retry]);

  async function authenticate(task: () => Promise<void>) {
    setPending(true);
    setError(undefined);
    try { await task(); }
    catch (e) { setVerified(undefined); setError(e); }
    finally { setPending(false); }
  }
  const logout = () => { setVerified(undefined); void authenticate(signOut); };
  if (token && verified?.token === token) return children(verified.session, logout);
  return <main className="gate">
    <div className="gate-tools">{tools}</div>
    <section className="sign-in">
      <h1><Brand /></h1>
      {!isConfigured ? <>
        <p>{t.config}</p>
        <code>VITE_ADMIN_SUPABASE_URL<br />VITE_ADMIN_SUPABASE_ANON_KEY</code>
      </> : token === null ? <form onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void authenticate(() => signInWithPassword(String(fields.get("email")).trim(), String(fields.get("password"))));
      }}>
        <p>{t.loginHint}</p>
        <label>{t.email}<Input type="email" name="email" autoComplete="username" required /></label>
        <label>{t.password}<Input type="password" name="password" autoComplete="current-password" required /></label>
        <Button type="submit" variant="primary" pending={pending}>{pending ? t.loading : t.login}</Button>
      </form> : !error ? <p role="status">{t.loading}</p> : null}
      {!!error && <p role="alert">{errorText(error, t)}</p>}
      {token && !!error && <div className="actions">
        <Button onClick={() => setRetry(n => n + 1)}>{t.retry}</Button>
        <Button variant="primary" onClick={logout}>{t.logout}</Button>
      </div>}
    </section>
  </main>;
}

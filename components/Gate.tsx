'use client';
import { useEffect, useState } from 'react';
import { ApiError, get, post } from './api';

/** Shown until a database is connected. Nothing else can work without one. */
export function NoDatabase({ reason }: { reason?: string }) {
  return (
    <div className="gate">
      <div className="box">
        <h1>Static needs its database</h1>
        {reason === 'database-unreachable' ? (
          <div className="notice warn">A database is connected, but it isn&apos;t answering. Wait a minute and reload.</div>
        ) : (
          <>
            <div className="muted">One-time setup in Vercel. It&apos;s free.</div>
            <ol>
              <li>Open <b>vercel.com</b> and click the <b>static</b> project.</li>
              <li>Click <b>Storage</b> in the top menu.</li>
              <li>Click <b>Create Database</b>, pick <b>Neon</b>, then <b>Continue</b>.</li>
              <li>Keep the <b>Free</b> plan, click <b>Create</b>, then <b>Connect</b>.</li>
              <li>Tell Claude &quot;database done&quot; so the site gets restarted.</li>
            </ol>
          </>
        )}
        <button className="btn" onClick={() => location.reload()}>Check again</button>
      </div>
    </div>
  );
}

const NAME_KEY = 'static-name';
const rememberName = (name: string) => { try { if (name) localStorage.setItem(NAME_KEY, name); else localStorage.removeItem(NAME_KEY); } catch { /* private mode */ } };

/** What someone sees when they open an invite link: a name, a password, and they're in. */
export function Join({ token, onDone }: { token: string; onDone: () => void }) {
  const [invite, setInvite] = useState<{ name: string; reset: boolean } | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ name: string; reset: boolean }>(`/api/invite?token=${encodeURIComponent(token)}`)
      .then((i) => { setInvite(i); setName(i.name); })
      .catch((e) => setError((e as Error).message));
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await post<{ name: string }>('/api/join', { token, name, password });
      rememberName(r.name);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server.");
      setBusy(false);
    }
  }

  return (
    <div className="gate">
      <div className="box">
        <div className="brand" style={{ padding: 0 }}><span className="dot" /> Static</div>
        {!invite && !error && <span className="spinner" />}
        {!invite && error && <><div className="notice err">{error}</div><button className="btn" onClick={onDone}>Go to sign-in</button></>}
        {invite && (
          <>
            <h1>{invite.reset ? 'Pick a new password' : 'Make it yours'}</h1>
            <div className="muted">{invite.reset ? `This replaces the password for ${invite.name}.` : 'Videos, live streams, scores and news on one page. This link sets up your own Static, and next you pick what shows up in it.'}</div>
            <form onSubmit={submit}>
              <input type="text" autoComplete="username" aria-label="Your name" placeholder="Your name" maxLength={40} value={name} readOnly={invite.reset} onChange={(e) => setName(e.target.value)} />
              <input type="password" autoFocus autoComplete="new-password" aria-label="Password" placeholder="Make a password (8 or more characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
              <div className="muted">You&apos;ll sign in with this name and password, so save them.</div>
              {error && <div className="notice err">{error}</div>}
              <button className="btn primary large" disabled={busy || !name.trim() || password.length < 8}>{busy ? <span className="spinner" /> : null} {invite.reset ? 'Save and sign in' : 'Set up my Static'}</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/** First run makes the password; after that this is the sign-in box. */
export function SignIn({ firstRun, onDone }: { firstRun: boolean; onDone: () => void }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } });
  const [named, setNamed] = useState(name !== ''); // someone who was invited signs in with a name too
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (firstRun && password !== again) { setError("Those two don't match."); return; }
    setBusy(true);
    setError('');
    try {
      await post(firstRun ? '/api/setup' : '/api/login', { password, name: !firstRun && named ? name : undefined });
      if (!firstRun) rememberName(named ? name.trim() : '');
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gate">
      <div className="box">
        <div className="brand" style={{ padding: 0 }}><span className="dot" /> Static</div>
        <h1>{firstRun ? 'Make your password' : 'Sign in'}</h1>
        {firstRun && <div className="muted">This is the owner&apos;s login. Save it in 1Password. At least 8 characters.</div>}
        <form onSubmit={submit}>
          {named && !firstRun && <input type="text" autoComplete="username" aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />}
          <input type="password" autoFocus autoComplete={firstRun ? 'new-password' : 'current-password'} placeholder="Password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          {firstRun && (
            <input type="password" autoComplete="new-password" placeholder="Password again" value={again} onChange={(e) => setAgain(e.target.value)} />
          )}
          {error && <div className="notice err">{error}</div>}
          <button className="btn primary large" disabled={busy || password.length === 0 || (named && !firstRun && !name.trim())}>{firstRun ? 'Save and open Static' : 'Sign in'}</button>
          {!firstRun && <button type="button" className="btn ghost" onClick={() => setNamed(!named)}>{named ? 'This is my Static (no name needed)' : 'Someone invited me'}</button>}
        </form>
      </div>
    </div>
  );
}

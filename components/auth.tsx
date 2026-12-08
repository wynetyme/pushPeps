'use client';
import { useEffect, useRef, useState } from 'react';
import { FlaskConical, ShieldCheck, ArrowUpRight, LoaderCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/data';
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <FlaskConical size={25} strokeWidth={1.7} />
      </span>
      <span>
        Pep<span className="brand-light">Up</span>
        <small>TEAM OPERATIONS</small>
      </span>
    </div>
  );
}
export function AuthScreen({ setup = false, onDone }: { setup?: boolean; onDone?: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'pin' | 'register' | 'email' | 'reset'>('pin');
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [message, setMessage] = useState('');
  async function loadAccounts() {
    fetch('/api/pin', { cache: 'no-store' })
      .then((response) => response.json())
      .then((result) => setAccounts(result.accounts || []))
      .catch(() => setError('Unable to load team names. Try refreshing.'));
  }
  useEffect(() => {
    if (setup) return;
    void loadAccounts();
  }, [setup, mode]);
  async function submit(form: React.FormEvent<HTMLFormElement>) {
    form.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const fields = new FormData(form.currentTarget);
    try {
      if (!supabase) return;
      if (setup) {
        const { error } = await supabase.auth.updateUser({
          password: String(fields.get('password')),
        });
        if (error) throw error;
        window.history.replaceState({}, '', '/');
        onDone?.();
      } else if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(String(fields.get('email')), {
          redirectTo: `${window.location.origin}/?setup=1`,
        });
        if (error) throw error;
        setMessage('If that account exists, a password reset link is on its way.');
      } else if (mode === 'email') {
        const { error } = await supabase.auth.signInWithPassword({
          email: String(fields.get('email')),
          password: String(fields.get('password')),
        });
        if (error) throw error;
      } else {
        const response = await fetch('/api/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: mode === 'register' ? 'register' : 'login',
            ...Object.fromEntries(fields),
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to continue.');
        if (mode === 'register') {
          setMessage(
            'Your account is created. Ask an Admin to approve it, then select your name to sign in.',
          );
          setMode('pin');
        } else {
          const { error } = await supabase.auth.setSession({
            access_token: result.session.access_token,
            refresh_token: result.session.refresh_token,
          });
          if (error) throw error;
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <aside className="auth-story">
        <Brand />
        <div>
          <span className="eyebrow">ONE TEAM. ONE WORKSPACE.</span>
          <h1>
            A little more
            <br />
            in sync.
          </h1>
          <p>
            Clear availability. Smoother labeling.
            <br />A shared view of the work ahead.
          </p>
        </div>
        <span className="auth-foot">
          <ShieldCheck size={18} /> A private workspace for your team
        </span>
      </aside>
      <section className="auth-side">
        <div className="auth-box">
          <span className="eyebrow">WELCOME TO PEPUP</span>
          <h1>
            {setup
              ? 'Make yourself at home.'
              : mode === 'register'
                ? 'Create your PIN.'
                : mode === 'reset'
                  ? 'Reset your password.'
                  : 'Good to see you.'}
          </h1>
          <p className="muted">
            {setup
              ? 'Choose a password for your individual account.'
              : mode === 'register'
                ? 'Enter your first name, last initial, and a four-digit PIN twice.'
                : mode === 'reset'
                  ? 'We’ll send a link to your work email.'
                  : mode === 'pin'
                    ? 'Select your name and enter your four-digit PIN.'
                    : 'Sign in with your existing work email.'}
          </p>
          <form onSubmit={submit} className="stack">
            {!setup && mode === 'pin' && (
              <>
                <label>
                  Your name
                  <select name="id" required defaultValue="">
                    <option value="" disabled>
                      Select your name
                    </option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="text-button" onClick={() => void loadAccounts()}>
                  Refresh approved names
                </button>
              </>
            )}
            {!setup && mode === 'register' && (
              <>
                <label>
                  First name
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required
                    maxLength={30}
                    placeholder="First name"
                  />
                </label>
                <label>
                  Last-name initial
                  <input name="lastInitial" required maxLength={1} placeholder="S" />
                </label>
              </>
            )}
            {!setup && (mode === 'email' || mode === 'reset') && (
              <label>
                Work email
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  required
                />
              </label>
            )}
            {(setup || mode === 'email') && (
              <label>
                {setup ? 'New password' : 'Password'}
                <input
                  name="password"
                  type="password"
                  autoComplete={setup ? 'new-password' : 'current-password'}
                  minLength={setup ? 12 : undefined}
                  required
                  placeholder={setup ? 'At least 12 characters' : 'Your password'}
                />
              </label>
            )}
            {!setup && (mode === 'pin' || mode === 'register') && (
              <label>
                Four-digit PIN
                <input
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  minLength={4}
                  maxLength={4}
                  autoComplete="off"
                  required
                  placeholder="••••"
                />
              </label>
            )}
            {!setup && mode === 'register' && (
              <label>
                Confirm PIN
                <input
                  name="confirmPin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  minLength={4}
                  maxLength={4}
                  autoComplete="off"
                  required
                  placeholder="••••"
                />
              </label>
            )}
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            {message && <div className="notice success">{message}</div>}
            <button className="button primary" disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={18} /> : null}
              {busy
                ? 'Please wait…'
                : setup
                  ? 'Save password'
                  : mode === 'reset'
                    ? 'Send reset link'
                    : mode === 'register'
                      ? 'Create account'
                      : 'Sign in'}
            </button>
          </form>
          {!setup && (
            <div className="auth-choices">
              {mode !== 'pin' && (
                <button
                  className="text-button"
                  onClick={() => {
                    setMode('pin');
                    setError('');
                  }}
                >
                  Sign in with PIN
                </button>
              )}
              {mode !== 'register' && (
                <button
                  className="text-button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setMessage('');
                  }}
                >
                  First time here? Create a PIN
                </button>
              )}
              {mode !== 'email' && (
                <button
                  className="text-button"
                  onClick={() => {
                    setMode('email');
                    setError('');
                  }}
                >
                  Use email invitation
                </button>
              )}
              {mode === 'email' && (
                <button className="text-button" onClick={() => setMode('reset')}>
                  Forgot your password?
                </button>
              )}
            </div>
          )}
          <p className="auth-note">
            New accounts need Admin approval before they can access the workspace.
          </p>
        </div>
      </section>
    </main>
  );
}
export function PinSettings({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    ref.current?.showModal();
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/pin', {
        action: 'enroll',
        ...Object.fromEntries(new FormData(event.currentTarget)),
      });
      onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save PIN.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={ref} className="modal" onClose={onClose}>
      <div className="modal-inner">
        <header className="modal-header">
          <div>
            <h2>Set up PIN sign-in</h2>
            <p>Choose how your name appears on the team list.</p>
          </div>
          <button className="text-button" onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </header>
        <form className="stack" onSubmit={submit}>
          <label>
            First name
            <input name="firstName" required maxLength={30} autoComplete="given-name" />
          </label>
          <label>
            Last-name initial
            <input name="lastInitial" required maxLength={1} />
          </label>
          <label>
            Four-digit PIN
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              minLength={4}
              maxLength={4}
              autoComplete="off"
              required
            />
          </label>
          <label>
            Confirm PIN
            <input
              name="confirmPin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              minLength={4}
              maxLength={4}
              autoComplete="off"
              required
            />
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save PIN sign-in'}
          </button>
        </form>
      </div>
    </dialog>
  );
}
export function SetupScreen() {
  return (
    <main className="setup-page">
      <Brand />
      <div className="setup-card">
        <span className="eyebrow">YOUR TEAM WORKSPACE</span>
        <h1>Ready to connect.</h1>
        <p>
          PepUp is built. Connect your Supabase project to bring your team’s products, labeling
          work, and updates together.
        </p>
        <ol>
          <li>Run the database migration in Supabase.</li>
          <li>Add the environment variables in Vercel.</li>
          <li>Create your first admin and invite the team.</li>
        </ol>
        <p className="muted">
          The repository README has the exact setup steps. No business data is stored until you
          connect.
        </p>
        <a className="button primary" href="/?demo=1">
          Preview the interface <ArrowUpRight size={18} />
        </a>
        <a
          className="text-button"
          href="https://github.com/wynetyme/pushPeps#readme"
          target="_blank"
          rel="noreferrer"
        >
          Open setup guide
        </a>
      </div>
    </main>
  );
}

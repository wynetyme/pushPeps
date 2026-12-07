'use client';
import { useState } from 'react';
import { FlaskConical, ShieldCheck, ArrowUpRight, LoaderCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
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
  const [reset, setReset] = useState(false);
  const [message, setMessage] = useState('');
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
      } else if (reset) {
        const { error } = await supabase.auth.resetPasswordForEmail(String(fields.get('email')), {
          redirectTo: `${window.location.origin}/?setup=1`,
        });
        if (error) throw error;
        setMessage('If that account exists, a password reset link is on its way.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: String(fields.get('email')),
          password: String(fields.get('password')),
        });
        if (error) throw error;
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
            {setup ? 'Make yourself at home.' : reset ? 'Reset your password.' : 'Good to see you.'}
          </h1>
          <p className="muted">
            {setup
              ? 'Choose a password for your individual account.'
              : reset
                ? 'We’ll send a link to your work email.'
                : 'Sign in to keep things moving with your team.'}
          </p>
          <form onSubmit={submit} className="stack">
            {!setup && (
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
            {!reset && (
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
                  : reset
                    ? 'Send reset link'
                    : 'Sign in'}
            </button>
          </form>
          {!setup && (
            <button
              className="text-button"
              onClick={() => {
                setReset(!reset);
                setError('');
                setMessage('');
              }}
            >
              {reset ? 'Back to sign in' : 'Forgot your password?'}
            </button>
          )}
          <p className="auth-note">Invite-only access. Need an account? Contact your team admin.</p>
        </div>
      </section>
    </main>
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

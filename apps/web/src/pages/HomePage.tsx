import { FormEvent, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CheckCircle2, Eye, EyeOff, Lock, Mail, Moon, Shield, Sun, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../app/theme';

const FEATURES = [
  ['Manage Leads & Customers', Users],
  ['Track Sales Pipeline', TrendingUp],
  ['Automate Workflows', CheckCircle2],
  ['Gain Business Insights', BarChart3]
] as const;

export function HomePage() {
  const { user, loading, login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="land"><p className="land-status">Checking your session…</p></div>;
  if (user) return <Navigate to="/dashboard" replace />;

  const chooseTheme = (next: 'light' | 'dark') => {
    if (next !== theme) toggleTheme();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login({ email, password });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Check the email and password.');
      setBusy(false);
    }
  };

  return (
    <div className="land">
      <div className="land-card">
        <section className="land-brand" aria-label="Swayam CRM">
          <div className="land-brand__top">
            <img src="/swayam-logo.png" alt="Swayam Solutions" />
            <div>
              <strong>Swayam Solutions</strong>
              <span>CRM Platform</span>
            </div>
          </div>
          <p className="land-badge">Swayam CRM</p>
          <h2 className="land-brand__title">Accelerate Your <span>Customer Growth</span></h2>
          <p className="land-brand__lead">Transform leads into lasting relationships with Swayam Solutions CRM. Built to empower enterprise teams across industries.</p>
          <img className="land-brand__art" src="/login-illustration.png" alt="" />
          <ul className="land-features">
            {FEATURES.map(([label, Icon]) => (
              <li key={label}>
                <span><Icon size={16} aria-hidden="true" /></span>
                {label}
              </li>
            ))}
          </ul>
          <svg className="land-curve" viewBox="0 0 160 800" preserveAspectRatio="none" aria-hidden="true">
            <path fill="currentColor" d="M160 0H92C18 130 8 250 62 400C116 548 12 660 48 800H160Z" />
          </svg>
        </section>

        <section className="land-stage" aria-labelledby="sign-in-title">
          <div className="land-theme" role="group" aria-label="Color theme">
            <button type="button" aria-pressed={theme === 'light'} onClick={() => chooseTheme('light')}>
              <Sun size={15} aria-hidden="true" /> Light
            </button>
            <button type="button" aria-pressed={theme === 'dark'} onClick={() => chooseTheme('dark')}>
              <Moon size={15} aria-hidden="true" /> Dark
            </button>
          </div>
          <div className="land-stage__body">
            <div className="land-panel">
              <span className="land-mark" aria-hidden="true"><Users size={22} /></span>
              <h1 id="sign-in-title">Welcome back!</h1>
              <p className="lead">Sign in to access your Swayam CRM workspace.</p>
              {error ? <div className="land-error" role="alert">{error}</div> : null}
              <form onSubmit={submit}>
                <label className="land-field">Email address
                  <span className="land-input">
                    <Mail size={16} aria-hidden="true" />
                    <input
                      type="email"
                      value={email}
                      placeholder="Enter your email address"
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="username"
                      required
                      aria-invalid={error ? true : undefined}
                    />
                  </span>
                </label>
                <label className="land-field">Password
                  <span className="land-input land-pass">
                    <Lock size={16} aria-hidden="true" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      placeholder="Enter your password"
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                      aria-invalid={error ? true : undefined}
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((current) => !current)}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </span>
                </label>
                <div className="land-links"><Link to="/reset-password">Forgot password?</Link></div>
                <button className="btn btn-primary" type="submit" disabled={busy} aria-busy={busy}>
                  {busy ? 'Signing in…' : <>Sign In <ArrowRight size={18} aria-hidden="true" /></>}
                </button>
              </form>
            </div>
          </div>
          <footer className="land-foot">
            <span className="land-foot__by">
              <img src="/swayam-logo.png" alt="" />
              Developed by <strong>Swayam Solutions</strong>
            </span>
            <span className="land-foot__rule" aria-hidden="true" />
            <Link to="/privacy-policy"><Shield size={14} aria-hidden="true" /> Privacy Policy</Link>
          </footer>
        </section>
      </div>
    </div>
  );
}

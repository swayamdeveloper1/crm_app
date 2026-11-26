import { FormEvent, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import Footer from '../components/common/Footer';

export function HomePage() {
  const { user, loading, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="land"><p className="land-status">Checking your session…</p></div>;
  if (user) return <Navigate to="/dashboard" replace />;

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
      <div className="land-split">
        <section className="land-visual">
          <img src="/login-hero.jpg" alt="Swayam Solutions CRM Platform. Accelerate your customer growth." />
        </section>
        <section className="land-stage" aria-labelledby="sign-in-title">
          <div className="land-stage__bar">
            <ThemeToggle />
          </div>
          <div className="land-stage__body">
            <div className="land-panel">
              <h1 id="sign-in-title">Welcome back</h1>
              <p className="lead">Sign in to access your CRM workspace.</p>
              {error ? <div className="land-error" role="alert">{error}</div> : null}
              <form onSubmit={submit}>
                <label className="land-field">Email address
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
                </label>
                <label className="land-field">Password
                  <span className="land-pass">
                    <input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
                    <button type="button" onClick={() => setShowPassword((current) => !current)}>{showPassword ? 'Hide' : 'Show'}</button>
                  </span>
                </label>
                <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
              </form>
              <div className="land-links"><Link to="/reset-password">Forgot password</Link></div>
            </div>
          </div>
          <Footer />
        </section>
      </div>
    </div>
  );
}

import { FormEvent, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  BarChart3, Building2, ClipboardList, Contact, Eye, FileText, Inbox, LifeBuoy, MapPin, Target
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import Footer from '../components/common/Footer';

const FEATURES = [
  ['Customer and Account Management', Building2],
  ['Contact and Project Management', Contact],
  ['Enquiry and Lead Management', Inbox],
  ['Sales Pipeline and Opportunities', Target],
  ['Visits and Customer Interactions', MapPin],
  ['Product Interest and Competitor Intelligence', Eye],
  ['Quotations and Approvals', FileText],
  ['Tasks and Follow-ups', ClipboardList],
  ['Complaints and Service Management', LifeBuoy],
  ['Reports and Business Insights', BarChart3]
] as const;

export function HomePage() {
  const { user, loading, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="land"><p style={{ padding: 32 }}>Checking your session…</p></div>;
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
      <header className="land-top">
        <span className="land-top-label">SWAYAM CRM</span>
        <ThemeToggle />
      </header>
      <main className="land-main">
      <div className="land-grid">
        <section className="land-intro">
          <div className="land-brand">
            <img src="/swayam-logo.png" alt="Swayam Solutions" />
            <div><strong>SWAYAM CRM</strong><span>Swayam Solutions</span></div>
          </div>
          <div className="land-hero">
            <h1>Manage Customers.<br />Grow Opportunities.<br />Build Stronger<br />Business Relationships.</h1>
            <svg className="land-art" viewBox="0 0 220 132" aria-hidden="true">
              <rect x="6" y="14" width="208" height="106" rx="16" />
              <path className="land-art__link" d="M56 66H80M112 66H136" />
              <circle className="land-art__node" cx="40" cy="66" r="16" />
              <circle className="land-art__node" cx="96" cy="66" r="16" />
              <circle className="land-art__node" cx="152" cy="66" r="16" />
              <circle cx="40" cy="61" r="3.5" />
              <path d="M31 75c1.6-5 4.2-7 9-7s7.4 2 9 7" />
              <circle cx="152" cy="61" r="3.5" />
              <path d="M143 75c1.6-5 4.2-7 9-7s7.4 2 9 7" />
              <path className="land-art__link" d="M96 57v18M87 66h18" />
              <path className="land-art__link" d="M176 94V62M190 94V48M204 94V72" />
            </svg>
          </div>
          <ol className="land-flow" aria-label="Work moves through these stages">
            {FEATURES.map(([label, Icon], index) => (
              <li key={label}>
                <span className="land-flow__step">{index + 1}</span>
                <span className="land-flow__icon"><Icon size={15} aria-hidden="true" /></span>
                <span>{label}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="land-panel" aria-labelledby="sign-in-title">
          <h2 id="sign-in-title">Welcome Back</h2>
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
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'}</button>
          </form>
          <div className="land-links"><Link to="/reset-password">Forgot password</Link></div>
        </section>
      </div>
      </main>
      <Footer />
    </div>
  );
}

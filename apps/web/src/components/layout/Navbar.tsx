import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../ui/Button';
import { ThemeToggle } from '../theme/ThemeToggle';
import { APP_NAME } from '../../constants';

export function Navbar() {
  const { user, logout } = useAuth();

  return (
    <nav className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 text-white" style={{ background: 'var(--gradient-hero)' }}>
      <div className="flex items-center gap-4 min-w-0">
        <Link to="/" className="logo text-white">
          <span className="px-2 py-0.5 rounded text-sm font-black" style={{ background: 'var(--accent)', color: '#1a2a5e' }}>CRM</span>
          <span className="truncate">{APP_NAME}</span>
        </Link>
        <div className="hidden md:flex space-x-4 text-sm font-semibold">
          <Link to="/" className="hover:text-accent">Home</Link>
          <Link to="/dashboard" className="hover:text-accent">Dashboard</Link>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        {user ? (
          <Button variant="secondary" onClick={logout} className="text-xs">Logout</Button>
        ) : (
          <Link to="/login">
            <Button variant="primary" className="text-xs">Sign In</Button>
          </Link>
        )}
      </div>
    </nav>
  );
}

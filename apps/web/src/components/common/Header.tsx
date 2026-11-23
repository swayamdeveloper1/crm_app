import { useAuth } from '../../hooks/useAuth';
import { ThemeToggle } from '../theme/ThemeToggle';
import { APP_NAME } from '../../constants';

type HeaderProps = {
  onMenu: () => void;
};

export function Header({ onMenu }: HeaderProps) {
  const { user } = useAuth();
  return (
    <header className="app-header sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button type="button" className="btn-line md:hidden min-h-11 min-w-11 rounded-lg px-3 text-sm" onClick={onMenu}>
          Menu
        </button>
        <h2 className="text-base sm:text-lg font-semibold text-brand truncate">{APP_NAME}</h2>
      </div>
      <div className="flex items-center gap-3">
        <ThemeToggle />
        <span className="hidden sm:inline text-sm text-muted">{user?.name || 'Guest User'}</span>
        <div className="w-8 h-8 rounded-full text-white flex items-center justify-center font-bold text-xs uppercase" style={{ background: 'var(--gradient-primary)' }}>
          {user?.name ? user.name[0] : 'U'}
        </div>
      </div>
    </header>
  );
}

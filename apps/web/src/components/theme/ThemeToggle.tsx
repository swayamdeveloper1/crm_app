import { useTheme } from '../../app/theme';
import './ThemeToggle.css';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const nextLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <button type="button" className="theme-toggle btn-line rounded-lg px-3 text-sm font-semibold" onClick={toggleTheme} aria-label={nextLabel}>
      {theme === 'dark' ? 'Light' : 'Dark'}
    </button>
  );
}

import { ReactNode } from 'react';
import { ThemeToggle } from '../components/theme/ThemeToggle';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'var(--gradient-hero)' }}>
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="w-full max-w-md">
        {children}
      </div>
    </div>
  );
}

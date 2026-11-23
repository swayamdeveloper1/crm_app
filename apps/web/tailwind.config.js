/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: 'var(--primary)',
        'brand-dark': 'var(--primary-dark)',
        'brand-light': 'var(--primary-light)',
        accent: 'var(--accent)',
        canvas: 'var(--bg)',
        alt: 'var(--bg-alt)',
        ink: 'var(--text)',
        muted: 'var(--text-muted)',
        line: 'var(--border)',
        soft: 'var(--gray-light)',
        sidebar: 'var(--sidebar)',
        danger: 'var(--danger)',
        ok: 'var(--ok)'
      }
    }
  },
  plugins: []
};

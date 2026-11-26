import { FormEvent, ReactNode } from 'react';

export function FilterPanel({ children, onSubmit }: { children: ReactNode; onSubmit?: (event: FormEvent<HTMLFormElement>) => void }) {
  if (!onSubmit) return <div className="crm-filters">{children}</div>;
  return <form className="crm-filters" onSubmit={onSubmit}>{children}</form>;
}

export function SearchBar({
  label,
  value,
  placeholder,
  onChange,
  onSubmit
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <FilterPanel onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <label className="crm-search" style={{ maxWidth: 'none' }}>
        <input aria-label={label} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      </label>
      <button className="btn btn-outline" type="submit">Search</button>
    </FilterPanel>
  );
}

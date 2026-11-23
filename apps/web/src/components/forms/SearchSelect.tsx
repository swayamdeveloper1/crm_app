import { useEffect, useId, useRef, useState } from 'react';

export type SearchOption = { id: string; label: string; hint?: string };

type Props = {
  label: string;
  placeholder: string;
  value: string;
  selectedLabel: string;
  options: SearchOption[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  disabled?: boolean;
  error?: string;
  idleText?: string;
  note?: string;
  emptyText: string;
  errorText: string;
  disabledText?: string;
  onQuery: (query: string) => void;
  onSelect: (id: string) => void;
  onClear?: () => void;
};

export function SearchSelect({
  label, placeholder, value, selectedLabel, options, status, disabled, error,
  idleText, note, emptyText, errorText, disabledText, onQuery, onSelect, onClear
}: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const shown = query.trim()
    ? options.filter((option) => `${option.label} ${option.hint ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    : options;

  const openList = () => {
    if (disabled) return;
    setOpen(true);
    setActive(0);
    onQuery(query);
  };

  return (
    <div className={`combo ${disabled ? 'is-disabled' : ''}`} ref={box} onMouseDown={(event) => event.stopPropagation()}>
      <label className="crm-field">{label}
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          disabled={disabled}
          placeholder={disabled ? disabledText || placeholder : placeholder}
          value={open ? query : selectedLabel}
          onFocus={openList}
          onClick={openList}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            onQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((index) => Math.min(index + 1, Math.max(shown.length - 1, 0))); }
            if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
            if (event.key === 'Enter' && open && shown[active]) { event.preventDefault(); onSelect(shown[active].id); setQuery(''); setOpen(false); }
            if (event.key === 'Escape') setOpen(false);
          }}
        />
      </label>
      <div className="combo-meta">
        {status === 'loading' ? <span className="small muted">Loading…</span> : null}
        {status === 'error' ? <span className="small text-danger">{errorText}</span> : null}
        {status === 'ready' && open && shown.length === 0 ? <span className="small muted">{emptyText}</span> : null}
        {status === 'ready' && note ? <span className="small muted">{note}</span> : null}
        {status === 'idle' && idleText && !value ? <span className="small muted">{idleText}</span> : null}
        {error ? <span className="small text-danger">{error}</span> : null}
        {value && onClear ? <button className="btn btn-outline btn-sm" type="button" onClick={() => { onClear(); setQuery(''); }}>Clear</button> : null}
      </div>
      {open && !disabled && shown.length > 0 ? (
        <ul className="combo-list" id={listId} role="listbox">
          {shown.map((option, index) => (
            <li key={option.id}>
              <button
                type="button"
                role="option"
                aria-selected={option.id === value}
                className={index === active ? 'is-active' : ''}
                onMouseEnter={() => setActive(index)}
                onClick={() => { onSelect(option.id); setQuery(''); setOpen(false); }}
              >
                <strong>{option.label}</strong>
                {option.hint ? <span>{option.hint}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { matchesSearchOption } from './searchSelectMatch';

export type SearchOption = {
  id: string;
  label: string;
  /** Unique code / ID shown on the right (e.g. ACC-000039). */
  hint?: string;
  /** Secondary line (e.g. associated account name). */
  meta?: string;
};

type Status = 'idle' | 'loading' | 'ready' | 'error';

export type SearchableSelectProps = {
  label: string;
  placeholder: string;
  value: string;
  selectedLabel: string;
  options: SearchOption[];
  status: Status;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  error?: string;
  idleText?: string;
  note?: string;
  emptyText: string;
  errorText: string;
  disabledText?: string;
  clearable?: boolean;
  compact?: boolean;
  onQuery: (query: string) => void;
  onSelect: (id: string) => void;
  onClear?: () => void;
};

function formatSelected(label: string, hint?: string) {
  if (!label) return '';
  return hint && !label.includes(hint) ? `${hint} · ${label}` : label;
}

export function SearchableSelect({
  label,
  placeholder,
  value,
  selectedLabel,
  options,
  status,
  disabled,
  readOnly,
  required,
  error,
  idleText,
  note,
  emptyText,
  errorText,
  disabledText,
  clearable = true,
  compact,
  onQuery,
  onSelect,
  onClear
}: SearchableSelectProps) {
  const listId = useId();
  const activeId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});

  const locked = Boolean(disabled || readOnly);
  const shown = options.filter((option) => matchesSearchOption(option, query));

  useEffect(() => {
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const place = () => {
      const rect = box.current?.getBoundingClientRect();
      if (!rect) return;
      const maxHeight = 240;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const openUp = spaceBelow < Math.min(maxHeight, 160) && spaceAbove > spaceBelow;
      const height = Math.min(maxHeight, openUp ? spaceAbove - gap : spaceBelow - gap);
      setMenuStyle({
        position: 'fixed',
        left: rect.left,
        width: Math.max(rect.width, 220),
        top: openUp ? undefined : rect.bottom + gap,
        bottom: openUp ? window.innerHeight - rect.top + gap : undefined,
        maxHeight: Math.max(height, 120),
        zIndex: 80
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, shown.length, status]);

  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    node?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const openList = () => {
    if (locked) return;
    setOpen(true);
    setActive(0);
    onQuery(query);
  };

  const pick = (id: string) => {
    onSelect(id);
    setQuery('');
    setOpen(false);
  };

  const clear = () => {
    onClear?.();
    setQuery('');
    setOpen(false);
    inputRef.current?.focus();
  };

  const selectedOption = options.find((option) => option.id === value);
  const closedLabel = selectedLabel || formatSelected(selectedOption?.label ?? '', selectedOption?.hint);

  const list = open && !locked ? (
    <ul className="combo-list combo-list-portal" id={listId} role="listbox" ref={listRef} style={menuStyle}>
      {status === 'loading' ? <li className="combo-empty">Loading…</li> : null}
      {status === 'error' ? <li className="combo-empty text-danger">{errorText}</li> : null}
      {status === 'ready' && shown.length === 0 ? <li className="combo-empty">{emptyText}</li> : null}
      {status !== 'error' && shown.map((option, index) => (
        <li key={option.id}>
          <button
            type="button"
            id={index === active ? activeId : undefined}
            role="option"
            aria-selected={option.id === value}
            data-active={index === active ? 'true' : undefined}
            className={`${index === active ? 'is-active' : ''} ${option.id === value ? 'is-selected' : ''}`}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick(option.id)}
          >
            <span className="combo-option-main">
              <strong>{option.label}</strong>
              {option.meta ? <em>{option.meta}</em> : null}
            </span>
            {option.hint ? <span className="combo-option-hint">{option.hint}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  ) : null;

  return (
    <div className={`combo ${locked ? 'is-disabled' : ''} ${compact ? 'is-compact' : ''} ${error ? 'has-error' : ''}`} ref={box}>
      <label className="crm-field">
        <span>{label}{required ? <abbr className="req" title="Required">*</abbr> : null}</span>
        <div className="combo-control">
          <Search className="combo-search-icon" size={16} aria-hidden />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && shown[active] ? activeId : undefined}
            aria-invalid={Boolean(error)}
            aria-required={required || undefined}
            disabled={disabled}
            readOnly={readOnly}
            required={required && !value}
            placeholder={locked && disabledText ? disabledText : placeholder}
            value={open ? query : closedLabel}
            onFocus={openList}
            onClick={openList}
            onChange={(event) => {
              if (locked) return;
              setQuery(event.target.value);
              setOpen(true);
              setActive(0);
              onQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (locked) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setOpen(true);
                setActive((index) => Math.min(index + 1, Math.max(shown.length - 1, 0)));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(index - 1, 0));
              }
              if (event.key === 'Home') {
                event.preventDefault();
                setActive(0);
              }
              if (event.key === 'End') {
                event.preventDefault();
                setActive(Math.max(shown.length - 1, 0));
              }
              if (event.key === 'Enter' && open && shown[active]) {
                event.preventDefault();
                pick(shown[active].id);
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                setQuery('');
              }
            }}
          />
          {value && clearable && onClear && !locked ? (
            <button className="combo-clear" type="button" aria-label="Clear selection" onClick={clear}>
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </div>
      </label>
      {!compact ? (
        <div className="combo-meta">
          {status === 'loading' && !open ? <span className="small muted">Loading…</span> : null}
          {status === 'error' && !open ? <span className="small text-danger">{errorText}</span> : null}
          {status === 'ready' && note ? <span className="small muted">{note}</span> : null}
          {status === 'idle' && idleText && !value ? <span className="small muted">{idleText}</span> : null}
          {error ? <span className="small text-danger">{error}</span> : null}
        </div>
      ) : error ? <span className="small text-danger">{error}</span> : null}
      {list ? createPortal(list, document.body) : null}
    </div>
  );
}

/** @deprecated Prefer SearchableSelect — kept for existing imports. */
export const SearchSelect = SearchableSelect;

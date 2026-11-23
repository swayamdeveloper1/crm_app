import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../services/api';
import { SearchOption, SearchSelect } from './SearchSelect';

type Status = 'idle' | 'loading' | 'ready' | 'error';

type AccountRow = { id: string; accountCode?: string; displayName: string };

export function AccountSelect({
  value, onChange, source = 'accounts', label = 'Account'
}: {
  value: string;
  onChange: (id: string) => void;
  source?: 'accounts' | 'complaints';
  label?: string;
}) {
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [selectedLabel, setSelectedLabel] = useState('');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => { if (!value) setSelectedLabel(''); }, [value]);

  const search = (term: string) => {
    window.clearTimeout(timer.current);
    if (source === 'complaints' && term.trim().length < 2) {
      setOptions([]);
      setStatus('idle');
      return;
    }
    setStatus('loading');
    timer.current = window.setTimeout(() => {
      const params = new URLSearchParams();
      const query = term.trim();
      const path = source === 'complaints'
        ? `/complaints/lookups/accounts?q=${encodeURIComponent(query)}`
        : (() => {
          params.set('page', '1');
          params.set('pageSize', '20');
          params.set('isActive', 'true');
          params.set('sort', 'displayName');
          params.set('direction', 'asc');
          if (query) params.set('q', query);
          return `/accounts?${params.toString()}`;
        })();
      apiRequest(path)
        .then((res) => {
          const rows = (res.data as AccountRow[]) || [];
          setOptions(rows.map((row) => ({ id: row.id, label: row.displayName, hint: row.accountCode })));
          const total = res.pagination?.total ?? rows.length;
          setNote(source === 'accounts' && total > rows.length ? 'Showing the first 20 matches. Type more of the name to narrow this list.' : '');
          setStatus('ready');
        })
        .catch(() => { setOptions([]); setNote(''); setStatus('error'); });
    }, 250);
  };

  return (
    <SearchSelect
      label={label}
      placeholder="Search and select an account"
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      idleText={source === 'complaints' ? 'Type at least two characters to search accounts.' : undefined}
      emptyText="No accounts found"
      note={note}
      errorText="Accounts could not be loaded."
      onQuery={search}
      onSelect={(id) => {
        const option = options.find((row) => row.id === id);
        setSelectedLabel(option ? `${option.hint ? `${option.hint} · ` : ''}${option.label}` : '');
        onChange(id);
      }}
      onClear={() => { setSelectedLabel(''); onChange(''); }}
    />
  );
}

export function OptionSelect({
  label, placeholder, value, selectedLabel, options, status = 'ready', disabled, disabledText, emptyText, errorText, error, onSelect, onClear
}: {
  label: string;
  placeholder: string;
  value: string;
  selectedLabel: string;
  options: SearchOption[];
  status?: Status;
  disabled?: boolean;
  disabledText?: string;
  emptyText: string;
  errorText: string;
  error?: string;
  onSelect: (id: string) => void;
  onClear?: () => void;
}) {
  return (
    <SearchSelect
      label={label}
      placeholder={placeholder}
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={disabled ? 'idle' : status}
      disabled={disabled}
      disabledText={disabledText}
      emptyText={emptyText}
      errorText={errorText}
      error={error}
      onQuery={() => undefined}
      onSelect={onSelect}
      onClear={onClear}
    />
  );
}

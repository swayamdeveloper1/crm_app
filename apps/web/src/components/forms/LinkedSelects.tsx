import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../services/api';
import { SearchOption, SearchableSelect } from './SearchSelect';

type Status = 'idle' | 'loading' | 'ready' | 'error';

type AccountRow = { id: string; accountCode?: string; displayName: string };
type NamedUser = { id: string; name: string; email?: string; teamName?: string | null };
type OpportunityRow = { id: string; title: string; opportunityNo: string; accountId: string; accountName?: string };
type ProductRow = { id: string; name: string; code?: string; defaultPrice?: string };

function useDebouncedSearch(delay = 250) {
  const timer = useRef<number | undefined>(undefined);
  const requestId = useRef(0);
  const clear = () => window.clearTimeout(timer.current);
  const schedule = (run: (seq: number) => void) => {
    clear();
    const seq = ++requestId.current;
    timer.current = window.setTimeout(() => run(seq), delay);
    return seq;
  };
  const isCurrent = (seq: number) => seq === requestId.current;
  useEffect(() => () => clear(), []);
  return { schedule, isCurrent, clear, bump: () => ++requestId.current };
}

export function AccountSelect({
  value,
  onChange,
  source = 'accounts',
  label = 'Account',
  initialLabel,
  error,
  required,
  compact,
  clearable = true
}: {
  value: string;
  onChange: (id: string) => void;
  source?: 'accounts' | 'complaints';
  label?: string;
  initialLabel?: string;
  error?: string;
  required?: boolean;
  compact?: boolean;
  clearable?: boolean;
}) {
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [selectedLabel, setSelectedLabel] = useState(initialLabel ?? '');
  const hydrated = useRef('');
  const search = useDebouncedSearch();

  useEffect(() => {
    if (!value) {
      setSelectedLabel('');
      hydrated.current = '';
      return;
    }
    if (hydrated.current === value) return;
    if (initialLabel) {
      setSelectedLabel(initialLabel);
      hydrated.current = value;
      return;
    }
    const known = options.find((row) => row.id === value);
    if (known) {
      setSelectedLabel(known.hint ? `${known.hint} · ${known.label}` : known.label);
      hydrated.current = value;
      return;
    }
    if (source !== 'accounts') return;
    let cancelled = false;
    apiRequest(`/accounts/${value}`)
      .then((res) => {
        if (cancelled || hydrated.current === value) return;
        const row = res.data as AccountRow;
        setSelectedLabel(row.accountCode ? `${row.accountCode} · ${row.displayName}` : row.displayName);
        hydrated.current = value;
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [value, initialLabel, options, source]);

  const runSearch = (term: string) => {
    if (source === 'complaints' && term.trim().length < 2) {
      setOptions([]);
      setStatus('idle');
      return;
    }
    setStatus('loading');
    search.schedule((seq) => {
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
          if (!search.isCurrent(seq)) return;
          const rows = (res.data as AccountRow[]) || [];
          setOptions(rows.map((row) => ({ id: row.id, label: row.displayName, hint: row.accountCode })));
          const total = res.pagination?.total ?? rows.length;
          setNote(source === 'accounts' && total > rows.length ? 'Showing the first 20 matches. Type more of the name to narrow this list.' : '');
          setStatus('ready');
        })
        .catch(() => {
          if (!search.isCurrent(seq)) return;
          setOptions([]);
          setNote('');
          setStatus('error');
        });
    });
  };

  return (
    <SearchableSelect
      label={label}
      placeholder="Search by name or account ID"
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      required={required}
      error={error}
      compact={compact}
      clearable={clearable}
      idleText={source === 'complaints' ? 'Type at least two characters to search accounts.' : undefined}
      emptyText="No accounts found"
      note={note}
      errorText="Accounts could not be loaded."
      onQuery={runSearch}
      onSelect={(id) => {
        const option = options.find((row) => row.id === id);
        const nextLabel = option ? (option.hint ? `${option.hint} · ${option.label}` : option.label) : '';
        setSelectedLabel(nextLabel);
        hydrated.current = id;
        onChange(id);
      }}
      onClear={clearable ? () => { setSelectedLabel(''); hydrated.current = ''; onChange(''); } : undefined}
    />
  );
}

export function OptionSelect({
  label, placeholder, value, selectedLabel, options, status = 'ready', disabled, readOnly, required, disabledText, emptyText, errorText, error, clearable = true, compact, onSelect, onClear
}: {
  label: string;
  placeholder: string;
  value: string;
  selectedLabel: string;
  options: SearchOption[];
  status?: Status;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  disabledText?: string;
  emptyText: string;
  errorText: string;
  error?: string;
  clearable?: boolean;
  compact?: boolean;
  onSelect: (id: string) => void;
  onClear?: () => void;
}) {
  return (
    <SearchableSelect
      label={label}
      placeholder={placeholder}
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={disabled ? 'idle' : status}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      disabledText={disabledText}
      emptyText={emptyText}
      errorText={errorText}
      error={error}
      clearable={clearable}
      compact={compact}
      onQuery={() => undefined}
      onSelect={onSelect}
      onClear={onClear}
    />
  );
}

/** Searchable owner / assignee picker over a preloaded scoped list. */
export function OwnerSelect({
  label = 'Owner',
  value,
  onChange,
  owners,
  placeholder = 'Search and select an owner',
  emptyOptionLabel,
  error,
  required,
  compact
}: {
  label?: string;
  value: string;
  onChange: (id: string) => void;
  owners: Array<{ id: string; name: string; teamName?: string | null; email?: string }>;
  placeholder?: string;
  emptyOptionLabel?: string;
  error?: string;
  required?: boolean;
  compact?: boolean;
}) {
  const selected = owners.find((owner) => owner.id === value);
  const options: SearchOption[] = owners.map((owner) => ({
    id: owner.id,
    label: owner.name,
    hint: owner.email,
    meta: owner.teamName || undefined
  }));
  const selectedLabel = selected
    ? selected.name
    : value && emptyOptionLabel
      ? emptyOptionLabel
      : '';

  return (
    <OptionSelect
      label={label}
      placeholder={placeholder}
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      required={required}
      error={error}
      compact={compact}
      emptyText="No matching people found"
      errorText="People could not be loaded."
      onSelect={onChange}
      onClear={() => onChange('')}
    />
  );
}

/** Server-backed user search (managers, directory picks). */
export function UserSelect({
  label = 'User',
  value,
  onChange,
  initialLabel,
  excludeId,
  placeholder = 'Search by name or email',
  error,
  required,
  compact
}: {
  label?: string;
  value: string;
  onChange: (id: string) => void;
  initialLabel?: string;
  excludeId?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
  compact?: boolean;
}) {
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [selectedLabel, setSelectedLabel] = useState(initialLabel ?? '');
  const hydrated = useRef('');
  const search = useDebouncedSearch();

  useEffect(() => {
    if (!value) {
      setSelectedLabel('');
      hydrated.current = '';
      return;
    }
    if (hydrated.current === value) return;
    if (initialLabel) {
      setSelectedLabel(initialLabel);
      hydrated.current = value;
      return;
    }
    const known = options.find((row) => row.id === value);
    if (known) {
      setSelectedLabel(known.label);
      hydrated.current = value;
      return;
    }
    let cancelled = false;
    apiRequest(`/users/${value}`)
      .then((res) => {
        if (cancelled || hydrated.current === value) return;
        const row = res.data as NamedUser;
        setSelectedLabel(row.name);
        hydrated.current = value;
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [value, initialLabel, options]);

  const runSearch = (term: string) => {
    setStatus('loading');
    search.schedule((seq) => {
      const params = new URLSearchParams({ page: '1', pageSize: '20' });
      if (term.trim()) params.set('q', term.trim());
      apiRequest(`/users?${params.toString()}`)
        .then((res) => {
          if (!search.isCurrent(seq)) return;
          const rows = ((res.data as NamedUser[]) || []).filter((row) => row.id !== excludeId);
          setOptions(rows.map((row) => ({ id: row.id, label: row.name, hint: row.email, meta: row.teamName || undefined })));
          setStatus('ready');
        })
        .catch(() => {
          if (!search.isCurrent(seq)) return;
          setOptions([]);
          setStatus('error');
        });
    });
  };

  return (
    <SearchableSelect
      label={label}
      placeholder={placeholder}
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      required={required}
      error={error}
      compact={compact}
      emptyText="No users found"
      errorText="Users could not be loaded."
      onQuery={runSearch}
      onSelect={(id) => {
        const option = options.find((row) => row.id === id);
        setSelectedLabel(option?.label ?? '');
        hydrated.current = id;
        onChange(id);
      }}
      onClear={() => { setSelectedLabel(''); hydrated.current = ''; onChange(''); }}
    />
  );
}

export function OpportunitySelect({
  label = 'Opportunity',
  value,
  onChange,
  onPicked,
  initialLabel,
  statusFilter = 'OPEN',
  error,
  required
}: {
  label?: string;
  value: string;
  onChange: (id: string) => void;
  onPicked?: (row: OpportunityRow | null) => void;
  initialLabel?: string;
  statusFilter?: string;
  error?: string;
  required?: boolean;
}) {
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [rows, setRows] = useState<OpportunityRow[]>([]);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [selectedLabel, setSelectedLabel] = useState(initialLabel ?? '');
  const hydrated = useRef('');
  const search = useDebouncedSearch();

  useEffect(() => {
    if (!value) {
      setSelectedLabel('');
      hydrated.current = '';
      return;
    }
    if (hydrated.current === value) return;
    if (initialLabel) {
      setSelectedLabel(initialLabel);
      hydrated.current = value;
      return;
    }
    const known = rows.find((row) => row.id === value);
    if (known) {
      setSelectedLabel(`${known.opportunityNo} · ${known.title}`);
      hydrated.current = value;
      return;
    }
    let cancelled = false;
    apiRequest(`/opportunities/${value}`)
      .then((res) => {
        if (cancelled || hydrated.current === value) return;
        const row = res.data as OpportunityRow;
        setSelectedLabel(`${row.opportunityNo} · ${row.title}`);
        hydrated.current = value;
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [value, initialLabel, rows]);

  const runSearch = (term: string) => {
    setStatus('loading');
    search.schedule((seq) => {
      const params = new URLSearchParams({ page: '1', pageSize: '20' });
      if (statusFilter) params.set('status', statusFilter);
      if (term.trim()) params.set('q', term.trim());
      apiRequest(`/opportunities?${params.toString()}`)
        .then((res) => {
          if (!search.isCurrent(seq)) return;
          const next = (res.data as OpportunityRow[]) || [];
          setRows(next);
          setOptions(next.map((row) => ({
            id: row.id,
            label: row.title,
            hint: row.opportunityNo,
            meta: row.accountName
          })));
          const total = res.pagination?.total ?? next.length;
          setNote(total > next.length ? 'Showing the first 20 matches. Type more to narrow this list.' : '');
          setStatus('ready');
        })
        .catch(() => {
          if (!search.isCurrent(seq)) return;
          setRows([]);
          setOptions([]);
          setNote('');
          setStatus('error');
        });
    });
  };

  return (
    <SearchableSelect
      label={label}
      placeholder="Search by title or opportunity ID"
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      required={required}
      error={error}
      note={note}
      emptyText="No open opportunities found"
      errorText="Opportunities could not be loaded."
      onQuery={runSearch}
      onSelect={(id) => {
        const row = rows.find((item) => item.id === id) ?? null;
        setSelectedLabel(row ? `${row.opportunityNo} · ${row.title}` : '');
        hydrated.current = id;
        onChange(id);
        onPicked?.(row);
      }}
      onClear={() => { setSelectedLabel(''); hydrated.current = ''; onChange(''); onPicked?.(null); }}
    />
  );
}

export function ProductSelect({
  label = 'Product',
  value,
  onChange,
  onPicked,
  initialLabel,
  error,
  required
}: {
  label?: string;
  value: string;
  onChange: (id: string) => void;
  onPicked?: (row: ProductRow | null) => void;
  initialLabel?: string;
  error?: string;
  required?: boolean;
}) {
  const [options, setOptions] = useState<SearchOption[]>([]);
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [selectedLabel, setSelectedLabel] = useState(initialLabel ?? '');
  const hydrated = useRef('');
  const search = useDebouncedSearch();

  useEffect(() => {
    if (!value) {
      setSelectedLabel('');
      hydrated.current = '';
      return;
    }
    if (hydrated.current === value) return;
    if (initialLabel) {
      setSelectedLabel(initialLabel);
      hydrated.current = value;
      return;
    }
    const known = rows.find((row) => row.id === value);
    if (known) {
      setSelectedLabel(known.code ? `${known.code} · ${known.name}` : known.name);
      hydrated.current = value;
    }
  }, [value, initialLabel, rows]);

  const runSearch = (term: string) => {
    setStatus('loading');
    search.schedule((seq) => {
      const params = new URLSearchParams({ page: '1', pageSize: '20', active: 'true' });
      if (term.trim()) params.set('q', term.trim());
      apiRequest(`/products?${params.toString()}`)
        .then((res) => {
          if (!search.isCurrent(seq)) return;
          const next = (res.data as ProductRow[]) || [];
          setRows(next);
          setOptions(next.map((row) => ({ id: row.id, label: row.name, hint: row.code })));
          const total = res.pagination?.total ?? next.length;
          setNote(total > next.length ? 'Showing the first 20 matches. Type more to narrow this list.' : '');
          setStatus('ready');
        })
        .catch(() => {
          if (!search.isCurrent(seq)) return;
          setRows([]);
          setOptions([]);
          setNote('');
          setStatus('error');
        });
    });
  };

  return (
    <SearchableSelect
      label={label}
      placeholder="Search by product name or code"
      value={value}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      required={required}
      error={error}
      note={note}
      emptyText="No active products found"
      errorText="Products could not be loaded."
      onQuery={runSearch}
      onSelect={(id) => {
        const row = rows.find((item) => item.id === id) ?? null;
        setSelectedLabel(row ? (row.code ? `${row.code} · ${row.name}` : row.name) : '');
        hydrated.current = id;
        onChange(id);
        onPicked?.(row);
      }}
      onClear={() => { setSelectedLabel(''); hydrated.current = ''; onChange(''); onPicked?.(null); }}
    />
  );
}

export { SearchableSelect, SearchSelect } from './SearchSelect';

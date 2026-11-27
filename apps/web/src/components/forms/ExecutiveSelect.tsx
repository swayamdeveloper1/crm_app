import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../services/api';
import { SearchableSelect, type SearchOption } from './SearchSelect';

export type ExecutiveOption = {
  id: string;
  name: string;
  email: string;
  teamId: string | null;
  teamName: string | null;
  roleIds: string[];
  roleCodes: string[];
  roleNames: string[];
};

export type ExecutiveDirectoryData = {
  canFilterSales: boolean;
  canFilterService: boolean;
  salesScope: string | null;
  serviceScope: string | null;
  salesExecutives: ExecutiveOption[];
  serviceExecutives: ExecutiveOption[];
};

const EMPTY_DIR: ExecutiveDirectoryData = {
  canFilterSales: false,
  canFilterService: false,
  salesScope: null,
  serviceScope: null,
  salesExecutives: [],
  serviceExecutives: []
};

export function useExecutiveOptions(teamId?: string) {
  const [directory, setDirectory] = useState<ExecutiveDirectoryData>(EMPTY_DIR);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const seqRef = useRef(0);

  const load = useCallback(() => {
    const seq = ++seqRef.current;
    setStatus('loading');
    const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
    apiRequest(`/dashboard/executives${query}`)
      .then((res) => {
        if (seq !== seqRef.current) return;
        setDirectory((res.data as ExecutiveDirectoryData) ?? EMPTY_DIR);
        setStatus('ready');
      })
      .catch(() => {
        if (seq !== seqRef.current) return;
        setDirectory(EMPTY_DIR);
        setStatus('error');
      });
  }, [teamId]);

  useEffect(() => {
    load();
  }, [load]);

  return { directory, status, reload: load };
}

export function ExecutiveSelect({
  kind,
  label,
  value,
  executives,
  status = 'ready',
  canFilter = true,
  compact = true,
  onChange
}: {
  kind: 'sales' | 'service';
  label?: string;
  value: string;
  executives: ExecutiveOption[];
  status?: 'idle' | 'loading' | 'ready' | 'error';
  canFilter?: boolean;
  compact?: boolean;
  onChange: (id: string) => void;
}) {
  const defaultLabel = kind === 'sales' ? 'Sales Executive' : 'Service Executive';
  const allLabel = kind === 'sales' ? 'All Sales Executives' : 'All Service Executives';
  const selected = executives.find((item) => item.id === value);

  const options: SearchOption[] = [
    { id: '', label: allLabel },
    ...executives.map((exec) => ({
      id: exec.id,
      label: exec.name,
      meta: exec.roleNames.length > 0 ? exec.roleNames.join(', ') : undefined,
      hint: exec.teamName || undefined
    }))
  ];

  const locked = !canFilter;
  const ownOnly = locked && executives.length === 1 ? executives[0] : null;
  const displayValue = locked && ownOnly ? ownOnly.id : value;
  const selectedLabel = locked
    ? (ownOnly ? ownOnly.name : allLabel)
    : (selected ? selected.name : '');

  return (
    <SearchableSelect
      label={label ?? defaultLabel}
      placeholder={allLabel}
      value={displayValue}
      selectedLabel={selectedLabel}
      options={options}
      status={status}
      disabled={locked}
      disabledText={ownOnly ? ownOnly.name : 'Scoped to your records'}
      compact={compact}
      clearable={!locked && Boolean(value)}
      emptyText={`No matching ${kind === 'sales' ? 'sales' : 'service'} executives found`}
      errorText="Executives could not be loaded."
      onQuery={() => undefined}
      onSelect={(id) => onChange(id)}
      onClear={() => onChange('')}
    />
  );
}

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Columns3, Download, FileSpreadsheet, RefreshCw, RotateCcw, Save, Settings2, Trash2 } from 'lucide-react';
import { API_BASE_URL } from '../../constants';
import { apiRequest } from '../../services/api';
import { formatMoney } from '../../lib/money';
import { ExecutiveSelect, useExecutiveOptions } from '../../components/forms/ExecutiveSelect';
import { AccountSelect, OwnerSelect } from '../../components/forms/LinkedSelects';
import { ErrorState, LoadingState } from '../../components/crm/ListingState';

type Field = { id: string; label: string; type: string; aggregations?: string[] };
type FilterDef = { id: string; label: string; type: string; options?: Array<{ value: string; label: string }> };
type Template = {
  id: string;
  category: string;
  name: string;
  description: string;
  fields: Field[];
  defaultColumns: string[];
  filters: FilterDef[];
  groupBy: Array<{ id: string; label: string }>;
  defaultSort: { field: string; direction: 'asc' | 'desc' };
};

type Catalog = { categories: string[]; templates: Template[] };
type RunResult = {
  template: { id: string; name: string; category: string };
  currencyCode: string | null;
  columns: Array<{ id: string; label: string; type: string }>;
  filters: Record<string, string | null>;
  groupBy: string | null;
  rows: Array<Record<string, unknown>>;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  summary: { recordCount: number; totals: Record<string, string>; currencyCode: string | null };
};

type Saved = { id: string; name: string; templateId: string; config: Record<string, unknown> };

type Filters = {
  from: string;
  to: string;
  status: string;
  accountId: string;
  ownerId: string;
  salesExecutiveId: string;
  serviceExecutiveId: string;
  text: string;
};

const EMPTY_FILTERS: Filters = {
  from: '',
  to: '',
  status: '',
  accountId: '',
  ownerId: '',
  salesExecutiveId: '',
  serviceExecutiveId: '',
  text: ''
};

function cellValue(column: { id: string; type: string }, row: Record<string, unknown>, currency: string | null) {
  const value = row[column.id];
  if (value == null || value === '') return '—';
  if (column.type === 'money') return formatMoney(currency, String(value));
  if (column.type === 'percent') return `${value}%`;
  if (column.type === 'datetime' || column.type === 'date') {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    return column.type === 'date'
      ? date.toLocaleDateString('en-IN')
      : date.toLocaleString('en-IN');
  }
  return String(value);
}

function previewColumns(template: Template | null) {
  if (!template) return [];
  return template.defaultColumns
    .map((id) => template.fields.find((field) => field.id === id)?.label)
    .filter(Boolean) as string[];
}

export function ReportBuilder({ exportSignal = 0 }: { exportSignal?: number }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [category, setCategory] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [groupBy, setGroupBy] = useState('');
  const [sortField, setSortField] = useState('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<RunResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [owners, setOwners] = useState<Array<{ id: string; name: string }>>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [saveName, setSaveName] = useState('');
  const [notice, setNotice] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const execOptions = useExecutiveOptions();
  const runSeqRef = useRef(0);

  useEffect(() => {
    apiRequest('/reports/builder/catalog')
      .then((res) => {
        const data = res.data as Catalog;
        setCatalog(data);
        const first = data.templates[0];
        if (first) {
          setCategory(first.category);
          setTemplateId(first.id);
          setColumns(first.defaultColumns);
          setSortField(first.defaultSort.field);
          setSortDirection(first.defaultSort.direction);
        }
      })
      .catch((err: unknown) => setCatalogError(err instanceof Error ? err.message : 'Catalog could not be loaded'));
    apiRequest('/reports/saved').then((res) => setSaved(res.data as Saved[])).catch(() => setSaved([]));
    apiRequest('/enquiries/owners').then((res) => setOwners(res.data as Array<{ id: string; name: string }>)).catch(() => setOwners([]));
  }, []);

  const templates = useMemo(
    () => (catalog?.templates ?? []).filter((template) => !category || template.category === category),
    [catalog, category]
  );
  const template = catalog?.templates.find((item) => item.id === templateId) ?? null;
  const expectedColumns = previewColumns(template);
  const skipTemplateResetRef = useRef(false);

  useEffect(() => {
    if (!template) return;
    if (skipTemplateResetRef.current) {
      skipTemplateResetRef.current = false;
      return;
    }
    setColumns(template.defaultColumns);
    setGroupBy('');
    setSortField(template.defaultSort.field);
    setSortDirection(template.defaultSort.direction);
    setPage(1);
    setResult(null);
  }, [templateId]);

  const buildPayload = (
    override?: {
      templateId?: string;
      columns?: string[];
      filters?: Filters;
      groupBy?: string;
      sortField?: string;
      sortDirection?: 'asc' | 'desc';
      page?: number;
    }
  ) => {
    const f = override?.filters ?? filters;
    return {
      templateId: override?.templateId ?? templateId,
      columns: override?.columns ?? columns,
      groupBy: (override?.groupBy ?? groupBy) || null,
      sortField: override?.sortField ?? sortField,
      sortDirection: override?.sortDirection ?? sortDirection,
      page: override?.page ?? page,
      pageSize: 25,
      filters: {
        from: f.from || null,
        to: f.to || null,
        status: f.status || null,
        accountId: f.accountId || null,
        ownerId: f.ownerId || null,
        salesExecutiveId: f.salesExecutiveId || null,
        serviceExecutiveId: f.serviceExecutiveId || null,
        text: f.text || null
      }
    };
  };

  const run = async (nextPage = page, override?: Parameters<typeof buildPayload>[0]) => {
    const targetTemplate = override?.templateId ?? templateId;
    if (!targetTemplate) return;
    const seq = ++runSeqRef.current;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/reports/builder/run', {
        method: 'POST',
        body: JSON.stringify(buildPayload({ ...override, page: nextPage }))
      });
      if (seq !== runSeqRef.current) return;
      setResult(res.data as RunResult);
      setPage(nextPage);
    } catch (err: unknown) {
      if (seq !== runSeqRef.current) return;
      setResult(null);
      setError(err instanceof Error ? err.message : 'The report could not be generated');
    } finally {
      if (seq === runSeqRef.current) setLoading(false);
    }
  };

  const apply = (event: FormEvent) => {
    event.preventDefault();
    run(1);
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setGroupBy('');
    setPage(1);
    setResult(null);
  };

  const toggleColumn = (id: string) => {
    setColumns((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const exportCsv = async () => {
    if (!templateId) {
      setError('Choose a report type before exporting.');
      return;
    }
    const token = localStorage.getItem('crm_auth_token');
    const response = await fetch(`${API_BASE_URL}/reports/builder/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ ...buildPayload({ page: 1 }), pageSize: 100 })
    });
    if (!response.ok) {
      setError('The CSV export could not be created');
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${templateId || 'report'}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (exportSignal > 0) void exportCsv();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional hub-triggered export
  }, [exportSignal]);

  const saveConfig = async () => {
    const name = saveName.trim() || template?.name || 'Saved report';
    try {
      await apiRequest('/reports/saved', {
        method: 'POST',
        body: JSON.stringify({
          name,
          templateId,
          config: { columns, filters, groupBy, sortField, sortDirection }
        })
      });
      const res = await apiRequest('/reports/saved');
      setSaved(res.data as Saved[]);
      setNotice('Report configuration saved. Opening it will re-run against live data.');
      setSaveName('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'The report could not be saved');
    }
  };

  const openSaved = (item: Saved) => {
    const config = item.config ?? {};
    const found = catalog?.templates.find((row) => row.id === item.templateId);
    const nextCols = Array.isArray(config.columns) ? config.columns.map(String) : (found?.defaultColumns ?? columns);
    const rawFilters = (config.filters && typeof config.filters === 'object' ? config.filters : {}) as Partial<Filters>;
    const nextFilters: Filters = {
      from: String(rawFilters.from ?? ''),
      to: String(rawFilters.to ?? ''),
      status: String(rawFilters.status ?? ''),
      accountId: String(rawFilters.accountId ?? ''),
      ownerId: String(rawFilters.ownerId ?? ''),
      salesExecutiveId: String(rawFilters.salesExecutiveId ?? ''),
      serviceExecutiveId: String(rawFilters.serviceExecutiveId ?? ''),
      text: String(rawFilters.text ?? '')
    };
    const nextGroupBy = String(config.groupBy ?? '');
    const nextSortField = String(config.sortField ?? found?.defaultSort.field ?? '');
    const nextSortDir: 'asc' | 'desc' = config.sortDirection === 'asc' ? 'asc' : 'desc';

    if (item.templateId !== templateId) skipTemplateResetRef.current = true;
    setTemplateId(item.templateId);
    if (found) setCategory(found.category);
    setColumns(nextCols);
    setFilters(nextFilters);
    setGroupBy(nextGroupBy);
    setSortField(nextSortField);
    setSortDirection(nextSortDir);
    setSaveName(item.name);
    void run(1, {
      templateId: item.templateId,
      columns: nextCols,
      filters: nextFilters,
      groupBy: nextGroupBy,
      sortField: nextSortField,
      sortDirection: nextSortDir
    });
  };

  const removeSaved = async (id: string) => {
    await apiRequest(`/reports/saved/${id}`, { method: 'DELETE' });
    setSaved((current) => current.filter((item) => item.id !== id));
  };

  if (catalogError) return <ErrorState message={catalogError} />;
  if (!catalog) return <LoadingState />;
  if (catalog.templates.length === 0) return <div className="crm-card empty"><p>No report templates are available for your role.</p></div>;

  return (
    <div className="rb">
      <form className="crm-card rb-slicers" onSubmit={apply}>
        <div className="rb-slicer-grid">
          <label className="crm-field">Category
            <select value={category} onChange={(event) => {
              setCategory(event.target.value);
              const next = catalog.templates.find((item) => item.category === event.target.value) ?? catalog.templates[0];
              if (next) setTemplateId(next.id);
            }}>
              {catalog.categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="crm-field">Report type
            <select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              {templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <ExecutiveSelect
            kind="sales"
            value={filters.salesExecutiveId}
            executives={execOptions.directory.salesExecutives}
            status={execOptions.status}
            canFilter={execOptions.directory.canFilterSales}
            onChange={(salesExecutiveId) => setFilters((current) => ({ ...current, salesExecutiveId }))}
          />
          <ExecutiveSelect
            kind="service"
            value={filters.serviceExecutiveId}
            executives={execOptions.directory.serviceExecutives}
            status={execOptions.status}
            canFilter={execOptions.directory.canFilterService}
            onChange={(serviceExecutiveId) => setFilters((current) => ({ ...current, serviceExecutiveId }))}
          />
          {template?.filters.map((filter) => {
            if (filter.type === 'date') {
              const key = filter.id as 'from' | 'to';
              return (
                <label className="crm-field" key={filter.id}>{filter.label}
                  <input type="date" value={filters[key]} onChange={(event) => setFilters((current) => ({ ...current, [key]: event.target.value }))} />
                </label>
              );
            }
            if (filter.type === 'select') {
              return (
                <label className="crm-field" key={filter.id}>{filter.label}
                  <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
                    <option value="">All</option>
                    {(filter.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              );
            }
            if (filter.type === 'account') {
              return <AccountSelect key={filter.id} label={filter.label} value={filters.accountId} compact onChange={(accountId) => setFilters((current) => ({ ...current, accountId }))} />;
            }
            if (filter.type === 'user') {
              return owners.length > 0
                ? <OwnerSelect key={filter.id} label={filter.label} value={filters.ownerId} owners={owners} compact placeholder="All owners" onChange={(ownerId) => setFilters((current) => ({ ...current, ownerId }))} />
                : null;
            }
            if (filter.type === 'text') {
              return (
                <label className="crm-field" key={filter.id}>{filter.label}
                  <input value={filters.text} placeholder="Search…" onChange={(event) => setFilters((current) => ({ ...current, text: event.target.value }))} />
                </label>
              );
            }
            return null;
          })}
          <div className="rb-apply-row">
            <button className="btn btn-primary rb-apply" type="submit" disabled={loading || columns.length === 0}>
              {loading ? 'Generating…' : 'Apply'}
            </button>
            <button className="btn btn-outline btn-sm" type="button" onClick={clearFilters}>
              <RotateCcw size={14} /> Reset Filters
            </button>
          </div>
        </div>

        {template ? (
          <div className="rb-template-hint">
            <FileSpreadsheet size={16} />
            <div>
              <strong>{template.name}</strong>
              <span>{template.description}</span>
            </div>
          </div>
        ) : null}

        <div className="rb-advanced-toggle">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowAdvanced((open) => !open)}>
            <Settings2 size={14} /> {showAdvanced ? 'Hide columns & sorting' : 'Columns, grouping & sorting'}
          </button>
          <div className="crm-row rb-save-inline">
            <input value={saveName} placeholder="Save as…" aria-label="Saved report name" onChange={(event) => setSaveName(event.target.value)} />
            <button className="btn btn-outline btn-sm" type="button" onClick={saveConfig} disabled={!templateId}><Save size={14} /> Save</button>
          </div>
        </div>

        {showAdvanced ? (
          <div className="rb-advanced">
            <div>
              <h4><Columns3 size={14} /> Columns</h4>
              <div className="rb-columns">
                {template?.fields.map((field) => (
                  <label key={field.id}>
                    <input type="checkbox" checked={columns.includes(field.id)} onChange={() => toggleColumn(field.id)} />
                    {field.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="crm-grid g2">
              <label className="crm-field">Group by
                <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>
                  <option value="">No grouping</option>
                  {(template?.groupBy ?? []).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className="crm-field">Sort
                <div className="crm-row">
                  <select value={sortField} onChange={(event) => setSortField(event.target.value)}>
                    {(template?.fields ?? []).map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                  </select>
                  <select value={sortDirection} onChange={(event) => setSortDirection(event.target.value as 'asc' | 'desc')}>
                    <option value="asc">Ascending</option>
                    <option value="desc">Descending</option>
                  </select>
                </div>
              </label>
            </div>
          </div>
        ) : null}

        {saved.length > 0 ? (
          <div className="rb-saved-strip">
            <span className="small muted">Saved</span>
            <ul className="rb-saved-chips">
              {saved.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => openSaved(item)}>{item.name}</button>
                  <button type="button" className="icon-btn" aria-label={`Delete ${item.name}`} onClick={() => removeSaved(item.id)}><Trash2 size={12} /></button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </form>

      {notice ? <p className="small muted" role="status">{notice}</p> : null}
      {error ? <ErrorState message={error} onRetry={() => run(page)} /> : null}

      <section className="crm-card rb-canvas">
        <div className="rb-canvas-head">
          <div>
            <h3>{result?.template.name ?? template?.name ?? 'Report preview'}</h3>
            {result ? (
              <p className="small muted">
                {`${result.pagination.total.toLocaleString('en-IN')} records${filters.from || filters.to ? ` · ${filters.from || '…'} to ${filters.to || '…'}` : ''}${result.groupBy ? ` · Grouped by ${result.groupBy}` : ''}`}
              </p>
            ) : null}
          </div>
          {result ? (
            <div className="crm-row">
              <button className="btn btn-outline btn-sm" type="button" disabled={loading || !templateId} onClick={() => run(page)}>
                <RefreshCw size={14} /> Refresh
              </button>
              <button className="btn btn-outline btn-sm" type="button" onClick={exportCsv}>
                <Download size={14} /> Export CSV
              </button>
            </div>
          ) : null}
        </div>

        {loading && !result ? <LoadingState /> : null}

        {!loading && !result ? (
          <div className="rb-empty">
            <p className="rb-empty-msg">Select filters and click Apply to view this report.</p>
            {expectedColumns.length > 0 ? (
              <div className="rb-preview-cols">
                <span className="small muted">This report will include</span>
                <div className="rb-col-chips">
                  {expectedColumns.map((label) => <span key={label}>{label}</span>)}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <>
            {Object.keys(result.summary.totals).length > 0 ? (
              <div className="rb-totals">
                {Object.entries(result.summary.totals).map(([key, value]) => (
                  <article className="rb-total" key={key}>
                    <span className="lbl">{key}</span>
                    <span className="val">{formatMoney(result.currencyCode, value)}</span>
                  </article>
                ))}
                <article className="rb-total">
                  <span className="lbl">Records</span>
                  <span className="val">{result.summary.recordCount.toLocaleString('en-IN')}</span>
                </article>
              </div>
            ) : (
              <div className="rb-totals">
                <article className="rb-total">
                  <span className="lbl">Records</span>
                  <span className="val">{result.summary.recordCount.toLocaleString('en-IN')}</span>
                </article>
              </div>
            )}
            {result.rows.length === 0 ? <p className="empty">No records match these filters.</p> : (
              <div className="tbl-wrap">
                <table>
                  <thead>
                    <tr>{result.columns.map((column) => <th key={column.id}>{column.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, index) => (
                      <tr key={String(row.id ?? index)}>
                        {result.columns.map((column) => <td key={column.id}>{cellValue(column, row, result.currencyCode)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {result.pagination.totalPages > 1 ? (
              <div className="crm-row" style={{ marginTop: 12 }}>
                <button className="btn btn-outline" type="button" disabled={page <= 1 || loading} onClick={() => run(page - 1)}>Previous</button>
                <span className="small muted">Page {result.pagination.page} of {result.pagination.totalPages}</span>
                <button className="btn btn-outline" type="button" disabled={page >= result.pagination.totalPages || loading} onClick={() => run(page + 1)}>Next</button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { OwnerSelect } from '../../components/forms/LinkedSelects';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { SortHeader } from '../../components/crm/SortHeader';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { ListPager } from '../pipeline/ListPager';
import { statusLabel } from '../../components/crm/statusTone';
import { ENQUIRY_PRIORITIES, ENQUIRY_STATUSES, Enquiry, OwnerChoice, Reference } from './types';

type Page = { items: Enquiry[]; total: number; page: number; pageSize: number };

export function EnquiriesPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [priority, setPriority] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [receivedFrom, setReceivedFrom] = useState(searchParams.get('receivedFrom') ?? '');
  const [receivedTo, setReceivedTo] = useState(searchParams.get('receivedTo') ?? '');
  const [owners, setOwners] = useState<OwnerChoice[]>([]);
  const [sources, setSources] = useState<Reference[]>([]);
  const [categories, setCategories] = useState<Reference[]>([]);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('createdAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [result, setResult] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiRequest('/enquiries/sources').then((res) => setSources(res.data as Reference[])).catch(() => setSources([]));
    apiRequest('/enquiries/categories').then((res) => setCategories(res.data as Reference[])).catch(() => setCategories([]));
    if (!can(user, 'enquiries.write')) return;
    apiRequest('/enquiries/owners').then((res) => setOwners(res.data as OwnerChoice[])).catch(() => setOwners([]));
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20', sort, direction });
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (sourceId) params.set('sourceId', sourceId);
    if (categoryId) params.set('categoryId', categoryId);
    if (ownerId) params.set('ownerId', ownerId);
    if (receivedFrom) params.set('receivedFrom', receivedFrom);
    if (receivedTo) params.set('receivedTo', receivedTo);
    setLoading(true);
    setError('');
    apiRequest(`/enquiries?${params.toString()}`)
      .then((res) => {
        const body = res as { data: Enquiry[]; pagination?: { total: number; page: number; pageSize: number } };
        setResult({
          items: body.data,
          total: body.pagination?.total ?? body.data.length,
          page: body.pagination?.page ?? page,
          pageSize: body.pagination?.pageSize ?? 20
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Enquiries could not be loaded'))
      .finally(() => setLoading(false));
  }, [q, status, priority, sourceId, categoryId, ownerId, receivedFrom, receivedTo, page, sort, direction, attempt]);

  const search = (event: FormEvent) => {
    event.preventDefault();
    const field = new FormData(event.currentTarget as HTMLFormElement).get('q');
    setPage(1);
    setQ(String(field ?? ''));
  };

  const toggleSort = (column: string) => {
    setPage(1);
    if (sort === column) setDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
    else { setSort(column); setDirection('asc'); }
  };

  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;

  return (
    <>
      <p className="crumbs">Customers</p>
      <div className="crm-head">
        <div>
          <h1>Enquiries</h1>
          <p>Requirements received for the accounts you are allowed to work with.</p>
        </div>
        {can(user, 'enquiries.write') ? <Link className="btn btn-primary" to="/dashboard/enquiries/new">Add enquiry</Link> : null}
      </div>
      <form className="crm-filters" onSubmit={search}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search enquiries" placeholder="Search by number or title" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {ENQUIRY_STATUSES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        <select aria-label="Source" value={sourceId} onChange={(event) => { setPage(1); setSourceId(event.target.value); }}>
          <option value="">All sources</option>
          {sources.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <select aria-label="Category" value={categoryId} onChange={(event) => { setPage(1); setCategoryId(event.target.value); }}>
          <option value="">All categories</option>
          {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <select aria-label="Priority" value={priority} onChange={(event) => { setPage(1); setPriority(event.target.value); }}>
          <option value="">All priorities</option>
          {ENQUIRY_PRIORITIES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        {owners.length > 1 ? (
          <OwnerSelect
            label="Owner"
            value={ownerId}
            owners={owners}
            compact
            placeholder="Filter by owner"
            onChange={(next) => { setPage(1); setOwnerId(next); }}
          />
        ) : null}
        <label>Received from<input aria-label="Received from" type="date" value={receivedFrom} onChange={(event) => { setPage(1); setReceivedFrom(event.target.value); }} /></label>
        <label>Received to<input aria-label="Received to" type="date" value={receivedTo} onChange={(event) => { setPage(1); setReceivedTo(event.target.value); }} /></label>
      </form>
      {loading && !result ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {!loading && !error && result && result.items.length === 0 ? <EmptyState title="No enquiries yet"><p>Enquiries you add will be listed here.</p></EmptyState> : null}
      {!error && result && result.items.length > 0 ? (
        <DataTable caption="Enquiries">
            <thead>
              <tr>
                <SortHeader label="Number" column="enquiryNo" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Title" column="title" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account</th>
                <SortHeader label="Status" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Priority" column="priority" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((enquiry) => (
                <tr key={enquiry.id}>
                  <td className="b">{enquiry.enquiryNo}</td>
                  <td><span className="clip" title={enquiry.title}>{enquiry.title}</span></td>
                  <td>{enquiry.accountName}</td>
                  <td><StatusBadge value={enquiry.status} /></td>
                  <td><StatusBadge value={enquiry.priority} /></td>
                  <td>{enquiry.ownerName}</td>
                  <td className="col-actions">
                    <RowActions
                      viewTo={`/dashboard/enquiries/${enquiry.id}`}
                      editTo={can(user, 'enquiries.write') ? `/dashboard/enquiries/${enquiry.id}/edit` : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
        </DataTable>
      ) : null}
      {result ? <ListPager page={page} totalPages={pages} total={result.total} loading={loading} onPage={setPage} /> : null}
    </>
  );
}

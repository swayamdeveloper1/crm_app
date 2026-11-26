import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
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
      <form className="crm-row" onSubmit={search} style={{ marginBottom: 16 }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search enquiries" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {ENQUIRY_STATUSES.map((item) => <option key={item}>{item}</option>)}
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
          {ENQUIRY_PRIORITIES.map((item) => <option key={item}>{item}</option>)}
        </select>
        {owners.length > 1 ? (
          <select aria-label="Owner" value={ownerId} onChange={(event) => { setPage(1); setOwnerId(event.target.value); }}>
            <option value="">All owners</option>
            {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
          </select>
        ) : null}
        <label>Received from<input aria-label="Received from" type="date" value={receivedFrom} onChange={(event) => { setPage(1); setReceivedFrom(event.target.value); }} /></label>
        <label>Received to<input aria-label="Received to" type="date" value={receivedTo} onChange={(event) => { setPage(1); setReceivedTo(event.target.value); }} /></label>
      </form>
      {loading ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {error ? <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div> : null}
      {!loading && !error && result && result.items.length === 0 ? <div className="crm-card empty"><p className="b">No enquiries yet</p><p>Enquiries you add will be listed here.</p></div> : null}
      {!loading && !error && result && result.items.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <Sort label="Number" column="enquiryNo" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Title" column="title" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account</th>
                <Sort label="Status" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Priority" column="priority" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((enquiry) => (
                <tr key={enquiry.id}>
                  <td className="b">{enquiry.enquiryNo}</td>
                  <td>{enquiry.title}</td>
                  <td>{enquiry.accountName}</td>
                  <td>{enquiry.status}</td>
                  <td>{enquiry.priority}</td>
                  <td>{enquiry.ownerName}</td>
                  <td><Link to={`/dashboard/enquiries/${enquiry.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="crm-row" style={{ marginTop: 12 }}>
            <button className="btn btn-outline btn-sm" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <span className="small">Page {page} of {pages}</span>
            <button className="btn btn-outline btn-sm" type="button" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Sort({ label, column, sort, direction, onSort }: { label: string; column: string; sort: string; direction: 'asc' | 'desc'; onSort: (column: string) => void }) {
  const mark = sort === column ? (direction === 'asc' ? ' ascending' : ' descending') : '';
  return <th><button type="button" onClick={() => onSort(column)}>{label}{mark}</button></th>;
}

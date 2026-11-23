import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Account } from './types';

type Page = { items: Account[]; total: number; page: number; pageSize: number };

export function AccountsPage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('createdAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [result, setResult] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20', sort, direction });
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('lifecycleStatus', status);
    if (active) params.set('isActive', active);
    setLoading(true);
    setError('');
    apiRequest(`/accounts?${params.toString()}`)
      .then((res) => {
        const body = res as { data: Account[]; pagination?: { total: number; page: number; pageSize: number } };
        setResult({
          items: body.data,
          total: body.pagination?.total ?? body.data.length,
          page: body.pagination?.page ?? page,
          pageSize: body.pagination?.pageSize ?? 20
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Accounts could not be loaded'))
      .finally(() => setLoading(false));
  }, [q, status, active, page, sort, direction, attempt]);

  const search = (event: FormEvent) => {
    event.preventDefault();
    const field = new FormData(event.currentTarget as HTMLFormElement).get('q');
    setPage(1);
    setQ(String(field ?? ''));
  };

  const toggleSort = (column: string) => {
    setPage(1);
    if (sort === column) setDirection((current) => (current === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(column);
      setDirection('asc');
    }
  };

  const pages = result ? Math.max(Math.ceil(result.total / result.pageSize), 1) : 1;

  return (
    <>
      <p className="crumbs">Customers</p>
      <div className="crm-head">
        <div>
          <h1>Accounts</h1>
          <p>Companies you are allowed to see. New accounts start as prospects.</p>
        </div>
        {can(user, 'accounts.write') ? <Link className="btn btn-primary" to="/dashboard/accounts/new">Add account</Link> : null}
      </div>
      <form className="crm-row" onSubmit={search} style={{ marginBottom: 16 }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search accounts" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Lifecycle status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {['PROSPECT', 'QUALIFIED', 'CUSTOMER', 'INACTIVE'].map((item) => <option key={item}>{item}</option>)}
        </select>
        <select aria-label="Active state" value={active} onChange={(event) => { setPage(1); setActive(event.target.value); }}>
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </form>
      {loading ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {error ? <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div> : null}
      {!loading && !error && result && result.items.length === 0 ? <div className="crm-card empty"><p className="b">No accounts yet</p><p>Accounts you create will be listed here.</p></div> : null}
      {!loading && !error && result && result.items.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <Sort label="Account code" column="accountCode" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Account name" column="displayName" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account type</th>
                <th>Industry</th>
                <th>Phone</th>
                <Sort label="City" column="city" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Lifecycle" column="lifecycleStatus" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((account) => (
                <tr key={account.id}>
                  <td className="b">{account.accountCode}</td>
                  <td>{account.displayName}</td>
                  <td>{account.accountType || '—'}</td>
                  <td>{account.industry || '—'}</td>
                  <td>{account.primaryPhone || '—'}</td>
                  <td>{account.city || '—'}</td>
                  <td>{account.lifecycleStatus}</td>
                  <td>{account.ownerName}</td>
                  <td><Link to={`/dashboard/accounts/${account.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {result && result.total > result.pageSize ? (
        <div className="crm-row" style={{ marginTop: 12 }}>
          <button className="btn btn-outline btn-sm" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span className="small">Page {page} of {pages}</span>
          <button className="btn btn-outline btn-sm" type="button" disabled={page >= pages} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      ) : null}
    </>
  );
}

function Sort({ label, column, sort, direction, onSort }: { label: string; column: string; sort: string; direction: string; onSort: (column: string) => void }) {
  const mark = sort === column ? (direction === 'asc' ? ' ↑' : ' ↓') : '';
  return <th><button type="button" onClick={() => onSort(column)}>{label}{mark}</button></th>;
}

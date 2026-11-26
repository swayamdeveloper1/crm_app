import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { BUYING_ROLES, Contact } from './types';

type Page = { items: Contact[]; total: number; page: number; pageSize: number };

export function ContactsPage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [accountId, setAccountId] = useState('');
  const [role, setRole] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('createdAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [accounts, setAccounts] = useState<{ id: string; displayName: string }[]>([]);
  const [result, setResult] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accountError, setAccountError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    collectPages<{ id: string; displayName: string }>('/accounts?sort=displayName&direction=asc')
      .then((rows) => { setAccounts(rows); setAccountError(''); })
      .catch((err: unknown) => { setAccounts([]); setAccountError(err instanceof Error ? err.message : 'Accounts could not be loaded'); });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20', sort, direction });
    if (q.trim()) params.set('q', q.trim());
    if (accountId) params.set('accountId', accountId);
    if (role) params.set('buyingRole', role);
    if (active) params.set('isActive', active);
    setLoading(true);
    setError('');
    apiRequest(`/contacts?${params.toString()}`)
      .then((res) => {
        const body = res as { data: Contact[]; pagination?: { total: number; page: number; pageSize: number } };
        setResult({
          items: body.data,
          total: body.pagination?.total ?? body.data.length,
          page: body.pagination?.page ?? page,
          pageSize: body.pagination?.pageSize ?? 20
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Contacts could not be loaded'))
      .finally(() => setLoading(false));
  }, [q, accountId, role, active, page, sort, direction, attempt]);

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
  const roleLabel = (value: string | null) => BUYING_ROLES.find((item) => item.value === value)?.label ?? '—';

  return (
    <>
      <p className="crumbs">Customers</p>
      <div className="crm-head">
        <div>
          <h1>Contacts</h1>
          <p>People at the accounts you are allowed to see.</p>
        </div>
        {can(user, 'contacts.write') ? <Link className="btn btn-primary" to="/dashboard/contacts/new">Add contact</Link> : null}
      </div>
      <form className="crm-row" onSubmit={search} style={{ marginBottom: 16 }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search contacts" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Account" value={accountId} onChange={(event) => { setPage(1); setAccountId(event.target.value); }}>
          <option value="">All accounts</option>
          {accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName}</option>)}
        </select>
        {accountError ? <p className="small text-danger" role="alert">{accountError}</p> : null}
        <select aria-label="Buying role" value={role} onChange={(event) => { setPage(1); setRole(event.target.value); }}>
          <option value="">All roles</option>
          {BUYING_ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
        <select aria-label="Active state" value={active} onChange={(event) => { setPage(1); setActive(event.target.value); }}>
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </form>
      {loading ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {error ? <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div> : null}
      {!loading && !error && result && result.items.length === 0 ? <div className="crm-card empty"><p className="b">No contacts yet</p><p>Contacts you add will be listed here.</p></div> : null}
      {!loading && !error && result && result.items.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <Sort label="Name" column="fullName" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Account" column="accountName" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Designation</th>
                <th>Department</th>
                <th>Mobile</th>
                <th>Email</th>
                <Sort label="Buying role" column="buyingRole" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Primary</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((contact) => (
                <tr key={contact.id}>
                  <td className="b">{contact.fullName}</td>
                  <td><Link to={`/dashboard/accounts/${contact.accountId}`}>{contact.accountName}</Link></td>
                  <td>{contact.designation || '—'}</td>
                  <td>{contact.department || '—'}</td>
                  <td>{contact.mobile || '—'}</td>
                  <td>{contact.email || '—'}</td>
                  <td>{roleLabel(contact.buyingRole)}</td>
                  <td>{contact.isPrimary ? 'Primary' : '—'}</td>
                  <td>{contact.isActive ? 'Active' : 'Inactive'}</td>
                  <td><Link to={`/dashboard/contacts/${contact.id}`}>Open</Link></td>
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

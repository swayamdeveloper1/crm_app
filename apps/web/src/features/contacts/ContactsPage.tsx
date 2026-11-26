import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { SortHeader } from '../../components/crm/SortHeader';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { ListPager } from '../pipeline/ListPager';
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
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [accountError, setAccountError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);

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
  const deactivate = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setNotice('');
    try {
      await apiRequest(`/contacts/${pending.id}/deactivate`, { method: 'PATCH', body: '{}' });
      setNoticeTone('ok');
      setNotice(`${pending.fullName} is inactive. The contact record is still here.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The contact could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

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
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      <form className="crm-filters" onSubmit={search}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search contacts" placeholder="Search by name, email, or phone" defaultValue={q} />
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
      {loading && !result ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {!loading && !error && result && result.items.length === 0 ? <EmptyState title="No contacts yet"><p>Contacts you add will be listed here.</p></EmptyState> : null}
      {!error && result && result.items.length > 0 ? (
        <DataTable caption="Contacts">
            <thead>
              <tr>
                <SortHeader label="Name" column="fullName" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Account" column="accountName" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Designation</th>
                <th>Department</th>
                <th>Mobile</th>
                <th>Email</th>
                <SortHeader label="Buying role" column="buyingRole" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Primary</th>
                <th>Status</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((contact) => (
                <tr key={contact.id}>
                  <td className="b"><span className="clip" title={contact.fullName}>{contact.fullName}</span></td>
                  <td><Link to={`/dashboard/accounts/${contact.accountId}`}>{contact.accountName}</Link></td>
                  <td>{contact.designation || '—'}</td>
                  <td>{contact.department || '—'}</td>
                  <td>{contact.mobile || '—'}</td>
                  <td><span className="clip" title={contact.email || ''}>{contact.email || '—'}</span></td>
                  <td>{roleLabel(contact.buyingRole)}</td>
                  <td>{contact.isPrimary ? 'Primary' : '—'}</td>
                  <td><StatusBadge value={contact.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
                  <td className="col-actions">
                    <RowActions
                      viewTo={`/dashboard/contacts/${contact.id}`}
                      editTo={can(user, 'contacts.write') && contact.isActive ? `/dashboard/contacts/${contact.id}/edit` : undefined}
                      onDeactivate={can(user, 'contacts.deactivate') && contact.isActive ? () => setPending(contact) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
        </DataTable>
      ) : null}
      {result ? <ListPager page={page} totalPages={pages} total={result.total} loading={loading} onPage={setPage} /> : null}
      {pending ? (
        <ConfirmDialog title={`Deactivate ${pending.fullName}?`} confirmLabel="Deactivate contact" busy={busy} onConfirm={deactivate} onCancel={() => { if (!busy) setPending(null); }}>
          <p>This keeps the contact on {pending.accountName}. The account and other records are not removed.</p>
          <p>An inactive contact cannot be edited. Nothing is permanently deleted.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

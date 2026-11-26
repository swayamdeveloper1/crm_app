import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { SortHeader } from '../../components/crm/SortHeader';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { statusLabel } from '../../components/crm/statusTone';
import { ListPager } from '../pipeline/ListPager';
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
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);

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
  const deactivate = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setNotice('');
    try {
      await apiRequest(`/accounts/${pending.id}/deactivate`, { method: 'PATCH', body: '{}' });
      setNoticeTone('ok');
      setNotice(`${pending.displayName} is inactive. The account and its history are still here.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The account could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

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
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      <form className="crm-filters" onSubmit={search}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search accounts" placeholder="Search by name, code, or city" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Lifecycle status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {['PROSPECT', 'QUALIFIED', 'CUSTOMER', 'INACTIVE'].map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        <select aria-label="Active state" value={active} onChange={(event) => { setPage(1); setActive(event.target.value); }}>
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </form>
      {loading && !result ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {!loading && !error && result && result.items.length === 0 ? <EmptyState title="No accounts yet"><p>Accounts you create will be listed here.</p></EmptyState> : null}
      {!error && result && result.items.length > 0 ? (
        <DataTable caption="Accounts">
            <thead>
              <tr>
                <SortHeader label="Account code" column="accountCode" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Account name" column="displayName" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account type</th>
                <th>Industry</th>
                <th>Phone</th>
                <SortHeader label="City" column="city" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Lifecycle" column="lifecycleStatus" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((account) => (
                <tr key={account.id}>
                  <td className="b">{account.accountCode}</td>
                  <td><span className="clip" title={account.displayName}>{account.displayName}</span></td>
                  <td>{account.accountType || '—'}</td>
                  <td>{account.industry || '—'}</td>
                  <td>{account.primaryPhone || '—'}</td>
                  <td>{account.city || '—'}</td>
                  <td><StatusBadge value={account.lifecycleStatus} /></td>
                  <td>{account.ownerName}</td>
                  <td className="col-actions">
                    <RowActions
                      viewTo={`/dashboard/accounts/${account.id}`}
                      editTo={can(user, 'accounts.write') && account.isActive ? `/dashboard/accounts/${account.id}/edit` : undefined}
                      onDeactivate={can(user, 'accounts.deactivate') && account.isActive ? () => setPending(account) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
        </DataTable>
      ) : null}
      {result ? <ListPager page={page} totalPages={pages} total={result.total} loading={loading} onPage={setPage} /> : null}
      {pending ? (
        <ConfirmDialog title={`Deactivate ${pending.displayName}?`} confirmLabel="Deactivate account" busy={busy} onConfirm={deactivate} onCancel={() => { if (!busy) setPending(null); }}>
          <p>This keeps {pending.accountCode} and its history. Contacts, projects, enquiries, and other linked records stay where they are.</p>
          <p>The account cannot be edited after it is inactive. Nothing is permanently deleted.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

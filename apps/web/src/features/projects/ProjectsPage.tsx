import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { OwnerSelect } from '../../components/forms/LinkedSelects';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { SortHeader } from '../../components/crm/SortHeader';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { statusLabel } from '../../components/crm/statusTone';
import { ListPager } from '../pipeline/ListPager';
import { OwnerChoice, PROJECT_STATUSES, Project } from './types';

type Page = { items: Project[]; total: number; page: number; pageSize: number };

export function ProjectsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [active, setActive] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [owners, setOwners] = useState<OwnerChoice[]>([]);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('createdAt');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [result, setResult] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!can(user, 'projects.write')) return;
    apiRequest('/projects/owners')
      .then((res) => setOwners(res.data as OwnerChoice[]))
      .catch(() => setOwners([]));
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20', sort, direction });
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('status', status);
    if (active) params.set('isActive', active);
    if (ownerId) params.set('ownerId', ownerId);
    setLoading(true);
    setError('');
    apiRequest(`/projects?${params.toString()}`)
      .then((res) => {
        const body = res as { data: Project[]; pagination?: { total: number; page: number; pageSize: number } };
        setResult({
          items: body.data,
          total: body.pagination?.total ?? body.data.length,
          page: body.pagination?.page ?? page,
          pageSize: body.pagination?.pageSize ?? 20
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Projects could not be loaded'))
      .finally(() => setLoading(false));
  }, [q, status, active, ownerId, page, sort, direction, attempt]);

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
      await apiRequest(`/projects/${pending.id}/deactivate`, { method: 'PATCH', body: '{}' });
      setNoticeTone('ok');
      setNotice(`${pending.name} is inactive. The project record is still here.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The project could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="crumbs">Customers</p>
      <div className="crm-head">
        <div>
          <h1>Projects</h1>
          <p>Sites and engagements for the accounts you are allowed to see.</p>
        </div>
        {can(user, 'projects.write') ? <Link className="btn btn-primary" to="/dashboard/projects/new">Add project</Link> : null}
      </div>
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      <form className="crm-filters" onSubmit={search}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search projects" placeholder="Search by name or project code" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {PROJECT_STATUSES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        <select aria-label="Active state" value={active} onChange={(event) => { setPage(1); setActive(event.target.value); }}>
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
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
      </form>
      {loading && !result ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {!loading && !error && result && result.items.length === 0 ? <EmptyState title="No projects yet"><p>Projects you add will be listed here.</p></EmptyState> : null}
      {!error && result && result.items.length > 0 ? (
        <DataTable caption="Projects">
            <thead>
              <tr>
                <SortHeader label="Project code" column="projectCode" sort={sort} direction={direction} onSort={toggleSort} />
                <SortHeader label="Project name" column="name" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account</th>
                <SortHeader label="Status" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((project) => (
                <tr key={project.id}>
                  <td className="b">{project.projectCode}</td>
                  <td><span className="clip" title={project.name}>{project.name}</span></td>
                  <td>{project.accountName}</td>
                  <td><StatusBadge value={project.isActive ? project.status : 'INACTIVE'} /></td>
                  <td>{project.ownerName}</td>
                  <td className="col-actions">
                    <RowActions
                      viewTo={`/dashboard/projects/${project.id}`}
                      editTo={can(user, 'projects.write') && project.isActive ? `/dashboard/projects/${project.id}/edit` : undefined}
                      onDeactivate={can(user, 'projects.deactivate') && project.isActive ? () => setPending(project) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
        </DataTable>
      ) : null}
      {result ? <ListPager page={page} totalPages={pages} total={result.total} loading={loading} onPage={setPage} /> : null}
      {pending ? (
        <ConfirmDialog title={`Deactivate ${pending.name}?`} confirmLabel="Deactivate project" busy={busy} onConfirm={deactivate} onCancel={() => { if (!busy) setPending(null); }}>
          <p>This keeps {pending.projectCode} on {pending.accountName}. Linked enquiries and visits stay in place.</p>
          <p>The project cannot be edited after it is inactive. Nothing is permanently deleted.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

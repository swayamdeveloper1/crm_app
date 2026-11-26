import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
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
  const [attempt, setAttempt] = useState(0);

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
      <form className="crm-row" onSubmit={search} style={{ marginBottom: 16 }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input name="q" aria-label="Search projects" defaultValue={q} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
        <select aria-label="Status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>
          {PROJECT_STATUSES.map((item) => <option key={item}>{item}</option>)}
        </select>
        <select aria-label="Active state" value={active} onChange={(event) => { setPage(1); setActive(event.target.value); }}>
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
        {owners.length > 1 ? (
          <select aria-label="Owner" value={ownerId} onChange={(event) => { setPage(1); setOwnerId(event.target.value); }}>
            <option value="">All owners</option>
            {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
          </select>
        ) : null}
      </form>
      {loading ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {error ? <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div> : null}
      {!loading && !error && result && result.items.length === 0 ? <div className="crm-card empty"><p className="b">No projects yet</p><p>Projects you add will be listed here.</p></div> : null}
      {!loading && !error && result && result.items.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <Sort label="Project code" column="projectCode" sort={sort} direction={direction} onSort={toggleSort} />
                <Sort label="Project name" column="name" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Account</th>
                <Sort label="Status" column="status" sort={sort} direction={direction} onSort={toggleSort} />
                <th>Owner</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((project) => (
                <tr key={project.id}>
                  <td className="b">{project.projectCode}</td>
                  <td>{project.name}</td>
                  <td>{project.accountName}</td>
                  <td>{project.status}{project.isActive ? '' : ' · inactive'}</td>
                  <td>{project.ownerName}</td>
                  <td><Link to={`/dashboard/projects/${project.id}`}>Open</Link></td>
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

import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { ListPager } from '../pipeline/ListPager';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { FormActions, FormSection } from '../../components/crm/FormSection';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';

type RoleOption = { code: string; name: string; isActive: boolean };

type UserRow = {
  id: string;
  name: string;
  email: string;
  roles: string[];
  is_active: boolean;
  team_id: string | null;
  manager_user_id: string | null;
};

type TeamRow = { id: string; name: string };

export function UserAdmin() {
  const { user: actor } = useAuth();
  const write = can(actor, 'users.write');
  const canRetire = can(actor, 'users.activate');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [error, setError] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [roleFilter, setRoleFilter] = useState('');
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<UserRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (roleFilter) params.set('role', roleFilter);
    if (q.trim()) params.set('q', q.trim());
    if (!showInactive) params.set('isActive', 'true');
    apiRequest(`/users?${params.toString()}`)
      .then((res) => {
        const items = res.data as UserRow[];
        setUsers(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load users'))
      .finally(() => setLoading(false));
    apiRequest('/roles')
      .then((res) => setRoleOptions(res.data as RoleOption[]))
      .catch(() => setRoleOptions([]));
  }, [page, roleFilter, showInactive, attempt, q]);

  const deactivate = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setNotice('');
    try {
      await apiRequest(`/users/${pending.id}/deactivate`, { method: 'POST', body: '{}' });
      setNoticeTone('ok');
      setNotice(`${pending.name} is inactive. The user record and audit history stay in place.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The user could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  const visible = users;

  return (
    <>
      <p className="crumbs">Administration</p>
      <div className="crm-head">
        <div>
          <h1>Users</h1>
          <p>Assign a built-in or custom role. Users are deactivated, not deleted.</p>
        </div>
        {write ? <Link className="btn btn-primary" to="/dashboard/users/new">New user</Link> : null}
      </div>
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      {error ? <ErrorState message={error} /> : null}
      <form className="crm-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setQ(draft); setAttempt((current) => current + 1); }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}>
          <input aria-label="Search users" value={draft} placeholder="Search by name or email" onChange={(event) => setDraft(event.target.value)} />
        </label>
        <button className="btn btn-outline" type="submit">Search</button>
      </form>
      <div className="crm-row">
        <label className="crm-field" style={{ maxWidth: 220 }}>
          <span>Directory</span>
          <select className="plain" value={showInactive ? 'all' : 'active'} onChange={(event) => { setShowInactive(event.target.value === 'all'); setPage(1); }}>
            <option value="active">Active users</option>
            <option value="all">Include inactive</option>
          </select>
        </label>
        <label className="crm-field" style={{ maxWidth: 260 }}>
          <span>Role</span>
          <select className="plain" value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setPage(1); }}>
            <option value="">All roles</option>
            {roleOptions.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}
          </select>
        </label>
      </div>
      {loading && users.length === 0 ? <LoadingState /> : null}
      {!loading && visible.length === 0 ? <EmptyState title="No users match this view" /> : null}
      {visible.length > 0 ? (
      <DataTable caption="Users">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Roles</th>
              <th>Status</th>
              <th className="col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((user) => (
              <tr key={user.id}>
                <td><Link to={`/dashboard/users/${user.id}`}>{user.name}</Link></td>
                <td>{user.email}</td>
                <td>{user.roles.map((role) => <span key={role} className="badge b-info role-badge">{role.replaceAll('_', ' ')}</span>)}</td>
                <td><StatusBadge value={user.is_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                <td className="col-actions">
                  <RowActions
                    viewTo={`/dashboard/users/${user.id}`}
                    editTo={write ? `/dashboard/users/${user.id}` : undefined}
                    onDeactivate={canRetire && user.is_active && user.id !== actor?.id ? () => setPending(user) : undefined}
                    deactivateTitle="Deactivate"
                  />
                </td>
              </tr>
            ))}
          </tbody>
      </DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      {pending ? (
        <ConfirmDialog title={`Deactivate ${pending.name}?`} confirmLabel="Deactivate user" busy={busy} onConfirm={deactivate} onCancel={() => { if (!busy) setPending(null); }}>
          <p>{pending.email} cannot sign in while inactive. Roles, team membership, and audit history stay on the record.</p>
          <p>Nothing is permanently deleted. An administrator can activate the user again from the user form.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

export function UserForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user: actor } = useAuth();
  const canRetire = can(actor, 'users.activate');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roles, setRoles] = useState<string[]>(['SALES_EXECUTIVE']);
  const [teamId, setTeamId] = useState('');
  const [managerUserId, setManagerUserId] = useState('');
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [managers, setManagers] = useState<UserRow[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  const [active, setActive] = useState(true);
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);

  useEffect(() => {
    apiRequest('/roles').then((res) => setRoleOptions(res.data as RoleOption[])).catch(() => setRoleOptions([]));
    collectPages<TeamRow>('/teams').then((rows) => setTeams(rows)).catch((err: unknown) => { setTeams([]); setError(err instanceof Error ? err.message : 'Teams could not be loaded'); });
    collectPages<UserRow>('/users').then((rows) => setManagers(rows)).catch((err: unknown) => { setManagers([]); setError(err instanceof Error ? err.message : 'Users could not be loaded'); });
    if (!id) return;
    apiRequest(`/users/${id}`).then((res) => {
      const user = res.data as UserRow;
      setName(user.name);
      setEmail(user.email);
      setRoles(user.roles);
      setTeamId(user.team_id ?? '');
      setManagerUserId(user.manager_user_id ?? '');
      setActive(user.is_active);
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load user'));
  }, [id]);

  const toggleRole = (code: string) => {
    setRoles((current) => current.includes(code) ? current.filter((role) => role !== code) : [...current, code]);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const body = {
      name,
      email,
      roleCodes: roles,
      teamId: teamId || null,
      managerUserId: managerUserId || null,
      ...(id ? { isActive: active } : { password })
    };
    try {
      if (id) await apiRequest(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await apiRequest('/users', { method: 'POST', body: JSON.stringify(body) });
      navigate('/dashboard/users');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async () => {
    if (!id || saving) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/users/${id}/${active ? 'deactivate' : 'activate'}`, { method: 'POST', body: '{}' });
      setActive((current) => !current);
      setConfirmStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status change failed');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!id) return;
    setError('');
    try {
      const res = await apiRequest(`/users/${id}/password-reset`, { method: 'POST', body: '{}' });
      const data = res.data as { token: string };
      setResetToken(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/users">Users</Link> / {id ? 'Edit' : 'New'}</p>
      <div className="crm-head"><div><h1>{id ? 'Edit user' : 'New user'}</h1><p>Choose one or more active roles. Fields marked * are required. Users are deactivated, not deleted.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="form-stack" onSubmit={save}>
        <FormSection title="Basic information" description="Name and email are required. A new user also needs a temporary password.">
          <div className="crm-grid g2">
            <label className="crm-field"><span>Full name<abbr className="req" title="Required">*</abbr></span><input value={name} placeholder="Enter the employee's full name" onChange={(event) => setName(event.target.value)} required /></label>
            <label className="crm-field"><span>Email address<abbr className="req" title="Required">*</abbr></span><input type="email" value={email} placeholder="e.g. name@company.com" onChange={(event) => setEmail(event.target.value)} required autoComplete="off" /></label>
            {!id ? <label className="crm-field"><span>Temporary password<abbr className="req" title="Required">*</abbr></span><input type="password" value={password} placeholder="Set a temporary password" onChange={(event) => setPassword(event.target.value)} required autoComplete="new-password" /></label> : null}
          </div>
        </FormSection>
        <FormSection title="Roles" description="Choose one or more active roles. An inactive role stays only when it is already assigned.">
          {roleOptions.filter((role) => role.isActive || roles.includes(role.code)).map((role) => (
            <label key={role.code} className="crm-field">
              <input type="checkbox" checked={roles.includes(role.code)} onChange={() => toggleRole(role.code)} disabled={!role.isActive} />
              {role.name}{role.isActive ? '' : ' (inactive)'}
            </label>
          ))}
        </FormSection>
        <FormSection title="Team and manager">
          <div className="crm-grid g2">
            <label className="crm-field">Team
              <select value={teamId} onChange={(event) => setTeamId(event.target.value)}>
                <option value="">No team</option>
                {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </label>
            <label className="crm-field">Manager
              <select value={managerUserId} onChange={(event) => setManagerUserId(event.target.value)}>
                <option value="">No manager</option>
                {managers.filter((manager) => manager.id !== id).map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
              </select>
            </label>
          </div>
        </FormSection>
        <FormActions>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save user'}</Button>
          <Link className="btn btn-outline" to="/dashboard/users">Cancel</Link>
          {id && canRetire && id !== actor?.id ? <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirmStatus(true)}>{active ? 'Deactivate' : 'Activate'}</Button> : null}
          {id && <Button type="button" variant="outline" onClick={reset}>Start password reset</Button>}
        </FormActions>
      </form>
      {resetToken && <p className="mt-4 text-sm break-all" role="status">One-time reset token: {resetToken}</p>}
      {confirmStatus ? (
        <ConfirmDialog
          title={active ? `Deactivate ${name || 'this user'}?` : `Activate ${name || 'this user'}?`}
          confirmLabel={active ? 'Deactivate user' : 'Activate user'}
          busy={saving}
          onConfirm={changeStatus}
          onCancel={() => { if (!saving) setConfirmStatus(false); }}
        >
          <p>{active ? 'The user cannot sign in while inactive. The record, roles, and audit history stay in place.' : 'The user will be able to sign in again. Existing roles are unchanged.'}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

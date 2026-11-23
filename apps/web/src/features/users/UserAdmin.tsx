import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { ListPager } from '../pipeline/ListPager';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField } from '../../components/forms/InputField';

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
  const [users, setUsers] = useState<UserRow[]>([]);
  const [error, setError] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [roleFilter, setRoleFilter] = useState('');
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (roleFilter) params.set('role', roleFilter);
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
  }, [page, roleFilter, showInactive]);

  const visible = users;

  return (
    <section className="crm-card">
      <div className="crm-head">
        <div>
          <h1>Users</h1>
          <p>Assign a built-in or custom role. Built-in roles stay available.</p>
        </div>
        <Link className="btn btn-primary" to="/dashboard/users/new">New user</Link>
      </div>
      {error && <div role="alert" className="mb-4 text-sm text-danger">{error}</div>}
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
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Roles</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((user) => (
              <tr key={user.id}>
                <td><Link to={`/dashboard/users/${user.id}`}>{user.name}</Link></td>
                <td>{user.email}</td>
                <td>{user.roles.map((role) => <span key={role} className="badge b-info role-badge">{role.replaceAll('_', ' ')}</span>)}</td>
                <td><span className={`badge ${user.is_active ? 'b-ok' : 'b-warn'}`}>{user.is_active ? 'Active' : 'Inactive'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading && users.length === 0 ? <div className="crm-skel" aria-busy="true" /> : null}
      {visible.length === 0 && !loading && <p className="empty">No users match this view.</p>}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </section>
  );
}

export function UserForm() {
  const { id } = useParams();
  const navigate = useNavigate();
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
    }
  };

  const deactivate = async () => {
    if (!id) return;
    setError('');
    try {
      await apiRequest(`/users/${id}/${active ? 'deactivate' : 'activate'}`, { method: 'POST', body: '{}' });
      setActive((current) => !current);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status change failed');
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
    <Card title={id ? 'Edit user' : 'New user'} subtitle="Choose one or more active roles">
      {error && <div role="alert" className="mb-4 text-sm text-danger">{error}</div>}
      <form onSubmit={save} className="space-y-4 max-w-xl">
        <InputField label="Full name" value={name} placeholder="Enter the employee's full name" onChange={(event) => setName(event.target.value)} required />
        <InputField label="Email address" type="email" value={email} placeholder="e.g. name@company.com" onChange={(event) => setEmail(event.target.value)} required autoComplete="off" />
        {!id && <InputField label="Temporary password" type="password" value={password} placeholder="Set a temporary password" onChange={(event) => setPassword(event.target.value)} required autoComplete="new-password" />}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-brand">Roles</legend>
          {roleOptions.filter((role) => role.isActive || roles.includes(role.code)).map((role) => (
            <label key={role.code} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={roles.includes(role.code)} onChange={() => toggleRole(role.code)} disabled={!role.isActive} />
              {role.name}{role.isActive ? '' : ' (inactive)'}
            </label>
          ))}
        </fieldset>
        <label className="block text-sm font-semibold text-brand">Team
          <select className="field" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
            <option value="">No team</option>
            {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-brand">Manager
          <select className="field" value={managerUserId} onChange={(event) => setManagerUserId(event.target.value)}>
            <option value="">No manager</option>
            {managers.filter((manager) => manager.id !== id).map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Save user</Button>
          {id && <Button type="button" variant="secondary" onClick={deactivate}>{active ? 'Deactivate' : 'Activate'}</Button>}
          {id && <Button type="button" variant="outline" onClick={reset}>Start password reset</Button>}
        </div>
      </form>
      {resetToken && <p className="mt-4 text-sm break-all" role="status">One-time reset token: {resetToken}</p>}
    </Card>
  );
}

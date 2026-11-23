import { FormEvent, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { ListPager } from '../pipeline/ListPager';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Button } from '../../components/ui/Button';
import { InputField } from '../../components/forms/InputField';

type TeamRow = {
  id: string;
  name: string;
  manager_name: string | null;
  is_active: boolean;
  member_ids: string[];
};

type UserRow = { id: string; name: string; roles: string[]; is_active: boolean };

export function TeamAdmin() {
  const { user } = useAuth();
  const manage = can(user, 'teams.manage');
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [name, setName] = useState('');
  const [managerUserId, setManagerUserId] = useState('');
  const [error, setError] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (!showInactive) params.set('isActive', 'true');
    apiRequest(`/teams?${params.toString()}`)
      .then((res) => {
        const items = res.data as TeamRow[];
        setTeams(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load teams'))
      .finally(() => setLoading(false));
    if (manage) {
      collectPages<UserRow>('/users?isActive=true')
        .then((rows) => setUsers(rows))
        .catch((err: unknown) => { setUsers([]); setError(err instanceof Error ? err.message : 'Users could not be loaded'); });
    }
  };

  useEffect(load, [manage, page, showInactive]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      await apiRequest('/teams', { method: 'POST', body: JSON.stringify({ name, managerUserId }) });
      setName('');
      setManagerUserId('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Team was not created');
    }
  };

  const managers = users.filter((person) => person.is_active && (person.roles.includes('ADMIN') || person.roles.includes('SALES_MANAGER')));
  const visible = teams.filter((team) => showInactive || team.is_active);

  return (
    <div className="crm-grid g2">
      {manage && (
        <form className="crm-card" onSubmit={create}>
          <h3>Create a team</h3>
          <p className="muted">Each person can belong to one team, and each team has one manager.</p>
          {error && <div role="alert" className="text-sm text-danger">{error}</div>}
          <InputField label="Team name" value={name} placeholder="e.g. West sales" onChange={(event) => setName(event.target.value)} required />
          <label className="crm-field">Manager
            <select className="plain" value={managerUserId} onChange={(event) => setManagerUserId(event.target.value)} required>
              <option value="">Select a manager</option>
              {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
            </select>
          </label>
          <Button type="submit">Create team</Button>
        </form>
      )}
      <section className="crm-card">
        <div className="crm-head">
          <h3>Teams</h3>
          <select className="plain" value={showInactive ? 'all' : 'active'} onChange={(event) => { setShowInactive(event.target.value === 'all'); setPage(1); }} aria-label="Team status">
            <option value="active">Active teams</option>
            <option value="all">Include inactive</option>
          </select>
        </div>
        {!manage && error && <div role="alert" className="text-sm text-danger">{error}</div>}
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr><th>Team</th><th>Manager</th><th>Members</th><th>Status</th></tr>
            </thead>
            <tbody>
              {visible.map((team) => (
                <tr key={team.id}>
                  <td>{team.name}</td>
                  <td>{team.manager_name || 'No manager'}</td>
                  <td>{team.member_ids.length}</td>
                  <td><span className={`badge ${team.is_active ? 'b-ok' : 'b-warn'}`}>{team.is_active ? 'Active' : 'Inactive'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && teams.length === 0 ? <div className="crm-skel" aria-busy="true" /> : null}
        {visible.length === 0 && !loading && <p className="empty">No teams in this view.</p>}
        <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      </section>
    </div>
  );
}

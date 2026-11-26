import { FormEvent, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { ListPager } from '../pipeline/ListPager';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { Button } from '../../components/ui/Button';

type TeamRow = {
  id: string;
  name: string;
  manager_user_id: string | null;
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
  const [pending, setPending] = useState<TeamRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<TeamRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editManager, setEditManager] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (q.trim()) params.set('q', q.trim());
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

  useEffect(load, [manage, page, showInactive, q]);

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

  const retire = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await apiRequest(`/teams/${pending.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: false }) });
      setNoticeTone('ok');
      setNotice(`${pending.name} is inactive. Members stay assigned, and the team is not deleted.`);
      setPending(null);
      load();
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The team could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  const managers = users.filter((person) => person.is_active && (person.roles.includes('ADMIN') || person.roles.includes('SALES_MANAGER')));
  const visible = teams.filter((team) => showInactive || team.is_active);

  const startEdit = (team: TeamRow) => {
    setEditing(team);
    setEditName(team.name);
    setEditManager(team.manager_user_id ?? '');
    setError('');
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/teams/${editing.id}`, { method: 'PATCH', body: JSON.stringify({ name: editName, managerUserId: editManager }) });
      setNoticeTone('ok');
      setNotice(`${editName.trim()} was updated. Members stay on this team.`);
      setEditing(null);
      load();
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The team could not be updated');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <>
    <p className="crumbs">Administration</p>
    <div className="crm-head"><div><h1>Teams</h1><p>Each person can belong to one team, and each team has one manager. Inactive teams stay in this directory when you include them.</p></div></div>
    {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
    <div className="crm-grid g2">
      {manage && (
        <form className="crm-card" onSubmit={create}>
          <h3>Create a team</h3>
          <p className="muted">Each person can belong to one team, and each team has one manager.</p>
          {error && <div role="alert" className="text-sm text-danger">{error}</div>}
          <label className="crm-field"><span>Team name<abbr className="req" title="Required">*</abbr></span>
            <input value={name} placeholder="e.g. West sales" onChange={(event) => setName(event.target.value)} required />
          </label>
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
        {editing && manage ? (
          <form onSubmit={saveEdit} style={{ marginBottom: 12 }}>
            <h3>Edit {editing.name}</h3>
            <p className="small muted">The team stays in place. Members are not removed.</p>
            <label className="crm-field"><span>Team name<abbr className="req" title="Required">*</abbr></span>
              <input value={editName} placeholder="e.g. West sales" onChange={(event) => setEditName(event.target.value)} required />
            </label>
            <label className="crm-field"><span>Manager<abbr className="req" title="Required">*</abbr></span>
              <select value={editManager} onChange={(event) => setEditManager(event.target.value)} required>
                <option value="">Select a manager</option>
                {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
                {editManager && !managers.some((manager) => manager.id === editManager) ? <option value={editManager}>{editing.manager_name || 'Current manager'}</option> : null}
              </select>
            </label>
            <div className="crm-row">
              <button className="btn btn-primary" type="submit" disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save team'}</button>
              <button className="btn btn-outline" type="button" disabled={savingEdit} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        ) : null}
        <form className="crm-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setQ(draft); }}>
          <label className="crm-search" style={{ maxWidth: 'none' }}>
            <input aria-label="Search teams" value={draft} placeholder="Search by team name" onChange={(event) => setDraft(event.target.value)} />
          </label>
          <button className="btn btn-outline" type="submit">Search</button>
        </form>
        {loading && teams.length === 0 ? <div className="crm-skel" aria-busy="true" /> : null}
        {!loading && visible.length === 0 ? <EmptyState title="No teams in this view" /> : null}
        {visible.length > 0 ? (
        <DataTable caption="Teams">
            <thead>
              <tr><th>Team</th><th>Manager</th><th>Members</th><th>Status</th><th className="col-actions">Actions</th></tr>
            </thead>
            <tbody>
              {visible.map((team) => (
                <tr key={team.id}>
                  <td>{team.name}</td>
                  <td>{team.manager_name || 'No manager'}</td>
                  <td>{team.member_ids.length}</td>
                  <td><StatusBadge value={team.is_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                  <td className="col-actions">
                    <RowActions
                      onEdit={manage ? () => startEdit(team) : undefined}
                      onDeactivate={manage && team.is_active ? () => setPending(team) : undefined}
                      deactivateTitle="Deactivate"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
        </DataTable>
        ) : null}
        <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      </section>
    </div>
    {pending ? (
      <ConfirmDialog title={`Deactivate ${pending.name}?`} confirmLabel="Deactivate team" busy={busy} onConfirm={retire} onCancel={() => { if (!busy) setPending(null); }}>
        <p>Members stay on this team. The team is hidden from the active list and is not deleted.</p>
      </ConfirmDialog>
    ) : null}
  </>
  );
}

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Info, Plus, Search } from 'lucide-react';
import { apiRequest } from '../../services/api';

type Grant = { code: string; scope: string };
type RoleUser = { id: string; name: string; email: string };
type RoleRow = {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  permissions: Grant[];
  users?: RoleUser[];
};
type Definition = { code: string; actionLabel: string; scopes: string[]; limit: string };
type ModuleGroup = { module: string; moduleLabel: string; limit: string; permissions: Definition[] };
type SectionKey = 'sales' | 'operations' | 'service' | 'insights' | 'administration';
type Section = { key: SectionKey; label: string };

const SECTIONS: Section[] = [
  { key: 'sales', label: 'Sales' },
  { key: 'operations', label: 'Project Operations' },
  { key: 'service', label: 'Service' },
  { key: 'insights', label: 'Insights' },
  { key: 'administration', label: 'Administration' }
];

const MODULE_SECTION: Record<string, SectionKey> = {
  accounts: 'sales',
  contacts: 'sales',
  enquiries: 'sales',
  opportunities: 'sales',
  quotations: 'sales',
  activities: 'sales',
  product_interest: 'sales',
  competitor_intel: 'sales',
  projects: 'operations',
  tasks: 'operations',
  visits: 'operations',
  complaints: 'service',
  reports: 'insights',
  notifications: 'insights',
  products: 'administration',
  masters: 'administration',
  users: 'administration',
  roles: 'administration',
  teams: 'administration',
  audit: 'administration',
  profile: 'administration',
  password: 'administration'
};

const STATIC_MODULES: Partial<Record<SectionKey, Array<{ module: string; moduleLabel: string; note: string }>>> = {
  insights: [{ module: 'dashboard', moduleLabel: 'Dashboard', note: 'Available to every signed-in user' }],
  administration: [{ module: 'organization_settings', moduleLabel: 'Organization Settings', note: 'Managed with Masters permissions' }]
};

const SCOPE_HELP = [
  ['ALL', 'All authorized organization records'],
  ['TEAM', 'Team records'],
  ['OWN', 'Records owned by the user'],
  ['ASSIGNED', 'Records assigned to the user'],
  ['LINKED', 'Records accessible through authorized relationships'],
  ['NONE', 'No access']
];

function preferredScope(scopes: string[]): string {
  return ['TEAM', 'OWN', 'ASSIGNED', 'LINKED', 'ALL'].find((scope) => scopes.includes(scope)) ?? 'NONE';
}

function grantsToMap(grants: Grant[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const grant of grants) if (grant.scope !== 'NONE') map[grant.code] = grant.scope;
  return map;
}

function shortAction(label: string): string {
  if (label === 'Create and edit') return 'Create/Edit';
  if (label === 'View own') return 'View';
  return label;
}

function enabledPermissions(group: ModuleGroup, grants: Record<string, string>): Definition[] {
  return group.permissions.filter((permission) => (grants[permission.code] ?? 'NONE') !== 'NONE');
}

function moduleSummary(group: ModuleGroup, grants: Record<string, string>): string {
  const enabled = enabledPermissions(group, grants);
  if (enabled.length === 0) return 'No access';
  if (enabled.length === group.permissions.length && group.permissions.length > 2) return 'Full configured access';
  const labels = enabled.map((permission) => shortAction(permission.actionLabel));
  const view = labels.includes('View');
  const rest = labels.filter((label) => label !== 'View');
  if (labels.length === 1) return view ? 'View only' : labels[0];
  if (view && rest.length > 0) return `View + ${rest.join(' + ')}`;
  return labels.join(' + ');
}

function ScopeHelp() {
  return (
    <div className="rp-info">
      <button className="rp-info-trigger" type="button" aria-describedby="rp-scope-help">
        <Info size={14} aria-hidden="true" /> Data access scopes
      </button>
      <div className="rp-info-pop" id="rp-scope-help" role="tooltip">
        {SCOPE_HELP.map(([scope, description]) => (
          <div key={scope} className="rp-info-line"><strong>{scope}</strong><span>{description}</span></div>
        ))}
      </div>
    </div>
  );
}

export function RolesPage() {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [modules, setModules] = useState<ModuleGroup[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [grants, setGrants] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const [users, setUsers] = useState<RoleUser[]>([]);
  const [meta, setMeta] = useState<RoleRow | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [copyFrom, setCopyFrom] = useState('');
  const [openModules, setOpenModules] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'details'>('list');
  const skipDirty = useRef(false);

  const snapshot = () => JSON.stringify({ name, description, grants });
  const dirty = saved !== '' && saved !== snapshot();

  useEffect(() => {
    Promise.all([apiRequest('/roles'), apiRequest('/roles/registry')])
      .then(([roleRes, registryRes]) => {
        const registry = registryRes.data as { modules: ModuleGroup[] };
        setRoles(roleRes.data as RoleRow[]);
        setModules(registry.modules);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Roles could not be loaded'))
      .finally(() => setLoading(false));
  }, []);

  const loadRoles = async () => {
    const res = await apiRequest('/roles');
    setRoles(res.data as RoleRow[]);
  };

  const applyRole = (role: RoleRow) => {
    const next = grantsToMap(role.permissions);
    setCreating(false);
    setStep(1);
    setSelectedId(role.id);
    setName(role.name);
    setDescription(role.description ?? '');
    setGrants(next);
    setUsers(role.users ?? []);
    setMeta(role);
    setCopyFrom('');
    setOpenModules([]);
    setSaved(JSON.stringify({ name: role.name, description: role.description ?? '', grants: next }));
    setConfirmStatus(false);
  };

  const openRole = async (id: string) => {
    if (dirty && !skipDirty.current) {
      setPendingId(id);
      return;
    }
    skipDirty.current = false;
    setNotice('');
    setError('');
    try {
      const res = await apiRequest(`/roles/${id}`);
      applyRole(res.data as RoleRow);
      setMobileView('details');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The role could not be loaded');
    }
  };

  const startNew = () => {
    if (dirty && !skipDirty.current) {
      setPendingId('new');
      return;
    }
    skipDirty.current = false;
    setCreating(true);
    setStep(1);
    setSelectedId('');
    setName('');
    setDescription('');
    setGrants({});
    setUsers([]);
    setMeta(null);
    setCopyFrom('');
    setOpenModules([]);
    setSaved(JSON.stringify({ name: '', description: '', grants: {} }));
    setNotice('');
    setError('');
    setMobileView('details');
  };

  const visible = roles.filter((role) => {
    const matchesStatus = status === 'all' || (status === 'active' ? role.isActive : !role.isActive);
    return matchesStatus && role.name.toLowerCase().includes(search.trim().toLowerCase());
  });
  const builtIn = visible.filter((role) => role.isSystem);
  const custom = visible.filter((role) => !role.isSystem);

  const chosen = useMemo(
    () => Object.entries(grants).filter(([, scope]) => scope && scope !== 'NONE').map(([code, scope]) => ({ code, scope })),
    [grants]
  );
  const locked = Boolean(meta?.isSystem);
  const totalModules = modules.length;

  const setScope = (code: string, scope: string) => {
    setGrants((current) => {
      const next = { ...current };
      if (!scope || scope === 'NONE') delete next[code];
      else next[code] = scope;
      return next;
    });
  };

  const fillModule = (group: ModuleGroup, enabled: boolean) => {
    setGrants((current) => {
      const next = { ...current };
      for (const permission of group.permissions) {
        if (enabled) next[permission.code] = preferredScope(permission.scopes);
        else delete next[permission.code];
      }
      return next;
    });
  };

  const copyPermissions = (id: string) => {
    setCopyFrom(id);
    const source = roles.find((role) => role.id === id);
    if (source) setGrants(grantsToMap(source.permissions));
  };

  const toggleModule = (module: string) => {
    setOpenModules((current) => (current.includes(module) ? current.filter((item) => item !== module) : [...current, module]));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setNotice('');
    setError('');
    setSaving(true);
    const body = { name, description: description.trim() || null, permissions: chosen };
    try {
      const res = creating
        ? await apiRequest('/roles', { method: 'POST', body: JSON.stringify(body) })
        : await apiRequest(`/roles/${selectedId}`, { method: 'PUT', body: JSON.stringify(body) });
      const savedRole = res.data as RoleRow;
      await loadRoles();
      applyRole(savedRole);
      setNotice('Role saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The role could not be saved');
    } finally {
      setSaving(false);
    }
  };

  const changeActive = async (isActive: boolean) => {
    if (!selectedId) return;
    setNotice('');
    setError('');
    try {
      const res = await apiRequest(`/roles/${selectedId}/active`, { method: 'POST', body: JSON.stringify({ isActive }) });
      const savedRole = res.data as RoleRow;
      await loadRoles();
      applyRole(savedRole);
      setNotice(isActive ? 'Role activated.' : 'Role deactivated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The role status could not be changed');
    }
  };

  const resetEditor = () => {
    const next = pendingId;
    skipDirty.current = true;
    setPendingId(null);
    if (next === 'new') startNew();
    else if (next) void openRole(next);
  };

  const renderRoleItem = (role: RoleRow) => {
    const isSelected = role.id === selectedId && !creating;
    return (
      <button
        key={role.id}
        type="button"
        className={`rp-role-item${isSelected ? ' is-selected' : ''}`}
        aria-current={isSelected ? 'true' : undefined}
        onClick={() => void openRole(role.id)}
      >
        <span className="rp-role-name">{role.name}</span>
        <span className="rp-role-meta">
          <span className={`badge ${role.isSystem ? 'b-info' : 'b-grey'}`}>{role.isSystem ? 'System' : 'Custom'}</span>
          {!role.isActive && <span className="badge b-warn">Inactive</span>}
        </span>
        {isSelected && <Check size={15} className="rp-role-check" aria-hidden="true" />}
      </button>
    );
  };

  const renderModule = (group: ModuleGroup) => {
    const enabled = enabledPermissions(group, grants);
    const open = openModules.includes(group.module);
    return (
      <div key={group.module} className={`rp-module${open ? ' is-open' : ''}`}>
        <button type="button" className="rp-module-head" aria-expanded={open} onClick={() => toggleModule(group.module)}>
          {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          <span className="rp-module-name">{group.moduleLabel}</span>
          <span className="rp-module-summary">{moduleSummary(group, grants)}</span>
          <span className="rp-module-count">{enabled.length}/{group.permissions.length}</span>
        </button>
        {open && (
          <div className="rp-module-body">
            {!locked && (enabled.length > 0 || enabled.length < group.permissions.length) && (
              <div className="rp-module-actions">
                {enabled.length < group.permissions.length && <button type="button" className="btn btn-sm" onClick={() => fillModule(group, true)}>Select all</button>}
                {enabled.length > 0 && <button type="button" className="btn btn-sm" onClick={() => fillModule(group, false)}>Clear all</button>}
              </div>
            )}
            {group.permissions.map((permission) => {
              const scope = grants[permission.code] ?? 'NONE';
              const active = scope !== 'NONE';
              return (
                <div key={permission.code} className="rp-permission">
                  <label className="rp-permission-toggle">
                    <input
                      type="checkbox"
                      checked={active}
                      disabled={locked}
                      onChange={(event) => setScope(permission.code, event.target.checked ? preferredScope(permission.scopes) : 'NONE')}
                    />
                    <span>{permission.actionLabel}</span>
                  </label>
                  {active && (
                    <label className="rp-scope">
                      <span>Data access</span>
                      <select
                        className="plain"
                        value={scope}
                        disabled={locked}
                        aria-label={`Data access for ${permission.actionLabel} on ${group.moduleLabel}`}
                        onChange={(event) => setScope(permission.code, event.target.value)}
                      >
                        {permission.scopes.filter((item) => item !== 'NONE').map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSections = () => (
    <div className="rp-sections">
      {SECTIONS.map((section) => {
        const sectionModules = modules.filter((group) => MODULE_SECTION[group.module] === section.key);
        const staticItems = STATIC_MODULES[section.key] ?? [];
        if (sectionModules.length === 0 && staticItems.length === 0) return null;
        const sectionEnabled = sectionModules.reduce((sum, group) => sum + enabledPermissions(group, grants).length, 0);
        return (
          <section key={section.key} className="rp-section">
            <div className="rp-section-head">
              <h3>{section.label}</h3>
              {sectionModules.length > 0 && <span className="small muted">{sectionEnabled} permission{sectionEnabled === 1 ? '' : 's'}</span>}
            </div>
            <div className="rp-module-list">
              {sectionModules.map(renderModule)}
              {staticItems.map((item) => (
                <div key={item.module} className="rp-module rp-module-static">
                  <div className="rp-module-head">
                    <span className="rp-static-dot" aria-hidden="true" />
                    <span className="rp-module-name">{item.moduleLabel}</span>
                    <span className="rp-module-summary">{item.note}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  const enabledModules = modules
    .map((group) => ({ group, enabled: enabledPermissions(group, grants) }))
    .filter((item) => item.enabled.length > 0);
  const scopeCounts = chosen.reduce<Record<string, number>>((counts, grant) => {
    counts[grant.scope] = (counts[grant.scope] ?? 0) + 1;
    return counts;
  }, {});

  const renderBasicInfo = () => (
    <section className="rp-card">
      <h2 className="rp-card-title">Basic information</h2>
      <div className="rp-fields">
        <label className="crm-field">
          <span>Role name</span>
          <input className="plain" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={100} disabled={locked} placeholder="e.g. Regional Coordinator" />
        </label>
        <label className="crm-field">
          <span>Description <span className="rp-optional">optional</span></span>
          <textarea className="plain" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} disabled={locked} rows={2} placeholder="What this role is for" />
        </label>
        <label className="crm-field">
          <span>Copy permissions from <span className="rp-optional">optional</span></span>
          <select className="plain" value={copyFrom} disabled={locked} onChange={(event) => copyPermissions(event.target.value)}>
            <option value="">No source role</option>
            {roles.filter((role) => role.isActive && role.id !== selectedId).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </select>
        </label>
        {meta && (
          <div className="crm-field">
            <span>Status</span>
            <div className="rp-status-line">
              <span className={`badge ${meta.isActive ? 'b-ok' : 'b-warn'}`}>{meta.isActive ? 'Active' : 'Inactive'}</span>
              {!locked && <button type="button" className="btn btn-sm" onClick={() => setConfirmStatus(true)}>{meta.isActive ? 'Deactivate' : 'Activate'}</button>}
            </div>
          </div>
        )}
      </div>
      {locked && <p className="rp-note">Built-in roles are read-only. Their permissions and status are managed by the system.</p>}
    </section>
  );

  const renderReview = () => (
    <section className="rp-card">
      <h2 className="rp-card-title">Review</h2>
      <dl className="rp-review">
        <div><dt>Role name</dt><dd>{name || '—'}</dd></div>
        <div><dt>Description</dt><dd>{description.trim() || '—'}</dd></div>
        <div><dt>Enabled modules</dt><dd>{enabledModules.length === 0 ? 'None' : enabledModules.map((item) => item.group.moduleLabel).join(', ')}</dd></div>
        <div><dt>Permission count</dt><dd>{chosen.length} permission{chosen.length === 1 ? '' : 's'}</dd></div>
        <div><dt>Configured data scopes</dt><dd>{chosen.length === 0 ? 'None' : Object.entries(scopeCounts).map(([scope, count]) => `${scope} (${count})`).join(' · ')}</dd></div>
      </dl>
      {enabledModules.length > 0 && (
        <div className="rp-review-modules">
          {enabledModules.map(({ group, enabled }) => (
            <div key={group.module} className="rp-review-row">
              <span className="b">{group.moduleLabel}</span>
              <span className="muted">{enabled.map((permission) => shortAction(permission.actionLabel)).join(' · ')}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const editor = creating || selectedId;

  return (
    <section className="crm-card rp-page">
      <div className="crm-head rp-page-head">
        <div>
          <h1>Role Management</h1>
          <p>Manage custom roles using the permissions and data scopes the API already enforces.</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={startNew}><Plus size={16} aria-hidden="true" /> New role</button>
      </div>
      {notice && <p role="status" className="rp-message rp-message-ok">{notice}</p>}
      {error && <div role="alert" className="rp-message rp-message-error">{error}</div>}
      {loading ? (
        <div className="rp-loading" aria-busy="true">
          <div className="crm-card crm-skel" />
          <div className="crm-card crm-skel" />
        </div>
      ) : (
        <div className={`rp-workspace${mobileView === 'details' ? ' rp-show-details' : ''}`}>
          <aside className="rp-panel rp-panel-roles" aria-label="Roles">
            <div className="rp-search">
              <Search size={15} aria-hidden="true" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search roles" aria-label="Search roles" />
            </div>
            <label className="crm-field rp-filter">
              <span>Status</span>
              <select className="plain" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="all">All</option>
              </select>
            </label>
            <div className="rp-role-groups">
              {builtIn.length > 0 && (
                <div className="rp-role-group">
                  <div className="rp-group-label">Built-in <span className="muted">{builtIn.length}</span></div>
                  {builtIn.map(renderRoleItem)}
                </div>
              )}
              {custom.length > 0 && (
                <div className="rp-role-group">
                  <div className="rp-group-label">Custom <span className="muted">{custom.length}</span></div>
                  {custom.map(renderRoleItem)}
                </div>
              )}
              {visible.length === 0 && <p className="empty">No roles match this view.</p>}
            </div>
          </aside>

          <div className="rp-panel rp-panel-detail">
            {!editor ? (
              <div className="empty rp-empty-detail">Select a role to view its permissions, or create a new role.</div>
            ) : (
              <form onSubmit={save} className="rp-editor">
                <div className="rp-editor-head">
                  <button className="rp-back" type="button" onClick={() => setMobileView('list')}><ArrowLeft size={16} aria-hidden="true" /> Roles</button>
                  <div className="rp-editor-title">
                    <h2>{creating ? 'New role' : meta?.name}</h2>
                    <div className="rp-badges">
                      {meta ? <span className={`badge ${meta.isSystem ? 'b-info' : 'b-grey'}`}>{meta.isSystem ? 'System role' : 'Custom role'}</span> : <span className="badge b-info">New custom role</span>}
                      {meta && <span className={`badge ${meta.isActive ? 'b-ok' : 'b-warn'}`}>{meta.isActive ? 'Active' : 'Inactive'}</span>}
                    </div>
                  </div>
                </div>

                {creating && (
                  <div className="rp-steps" role="group" aria-label="New role steps">
                    {([1, 2, 3] as const).map((value) => (
                      <button key={value} type="button" className={`rp-step${step === value ? ' is-current' : ''}`} aria-current={step === value ? 'step' : undefined} onClick={() => setStep(value)}>
                        <span className="rp-step-number">{value}</span>
                        {['Details', 'Permissions', 'Review'][value - 1]}
                      </button>
                    ))}
                  </div>
                )}

                {!creating || step === 1 ? renderBasicInfo() : null}
                {!creating || step === 2 ? (
                  <section className="rp-card">
                    <div className="rp-card-head">
                      <div>
                        <h2 className="rp-card-title">Permissions</h2>
                        <p className="small muted">Choose only the actions this role needs. Data access is set for each enabled action.</p>
                      </div>
                      <ScopeHelp />
                    </div>
                    {totalModules === 0 ? <p className="empty">The permission registry is not available.</p> : renderSections()}
                  </section>
                ) : null}
                {creating && step === 3 ? renderReview() : null}

                {meta && !creating && (
                  <section className="rp-card">
                    <h2 className="rp-card-title">Assigned users <span className="muted">({users.length})</span></h2>
                    {users.length === 0 ? <p className="small muted">No users are assigned to this role.</p> : (
                      <div className="rp-users">
                        {users.map((person) => <span key={person.id} className="rp-user">{person.name}<span className="muted"> · {person.email}</span></span>)}
                      </div>
                    )}
                  </section>
                )}

                <div className="rp-footer">
                  {!locked && (
                    <>
                      <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving...' : creating ? 'Create role' : 'Save changes'}</button>
                      <button className="btn" type="button" onClick={() => { if (creating) startNew(); else if (selectedId) void openRole(selectedId); }}>Cancel</button>
                      {creating && step < 3 && <button className="btn" type="button" onClick={() => setStep((current) => (current + 1) as 2 | 3)}>Next: {step === 1 ? 'Permissions' : 'Review'}</button>}
                      {creating && step > 1 && <button className="btn" type="button" onClick={() => setStep((current) => (current - 1) as 1 | 2)}>Back</button>}
                    </>
                  )}
                  {locked && <span className="small muted">Read-only system role</span>}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {pendingId && (
        <div className="rp-overlay">
          <div className="rp-dialog" role="dialog" aria-modal="true" aria-labelledby="rp-discard-title">
            <h2 id="rp-discard-title">Discard unsaved changes?</h2>
            <p className="small muted">The role has changes that have not been saved.</p>
            <div className="rp-dialog-actions">
              <button className="btn btn-primary" type="button" autoFocus onClick={resetEditor}>Discard</button>
              <button className="btn" type="button" onClick={() => setPendingId(null)}>Keep editing</button>
            </div>
          </div>
        </div>
      )}
      {confirmStatus && meta && (
        <div className="rp-overlay">
          <div className="rp-dialog" role="dialog" aria-modal="true" aria-labelledby="rp-status-title">
            <h2 id="rp-status-title">{meta.isActive ? 'Deactivate this role?' : 'Activate this role?'}</h2>
            <p className="small muted">{meta.isActive ? 'Users must be moved to another role first. The role is kept and can be activated again.' : 'The role can be assigned again after it is activated.'}</p>
            <div className="rp-dialog-actions">
              <button className="btn btn-primary" type="button" autoFocus onClick={() => { setConfirmStatus(false); void changeActive(!meta.isActive); }}>{meta.isActive ? 'Deactivate' : 'Activate'}</button>
              <button className="btn" type="button" onClick={() => setConfirmStatus(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

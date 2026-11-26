import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useAuth } from '../../hooks/useAuth';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { SearchSelect } from '../../components/forms/SearchSelect';
import { AccountChoice, ContactChoice, EMPTY_PROJECT, OwnerChoice, Project, ProjectMatch } from './types';

type Fields = typeof EMPTY_PROJECT;

function fromProject(project: Project): Fields {
  return {
    name: project.name,
    accountId: project.accountId,
    accountLabel: `${project.accountCode} · ${project.accountName}`,
    primaryContactId: project.primaryContactId ?? '',
    contactLabel: project.contactName ?? '',
    projectType: project.projectType ?? '',
    description: project.description ?? '',
    siteAddress: project.siteAddress ?? '',
    city: project.city ?? '',
    state: project.state ?? '',
    postalCode: project.postalCode ?? '',
    countryCode: project.countryCode ?? '',
    ownerUserId: project.ownerUserId,
    startDate: project.startDate ?? '',
    expectedEndDate: project.expectedEndDate ?? '',
    actualEndDate: project.actualEndDate ?? ''
  };
}

export function ProjectForm() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [fields, setFields] = useState<Fields>({ ...EMPTY_PROJECT, accountId: search.get('accountId') ?? '' });
  const [owners, setOwners] = useState<OwnerChoice[]>([]);
  const [accounts, setAccounts] = useState<AccountChoice[]>([]);
  const [accountNote, setAccountNote] = useState('');
  const [accountStatus, setAccountStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [contacts, setContacts] = useState<ContactChoice[]>([]);
  const [contactStatus, setContactStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<ProjectMatch[] | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const unsaved = useUnsavedChanges();
  const [status, setStatus] = useState('PLANNED');

  useEffect(() => {
    apiRequest('/projects/owners')
      .then((res) => setOwners(res.data as OwnerChoice[]))
      .catch(() => setOwners([]));
  }, []);

  useEffect(() => {
    const preset = search.get('accountId');
    if (!preset || id) return;
    apiRequest(`/accounts/${preset}`)
      .then((res) => {
        const account = res.data as { id: string; accountCode: string; displayName: string };
        setFields((current) => ({ ...current, accountId: account.id, accountLabel: `${account.accountCode} · ${account.displayName}` }));
      })
      .catch(() => undefined);
  }, [id, search]);

  useEffect(() => {
    if (!id) return;
    apiRequest(`/projects/${id}`)
      .then((res) => {
        const project = res.data as Project;
        setFields(fromProject(project));
        setStatus(project.status);
      })
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Project could not be loaded'))
      .finally(() => setLoading(false));
  }, [id]);

  const searchAccounts = (term: string) => {
    setAccountStatus('loading');
    const params = new URLSearchParams({ page: '1', pageSize: '20', isActive: 'true', sort: 'displayName', direction: 'asc' });
    if (term.trim()) params.set('q', term.trim());
    apiRequest(`/accounts?${params.toString()}`)
      .then((res) => {
        const rows = res.data as AccountChoice[];
        setAccounts(rows);
        const total = res.pagination?.total ?? rows.length;
        setAccountNote(total > rows.length ? 'Showing the first 20 matches. Type more of the name to narrow this list.' : '');
        setAccountStatus('ready');
      })
      .catch(() => { setAccounts([]); setAccountNote(''); setAccountStatus('error'); });
  };

  useEffect(() => {
    if (!fields.accountId) {
      setContacts([]);
      setContactStatus('idle');
      return;
    }
    let cancelled = false;
    setContactStatus('loading');
    collectPages<ContactChoice>(`/contacts?accountId=${fields.accountId}&isActive=true&sort=fullName&direction=asc`)
      .then((nextContacts) => {
        if (cancelled) return;
        const body = { data: nextContacts, pagination: { total: nextContacts.length, pageSize: nextContacts.length || 1 } };
        const next = body.data;
        setContacts(next);
        setFields((current) => next.some((contact) => contact.id === current.primaryContactId) ? current : { ...current, primaryContactId: '', contactLabel: '' });
        setContactStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setContacts([]);
        setMessage(err instanceof Error ? err.message : 'Contacts could not be loaded');
        setContactStatus('error');
      });
    return () => { cancelled = true; };
  }, [fields.accountId]);

  const set = (key: keyof Fields, value: string) => setFields((current) => ({ ...current, [key]: value }));
  const body = () => ({
    ...fields,
    primaryContactId: fields.primaryContactId || undefined,
    ownerUserId: fields.ownerUserId || undefined,
    exceptProjectId: id
  });

  const save = async () => {
    const res = await apiRequest(id ? `/projects/${id}` : '/projects', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(body())
    });
    const saved = res.data as Project;
    unsaved.clearDirty();
    navigate(`/dashboard/projects/${saved.id}`, { state: { notice: id ? 'Project updated.' : `Project ${saved.projectCode} created.` } });
  };

  const submit = async (event: FormEvent, acceptDuplicate = false) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setErrors({});
    try {
      if (!acceptDuplicate) {
        const report = await apiRequest('/projects/duplicates', { method: 'POST', body: JSON.stringify(body()) });
        const found = report.data as ProjectMatch[];
        if (found.length > 0) {
          setMatches(found);
          return;
        }
      }
      await save();
    } catch (err: unknown) {
      const error = err as Error & { errors?: Record<string, string> };
      if (error.errors) setErrors(error.errors);
      else setMessage(error.message || 'The project could not be saved');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="crm-card crm-skel" aria-busy="true" />;

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/projects">Projects</Link> / {id ? 'Edit' : 'Add'}</p>
      <div className="crm-head"><div><h1>{id ? 'Edit project' : 'Add project'}</h1><p>The project code is assigned when the project is saved. New projects start as planned.</p></div></div>
      {message ? <div className="crm-card" role="alert" style={{ marginBottom: 16 }}>{message}</div> : null}
      <form className="form-stack" onChange={unsaved.markDirty} onSubmit={(event) => submit(event)}>
        <section className="crm-card">
          <h3>Project</h3>
          <div className="crm-grid g2">
            <Field label="Project name" required value={fields.name} error={errors.name} placeholder="e.g. Warehouse Expansion Phase 2" onChange={(value) => set('name', value)} />
            <Field label="Project type" value={fields.projectType} error={errors.projectType} placeholder="e.g. Commercial, Industrial, Residential" onChange={(value) => set('projectType', value)} />
            <SearchSelect
              label="Account"
              placeholder="Search and select an account"
              value={fields.accountId}
              selectedLabel={fields.accountLabel}
              options={accounts.map((account) => ({ id: account.id, label: account.displayName, hint: account.accountCode }))}
              status={accountStatus}
              error={errors.accountId}
              emptyText="No accounts found"
              note={accountNote}
              errorText="Accounts could not be loaded."
              onQuery={searchAccounts}
              onSelect={(accountId) => {
                const account = accounts.find((row) => row.id === accountId);
                setFields((current) => ({ ...current, accountId, accountLabel: account ? `${account.accountCode} · ${account.displayName}` : current.accountLabel, primaryContactId: '', contactLabel: '' }));
              }}
              onClear={() => setFields((current) => ({ ...current, accountId: '', accountLabel: '', primaryContactId: '', contactLabel: '' }))}
            />
            <SearchSelect
              label="Primary contact"
              placeholder="Select a contact"
              value={fields.primaryContactId}
              selectedLabel={fields.contactLabel}
              options={contacts.map((contact) => ({ id: contact.id, label: contact.fullName, hint: contact.designation || undefined }))}
              status={fields.accountId ? contactStatus : 'idle'}
              disabled={!fields.accountId}
              disabledText="Select an account first"
              error={errors.primaryContactId}
              emptyText="This account has no active contacts."
              errorText="Contacts could not be loaded."
              onQuery={() => undefined}
              onSelect={(contactId) => {
                const contact = contacts.find((row) => row.id === contactId);
                set('primaryContactId', contactId);
                set('contactLabel', contact?.fullName ?? '');
              }}
              onClear={() => { set('primaryContactId', ''); set('contactLabel', ''); }}
            />
          </div>
        </section>
        <section className="crm-card">
          <h3>Location</h3>
          <div className="crm-grid g2">
            <Field label="Site address" value={fields.siteAddress} error={errors.siteAddress} placeholder="Enter the complete project site address" onChange={(value) => set('siteAddress', value)} />
            <Field label="City" value={fields.city} error={errors.city} placeholder="e.g. Ahmedabad" onChange={(value) => set('city', value)} />
            <Field label="State" value={fields.state} error={errors.state} placeholder="e.g. Gujarat" onChange={(value) => set('state', value)} />
            <Field label="Postal code" value={fields.postalCode} error={errors.postalCode} placeholder="Enter the postal or PIN code" onChange={(value) => set('postalCode', value)} />
            <Field label="Country code" value={fields.countryCode} error={errors.countryCode} placeholder="e.g. AE or IN" onChange={(value) => set('countryCode', value)} />
          </div>
        </section>
        <section className="crm-card">
          <h3>Ownership and dates</h3>
          <div className="crm-grid g2">
            {owners.length > 1 ? (
              <label className="crm-field">Owner
                <select value={fields.ownerUserId} onChange={(event) => set('ownerUserId', event.target.value)}>
                  <option value="">Yourself</option>
                  {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
                </select>
                {errors.ownerUserId ? <span className="text-danger">{errors.ownerUserId}</span> : null}
              </label>
            ) : <p>Owner: {user?.name}</p>}
            <p>Status: {status}</p>
            <Field label="Start date" value={fields.startDate} error={errors.startDate} onChange={(value) => set('startDate', value)} type="date" />
            <Field label="Expected end date" value={fields.expectedEndDate} error={errors.expectedEndDate} onChange={(value) => set('expectedEndDate', value)} type="date" />
            <Field label="Actual end date" value={fields.actualEndDate} error={errors.actualEndDate} onChange={(value) => set('actualEndDate', value)} type="date" />
          </div>
        </section>
        <section className="crm-card">
          <h3>Description</h3>
          <label className="crm-field">Description
            <textarea value={fields.description} placeholder="Describe the work, scope, or site notes" onChange={(event) => set('description', event.target.value)} />
          </label>
          {errors.description ? <p className="text-danger">{errors.description}</p> : null}
        </section>
        <div className="crm-row">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save project'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/projects/${id}` : '/dashboard/projects'} onClick={unsaved.guard}>Cancel</Link>
        </div>
      </form>
      {matches ? (
        <div className="crm-card" role="dialog" aria-labelledby="project-duplicate" style={{ marginTop: 16 }}>
          <h3 id="project-duplicate">Same project name</h3>
          <p>This account already has a project with this name. Nothing has been saved. You can keep both.</p>
          <ul>
            {matches.map((match) => <li key={match.id}><Link to={`/dashboard/projects/${match.id}`}>{match.projectCode} · {match.name}</Link></li>)}
          </ul>
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={saving} onClick={(event) => submit(event, true)}>Save this project</button>
            <button className="btn btn-outline" type="button" onClick={() => setMatches(null)}>Back to the form</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Field({ label, value, error, onChange, type = 'text', placeholder, required }: { label: string; value: string; error?: string; onChange: (value: string) => void; type?: string; placeholder?: string; required?: boolean }) {
  return (
    <label className="crm-field">
      <span>{label}{required ? <abbr className="req" title="Required">*</abbr> : null}</span>
      <input type={type} value={value} placeholder={placeholder} required={required} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} />
      {error ? <span className="text-danger">{error}</span> : null}
    </label>
  );
}

import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useAuth } from '../../hooks/useAuth';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { statusLabel } from '../../components/crm/statusTone';
import { SearchSelect } from '../../components/forms/SearchSelect';
import { AccountChoice, ContactChoice, EMPTY_ENQUIRY, Enquiry, EnquiryMatch, OwnerChoice, ProjectChoice, Reference } from './types';

type Fields = typeof EMPTY_ENQUIRY;

function fromEnquiry(enquiry: Enquiry): Fields {
  return {
    title: enquiry.title,
    accountId: enquiry.accountId,
    accountLabel: `${enquiry.accountCode} · ${enquiry.accountName}`,
    contactId: enquiry.contactId ?? '',
    contactLabel: enquiry.contactName ?? '',
    projectId: enquiry.projectId ?? '',
    projectLabel: enquiry.projectCode ? `${enquiry.projectCode} · ${enquiry.projectName}` : '',
    sourceId: enquiry.sourceId,
    categoryId: enquiry.categoryId,
    requirement: enquiry.requirement,
    productInterest: enquiry.productInterest ?? '',
    priority: enquiry.priority,
    ownerUserId: enquiry.ownerUserId,
    receivedDate: enquiry.receivedDate,
    requestedResponseDate: enquiry.requestedResponseDate ?? '',
    nextFollowUpAt: enquiry.nextFollowUpAt ? enquiry.nextFollowUpAt.slice(0, 16) : '',
    nextActionWaivedReason: enquiry.nextActionWaivedReason ?? '',
    expectedValue: enquiry.expectedValue ?? '',
    duplicateOverrideReason: ''
  };
}

export function EnquiryForm() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [fields, setFields] = useState<Fields>({ ...EMPTY_ENQUIRY, accountId: search.get('accountId') ?? '' });
  const [owners, setOwners] = useState<OwnerChoice[]>([]);
  const [sources, setSources] = useState<Reference[]>([]);
  const [categories, setCategories] = useState<Reference[]>([]);
  const [currency, setCurrency] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<AccountChoice[]>([]);
  const [accountNote, setAccountNote] = useState('');
  const [accountStatus, setAccountStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [contacts, setContacts] = useState<ContactChoice[]>([]);
  const [relatedStatus, setRelatedStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [projects, setProjects] = useState<ProjectChoice[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<EnquiryMatch[] | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const unsaved = useUnsavedChanges();

  const set = (key: keyof Fields, value: string) => {
    setFields((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  useEffect(() => {
    apiRequest('/enquiries/owners').then((res) => setOwners(res.data as OwnerChoice[])).catch(() => setOwners([]));
    apiRequest('/enquiries/sources').then((res) => setSources(res.data as Reference[])).catch(() => setSources([]));
    apiRequest('/enquiries/categories').then((res) => setCategories(res.data as Reference[])).catch(() => setCategories([]));
    apiRequest('/enquiries/currency').then((res) => setCurrency((res.data as { currencyCode: string | null }).currencyCode)).catch(() => setCurrency(null));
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
    apiRequest(`/enquiries/${id}`)
      .then((res) => setFields(fromEnquiry(res.data as Enquiry)))
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Enquiry could not be loaded'))
      .finally(() => setLoading(false));
  }, [id]);

  const body = () => ({
    title: fields.title,
    accountId: fields.accountId,
    contactId: fields.contactId || null,
    projectId: fields.projectId || null,
    sourceId: fields.sourceId,
    categoryId: fields.categoryId,
    requirement: fields.requirement,
    productInterest: fields.productInterest || null,
    priority: fields.priority,
    ownerUserId: owners.length > 1 ? fields.ownerUserId || null : null,
    receivedDate: fields.receivedDate,
    requestedResponseDate: fields.requestedResponseDate || null,
    nextFollowUpAt: fields.nextFollowUpAt || null,
    nextActionWaivedReason: fields.nextActionWaivedReason || null,
    expectedValue: fields.expectedValue || null,
    duplicateOverrideReason: fields.duplicateOverrideReason.trim() || null
  });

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
      setProjects([]);
      setRelatedStatus('idle');
      return;
    }
    let cancelled = false;
    setRelatedStatus('loading');
    Promise.all([
      collectPages<ContactChoice>(`/contacts?accountId=${fields.accountId}&isActive=true&sort=fullName&direction=asc`),
      collectPages<ProjectChoice>(`/projects?accountId=${fields.accountId}&isActive=true&sort=name&direction=asc`)
    ])
      .then(([nextContacts, nextProjects]) => {
        if (cancelled) return;
        setContacts(nextContacts);
        setProjects(nextProjects);
        setFields((current) => ({
          ...current,
          contactId: nextContacts.some((row) => row.id === current.contactId) ? current.contactId : '',
          contactLabel: nextContacts.some((row) => row.id === current.contactId) ? current.contactLabel : '',
          projectId: nextProjects.some((row) => row.id === current.projectId) ? current.projectId : '',
          projectLabel: nextProjects.some((row) => row.id === current.projectId) ? current.projectLabel : ''
        }));
        setRelatedStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setContacts([]);
        setProjects([]);
        setMessage(err instanceof Error ? err.message : 'Related records could not be loaded');
        setRelatedStatus('error');
      });
    return () => { cancelled = true; };
  }, [fields.accountId]);

  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      const res = await apiRequest(id ? `/enquiries/${id}` : '/enquiries', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body()) });
      const enquiry = res.data as Enquiry;
      navigate(`/dashboard/enquiries/${enquiry.id}`, { state: { notice: id ? 'Enquiry saved.' : 'Enquiry created.' } });
    } catch (err: unknown) {
      const failure = err as Error & { errors?: Record<string, string>; status?: number; data?: { matches?: EnquiryMatch[] } };
      if (failure.errors) setErrors(failure.errors);
      if (failure.status === 409 && failure.data?.matches?.length) {
        setMatches(failure.data.matches);
        setMessage('');
        return;
      }
      setMessage(failure.message || 'Enquiry could not be saved');
    } finally {
      setSaving(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setErrors({});
    if (!fields.title.trim()) { setErrors({ title: 'Enter the enquiry title' }); return; }
    if (!fields.accountId) { setErrors({ accountId: 'Choose an account' }); return; }
    if (!fields.sourceId) { setErrors({ sourceId: 'Choose a source' }); return; }
    if (!fields.categoryId) { setErrors({ categoryId: 'Choose a category' }); return; }
    if (fields.requirement.trim().length < 2) { setErrors({ requirement: 'Enter the requirement' }); return; }
    if (!fields.nextFollowUpAt && fields.nextActionWaivedReason.trim().length < 8) {
      setErrors({ nextFollowUpAt: 'Set a next follow-up or explain why none is needed' });
      return;
    }
    try {
      const preview = await apiRequest('/enquiries/duplicates', { method: 'POST', body: JSON.stringify({ ...body(), exceptEnquiryId: id }) });
      const found = preview.data as EnquiryMatch[];
      if (found.length > 0) { setMatches(found); setErrors({}); return; }
    } catch {
      setMatches(null);
    }
    unsaved.clearDirty();
    await save();
  };

  const confirmDuplicate = () => {
    const reason = fields.duplicateOverrideReason.trim();
    if (reason.length < 8 || reason.length > 300) {
      setErrors((current) => ({ ...current, duplicateOverrideReason: 'Give a short reason for saving this enquiry anyway' }));
      return;
    }
    setMatches(null);
    unsaved.clearDirty();
    void save();
  };

  if (loading) return <div className="crm-card crm-skel" aria-busy="true" />;

  return (
    <form className="form-stack" onChange={unsaved.markDirty} onSubmit={submit}>
      <p className="crumbs">Customers / Enquiries</p>
      <div className="crm-head">
        <div>
          <h1>{id ? 'Edit enquiry' : 'Add enquiry'}</h1>
          <p>A new enquiry starts as NEW. The number is assigned when it is saved.</p>
        </div>
        <Link className="btn btn-outline" to={id ? `/dashboard/enquiries/${id}` : '/dashboard/enquiries'} onClick={unsaved.guard}>Back</Link>
      </div>
      {message ? <p role="alert">{message}</p> : null}
      <section className="crm-card">
        <h3>Requirement</h3>
        <div className="crm-grid g2">
          <label className="crm-field"><span>Title<abbr className="req" title="Required">*</abbr></span>
            <input aria-label="Title" placeholder="Briefly describe the customer's requirement" value={fields.title} onChange={(event) => set('title', event.target.value)} />
          </label>
          {errors.title ? <p className="text-danger">{errors.title}</p> : null}
          <label className="crm-field"><span>Source<abbr className="req" title="Required">*</abbr></span>
            <select aria-label="Source" value={fields.sourceId} onChange={(event) => set('sourceId', event.target.value)}>
              <option value="">Choose a source</option>
              {sources.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          {errors.sourceId ? <p className="text-danger">{errors.sourceId}</p> : null}
          <label className="crm-field"><span>Category<abbr className="req" title="Required">*</abbr></span>
            <select aria-label="Category" value={fields.categoryId} onChange={(event) => set('categoryId', event.target.value)}>
              <option value="">Choose a category</option>
              {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          {errors.categoryId ? <p className="text-danger">{errors.categoryId}</p> : null}
          <label className="crm-field">Priority
            <select aria-label="Priority" value={fields.priority} onChange={(event) => set('priority', event.target.value)}>
              {['LOW', 'MEDIUM', 'HIGH'].map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
            </select>
          </label>
          <label className="crm-field"><span>Requirement<abbr className="req" title="Required">*</abbr></span>
            <textarea aria-label="Requirement" placeholder="Describe what the customer needs" value={fields.requirement} onChange={(event) => set('requirement', event.target.value)} />
          </label>
          {errors.requirement ? <p className="text-danger">{errors.requirement}</p> : null}
          <label className="crm-field">Product or service interest
            <textarea aria-label="Product or service interest" placeholder="Which product or service is the customer asking about?" value={fields.productInterest} onChange={(event) => set('productInterest', event.target.value)} />
          </label>
        </div>
      </section>
      <section className="crm-card">
        <h3>Account</h3>
        <div className="crm-grid g2">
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
              setFields((current) => ({ ...current, accountId, accountLabel: account ? `${account.accountCode} · ${account.displayName}` : current.accountLabel, contactId: '', contactLabel: '', projectId: '', projectLabel: '' }));
            }}
            onClear={() => setFields((current) => ({ ...current, accountId: '', accountLabel: '', contactId: '', contactLabel: '', projectId: '', projectLabel: '' }))}
          />
          <SearchSelect
            label="Contact"
            placeholder="Select a contact"
            value={fields.contactId}
            selectedLabel={fields.contactLabel}
            options={contacts.map((contact) => ({ id: contact.id, label: contact.fullName }))}
            status={fields.accountId ? relatedStatus : 'idle'}
            disabled={!fields.accountId}
            disabledText="Select an account first"
            emptyText="This account has no active contacts."
            errorText="Contacts could not be loaded."
            onQuery={() => undefined}
            onSelect={(contactId) => { const contact = contacts.find((row) => row.id === contactId); set('contactId', contactId); set('contactLabel', contact?.fullName ?? ''); }}
            onClear={() => { set('contactId', ''); set('contactLabel', ''); }}
          />
          <SearchSelect
            label="Project"
            placeholder="Select a project"
            value={fields.projectId}
            selectedLabel={fields.projectLabel}
            options={projects.map((project) => ({ id: project.id, label: project.name, hint: project.projectCode }))}
            status={fields.accountId ? relatedStatus : 'idle'}
            disabled={!fields.accountId}
            disabledText="Select an account first"
            emptyText="This account has no active projects."
            errorText="Projects could not be loaded."
            onQuery={() => undefined}
            onSelect={(projectId) => { const project = projects.find((row) => row.id === projectId); set('projectId', projectId); set('projectLabel', project ? `${project.projectCode} · ${project.name}` : ''); }}
            onClear={() => { set('projectId', ''); set('projectLabel', ''); }}
          />
        </div>
      </section>
      <section className="crm-card">
        <h3>Follow-up</h3>
        <div className="crm-grid g2">
          <label className="crm-field">Received date
            <input aria-label="Received date" type="date" value={fields.receivedDate} onChange={(event) => set('receivedDate', event.target.value)} />
          </label>
          <label className="crm-field">Requested response date
            <input aria-label="Requested response date" type="date" value={fields.requestedResponseDate} onChange={(event) => set('requestedResponseDate', event.target.value)} />
          </label>
          <label className="crm-field">Next follow-up
            <input aria-label="Next follow-up" type="datetime-local" value={fields.nextFollowUpAt} onChange={(event) => set('nextFollowUpAt', event.target.value)} />
          </label>
          {errors.nextFollowUpAt ? <p className="text-danger">{errors.nextFollowUpAt}</p> : null}
          <label className="crm-field">Reason if there is no next follow-up
            <input aria-label="Reason if there is no next follow-up" placeholder="Explain why no follow-up is needed" value={fields.nextActionWaivedReason} onChange={(event) => set('nextActionWaivedReason', event.target.value)} />
          </label>
          {owners.length > 1 ? (
            <label className="crm-field">Owner
              <select aria-label="Owner" value={fields.ownerUserId} onChange={(event) => set('ownerUserId', event.target.value)}>
                <option value="">Choose an owner</option>
                {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
              </select>
            </label>
          ) : <p>Owner: {user?.name}</p>}
        </div>
      </section>
      <section className="crm-card">
        <h3>Expected value</h3>
        <label className="crm-field">Expected value
          <input aria-label="Expected value" placeholder="e.g. 25000" value={fields.expectedValue} onChange={(event) => set('expectedValue', event.target.value)} />
        </label>
        <p className="muted">{currency ? `Stored in ${currency} when the amount is saved or changed.` : 'Set the organization currency before entering an expected value.'}</p>
        {errors.expectedValue ? <p className="text-danger">{errors.expectedValue}</p> : null}
      </section>
      <div className="crm-row">
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save enquiry'}</button>
        <Link className="btn btn-outline" to={id ? `/dashboard/enquiries/${id}` : '/dashboard/enquiries'} onClick={unsaved.guard}>Cancel</Link>
      </div>
      {matches ? (
        <div className="crm-card" role="dialog" aria-label="Possible duplicate enquiry">
          <h3>Possible duplicate enquiry</h3>
          <p>Another open enquiry on this account uses the same title. Give a reason to save it anyway.</p>
          <ul>{matches.map((match) => <li key={match.id}>{match.enquiryNo} · {match.title}</li>)}</ul>
          <label className="crm-field">Reason for saving a possible duplicate
            <textarea
              aria-label="Reason for saving a possible duplicate"
              placeholder="Explain why this is a separate enquiry"
              value={fields.duplicateOverrideReason}
              onChange={(event) => set('duplicateOverrideReason', event.target.value)}
            />
          </label>
          {errors.duplicateOverrideReason ? <p className="text-danger">{errors.duplicateOverrideReason}</p> : null}
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={saving} onClick={confirmDuplicate}>Save with reason</button>
            <button className="btn btn-outline" type="button" onClick={() => setMatches(null)}>Keep editing</button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

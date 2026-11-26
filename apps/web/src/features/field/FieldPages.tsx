import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { AccountSelect, OptionSelect } from '../../components/forms/LinkedSelects';
import { DataTable } from '../../components/crm/DataTable';
import { FilterPanel, SearchBar } from '../../components/crm/FilterPanel';
import { FormActions, FormSection } from '../../components/crm/FormSection';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { formatWhen } from '../../lib/formatWhen';
import { ListPager } from '../pipeline/ListPager';

const TYPES = [
  ['SITE', 'Site Visit'],
  ['OFFICE', 'Office Visit'],
  ['FOLLOW_UP', 'Follow-up Visit'],
  ['TECHNICAL', 'Technical Meeting'],
  ['COMPLAINT', 'Complaint Visit']
] as const;

const LEVELS = [
  ['HIGH', 'High'],
  ['MEDIUM', 'Medium'],
  ['LOW', 'Low'],
  ['NONE', 'No recorded interest']
] as const;

const POSITIONS = [
  ['BELOW', 'Below us'],
  ['AT_PAR', 'At par'],
  ['ABOVE', 'Above us'],
  ['UNKNOWN', 'Not compared']
] as const;

type Category = { id: string; code: string; label: string; subcategories: Array<{ id: string; label: string }> };
type Visit = {
  id: string; accountName: string; contactName?: string | null; projectName?: string | null; visitType: string; status: string;
  assigneeName: string; plannedAt?: string | null; checkedInAt?: string | null; checkedOutAt?: string | null;
  latitude?: string | number | null; longitude?: string | number | null; locationCaptured: boolean; locationLabel?: string | null;
  notes?: string | null; discussionSummary?: string | null; outcome?: string | null; nextAction?: string | null;
  accountId: string; enquiryId?: string | null; opportunityId?: string | null;
};
type Interest = {
  id: string; accountId: string; accountName: string; accountType?: string | null; industry?: string | null;
  categoryId: string; categoryLabel: string; categoryCode: string; subcategoryId?: string | null; subcategoryLabel?: string | null; interestLevel: string;
  projectId?: string | null; opportunityId?: string | null; activityId?: string | null; visitId?: string | null;
  updatedAt: string; recordedBy: string; projectName?: string | null;
};
type Summary = {
  categories: Category[];
  accounts: Array<{ accountId: string; accountName: string; accountType: string | null; industry: string | null; levels: Record<string, string> }>;
  crossSell: string[];
  records: Interest[];
};
type Observation = {
  id: string; competitorName: string; brandRange?: string | null; pricingPosition: string; pricingNote?: string | null;
  leadTime?: string | null; strengths?: string | null; weaknesses?: string | null; accountName: string; projectName?: string | null;
  observedOn: string; recordedBy: string; notes?: string | null; visitId?: string | null;
};

function typeLabel(code: string) {
  return TYPES.find((item) => item[0] === code)?.[1] ?? code;
}

function when(value?: string | null) {
  return formatWhen(value);
}

export function VisitsPage() {
  const { user } = useAuth();
  const write = can(user, 'visits.write');
  const [rows, setRows] = useState<Visit[]>([]);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = (search = q, visitType = type, nextPage = page) => {
    setLoading(true);
    setError('');
    setPage(nextPage);
    const params = new URLSearchParams({ page: String(nextPage), pageSize: '25' });
    if (search) params.set('q', search);
    if (visitType) params.set('visitType', visitType);
    apiRequest(`/visits?${params.toString()}`)
      .then((res) => {
        const items = res.data as Visit[];
        setRows(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch(() => setError('Visits could not be loaded. Refresh the page if the list does not appear.'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);
  return (
    <>
      <div className="crm-head">
        <div>
          <p className="crumbs">Sales</p>
          <h1>Visits</h1>
          <p>Planned and completed visits you are allowed to see.</p>
        </div>
        {write && <div className="row"><Link className="btn btn-outline" to="/dashboard/visits/plan">Plan visit</Link><Link className="btn btn-primary" to="/dashboard/visits/log">Log visit</Link></div>}
      </div>
      <SearchBar label="Search visits" value={q} placeholder="Search account, notes, or outcome" onChange={setQ} onSubmit={() => load(q, type, 1)} />
      <div className="chips" style={{ margin: '10px 0' }}>
        <button type="button" className={`chip ${type === '' ? 'on' : ''}`} onClick={() => { setType(''); load(q, '', 1); }}>All visits</button>
        {TYPES.map(([code, label]) => <button key={code} type="button" className={`chip ${type === code ? 'on' : ''}`} onClick={() => { setType(code); load(q, code, 1); }}>{label}</button>)}
      </div>
      {error ? <ErrorState message={error} onRetry={() => load(q, type, page)} /> : null}
      {loading ? <LoadingState /> : rows.length === 0 ? <EmptyState title="No visits yet"><p>Planned and completed visits will be listed here.</p></EmptyState> : (
        <DataTable caption="Visits">
          <thead><tr><th>Type</th><th>Account</th><th>When</th><th>Assignee</th><th>Status</th><th className="col-actions">Actions</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="b">{typeLabel(row.visitType)}</td>
                <td>{row.accountName}{row.projectName ? <div className="muted">{row.projectName}</div> : null}</td>
                <td>{row.status === 'COMPLETED' ? when(row.checkedOutAt) : when(row.plannedAt)}</td>
                <td>{row.assigneeName}</td>
                <td><StatusBadge value={row.status} /></td>
                <td className="col-actions"><RowActions viewTo={`/dashboard/visits/${row.id}`} /></td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={(next) => load(q, type, next)} />
    </>
  );
}

type Named = { id: string; name?: string; fullName?: string; displayName?: string };

export function VisitForm({ mode }: { mode: 'PLAN' | 'LOG' }) {
  const navigate = useNavigate();
  const [accountId, setAccountId] = useState('');
  const [contactId, setContactId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeUserId, setAssigneeUserId] = useState('');
  const [contacts, setContacts] = useState<Named[]>([]);
  const [projects, setProjects] = useState<Named[]>([]);
  const [assignees, setAssignees] = useState<Array<{ id: string; name: string }>>([]);
  const [assigneeStatus, setAssigneeStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [enquiries, setEnquiries] = useState<Array<{ id: string; title: string; enquiryNo?: string }>>([]);
  const [opportunities, setOpportunities] = useState<Array<{ id: string; title: string; opportunityNo?: string }>>([]);
  const [enquiryId, setEnquiryId] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [related, setRelated] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [relatedError, setRelatedError] = useState('');
  const [visitType, setVisitType] = useState('SITE');
  const [plannedAt, setPlannedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [discussionSummary, setDiscussionSummary] = useState('');
  const [outcome, setOutcome] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    apiRequest('/visits/assignees')
      .then((res) => { setAssignees((res.data as Array<{ id: string; name: string }>) || []); setAssigneeStatus('ready'); })
      .catch(() => { setAssignees([]); setAssigneeStatus('error'); });
  }, []);
  useEffect(() => {
    if (!accountId) {
      setContacts([]);
      setProjects([]);
      setEnquiries([]);
      setOpportunities([]);
      setContactId('');
      setProjectId('');
      setEnquiryId('');
      setOpportunityId('');
      setRelated('idle');
      return;
    }
    let cancelled = false;
    setRelated('loading');
    const optional = <T,>(path: string) => collectPages<T>(path).catch((err: unknown) => {
      const status = (err as { status?: number }).status;
      if (status === 403) return [] as T[];
      throw err;
    });
    Promise.all([
      collectPages<Named>(`/contacts?accountId=${accountId}&isActive=true`),
      collectPages<Named>(`/projects?accountId=${accountId}&isActive=true`),
      optional<{ id: string; title: string; enquiryNo?: string }>(`/enquiries?accountId=${accountId}`),
      optional<{ id: string; title: string; opportunityNo?: string }>(`/opportunities?accountId=${accountId}`)
    ]).then(([nextContacts, nextProjects, nextEnquiries, nextOpportunities]) => {
      if (cancelled) return;
      setContacts(nextContacts);
      setProjects(nextProjects);
      setEnquiries(nextEnquiries);
      setOpportunities(nextOpportunities);
      setContactId((current) => (nextContacts.some((row) => row.id === current) ? current : ''));
      setProjectId((current) => (nextProjects.some((row) => row.id === current) ? current : ''));
      setEnquiryId((current) => (nextEnquiries.some((row) => row.id === current) ? current : ''));
      setOpportunityId((current) => (nextOpportunities.some((row) => row.id === current) ? current : ''));
      setRelatedError('');
      setRelated('ready');
    }).catch((err: unknown) => {
      if (cancelled) return;
      setContacts([]);
      setProjects([]);
      setEnquiries([]);
      setOpportunities([]);
      setContactId('');
      setProjectId('');
      setEnquiryId('');
      setOpportunityId('');
      setRelatedError(err instanceof Error ? err.message : 'Related records could not be loaded');
      setRelated('error');
    });
    return () => { cancelled = true; };
  }, [accountId]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest('/visits', { method: 'POST', body: JSON.stringify({ mode, accountId, contactId: contactId || null, projectId: projectId || null, enquiryId: enquiryId || null, opportunityId: opportunityId || null, assigneeUserId: assigneeUserId || null, visitType, plannedAt: plannedAt || null, notes, discussionSummary, outcome, nextAction }) });
      navigate(`/dashboard/visits/${(res.data as Visit).id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Visit was not saved');
    } finally {
      setSaving(false);
    }
  };
  const labelOf = (row: Named) => row.fullName || row.name || row.displayName || 'Record';
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/visits">Visits</Link> / {mode === 'PLAN' ? 'Plan visit' : 'Log visit'}</p>
      <div className="crm-head"><div><h1>{mode === 'PLAN' ? 'Plan visit' : 'Log visit'}</h1><p>Fields marked * are required.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 16 }} onSubmit={save}>
      <FormSection title="Customer details">
      <AccountSelect value={accountId} onChange={setAccountId} />
      <OptionSelect label="Contact" placeholder="Select a contact" value={contactId} selectedLabel={contacts.find((row) => row.id === contactId) ? labelOf(contacts.find((row) => row.id === contactId) as Named) : ''} options={contacts.map((row) => ({ id: row.id, label: labelOf(row) }))} status={accountId ? related : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no active contacts." errorText={relatedError || 'Contacts could not be loaded.'} onSelect={setContactId} onClear={() => setContactId('')} />
      <OptionSelect label="Project" placeholder="Select a project" value={projectId} selectedLabel={projects.find((row) => row.id === projectId) ? labelOf(projects.find((row) => row.id === projectId) as Named) : ''} options={projects.map((row) => ({ id: row.id, label: labelOf(row) }))} status={accountId ? related : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no active projects." errorText={relatedError || 'Projects could not be loaded.'} onSelect={setProjectId} onClear={() => setProjectId('')} />
      <OptionSelect label="Related enquiry" placeholder="Select an enquiry" value={enquiryId} selectedLabel={enquiries.find((row) => row.id === enquiryId)?.title ?? ''} options={enquiries.map((row) => ({ id: row.id, label: row.title, hint: row.enquiryNo }))} status={accountId ? related : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no enquiries you can use." errorText={relatedError || 'Enquiries could not be loaded.'} onSelect={setEnquiryId} onClear={() => setEnquiryId('')} />
      <OptionSelect label="Related opportunity" placeholder="Select an opportunity" value={opportunityId} selectedLabel={opportunities.find((row) => row.id === opportunityId)?.title ?? ''} options={opportunities.map((row) => ({ id: row.id, label: row.title, hint: row.opportunityNo }))} status={accountId ? related : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no opportunities you can use." errorText={relatedError || 'Opportunities could not be loaded.'} onSelect={setOpportunityId} onClear={() => setOpportunityId('')} />
      <OptionSelect label="Assigned employee" placeholder="Assign to me" value={assigneeUserId} selectedLabel={assignees.find((row) => row.id === assigneeUserId)?.name ?? ''} options={assignees.map((row) => ({ id: row.id, label: row.name }))} status={assigneeStatus} emptyText="No other active employees are in your assignment scope. The visit is assigned to you." errorText="Employees could not be loaded." onSelect={setAssigneeUserId} onClear={() => setAssigneeUserId('')} />
      </FormSection>
      <FormSection title="Visit information">
      <div className="chips" style={{ marginBottom: 10 }}>{TYPES.map(([code, label]) => <button key={code} type="button" className={`chip ${visitType === code ? 'on' : ''}`} onClick={() => setVisitType(code)}>{label}</button>)}</div>
      {mode === 'PLAN' && <label className="crm-field"><span>Planned date and time<abbr className="req" title="Required">*</abbr></span><input type="datetime-local" value={plannedAt} onChange={(event) => setPlannedAt(event.target.value)} required /></label>}
      <label className="crm-field">Discussion summary<textarea value={discussionSummary} placeholder="Summarize what was discussed" onChange={(event) => setDiscussionSummary(event.target.value)} /></label>
      <label className="crm-field">Notes<textarea value={notes} placeholder="Enter key discussion points and observations" onChange={(event) => setNotes(event.target.value)} /></label>
      </FormSection>
      <FormSection title="Outcome">
      <label className="crm-field">Outcome<input value={outcome} placeholder="What was the result of the visit?" onChange={(event) => setOutcome(event.target.value)} /></label>
      <label className="crm-field">Next action<input value={nextAction} placeholder="What should happen next?" onChange={(event) => setNextAction(event.target.value)} /></label>
      <p className="muted">Photo attachments are not saved. Secure file storage is not configured.</p>
      </FormSection>
      <FormActions>
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : mode === 'PLAN' ? 'Save plan' : 'Save visit'}</button>
        <Link className="btn btn-outline" to="/dashboard/visits">Cancel</Link>
      </FormActions>
      </form>
    </>
  );
}

export function VisitDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const write = can(user, 'visits.write');
  const [row, setRow] = useState<Visit | null>(null);
  const [error, setError] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [outcome, setOutcome] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [summary, setSummary] = useState('');
  const load = () => apiRequest(`/visits/${id}`).then((res) => setRow(res.data as Visit)).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Visit not found'));
  useEffect(() => { load(); }, [id]);
  const checkIn = () => {
    const send = (coords?: { latitude: number; longitude: number }) => apiRequest(`/visits/${id}/check-in`, { method: 'POST', body: JSON.stringify(coords ?? {}) }).then(load);
    if (!navigator.geolocation) {
      setLocationNote('Location permission is unavailable, so coordinates were not recorded.');
      send().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Check-in failed'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => { setLocationNote('Coordinates were recorded from this device.'); send({ latitude: position.coords.latitude, longitude: position.coords.longitude }).then(load).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Check-in failed')); },
      () => { setLocationNote('Location permission was not granted, so coordinates were not recorded.'); send().catch((err: unknown) => setError(err instanceof Error ? err.message : 'Check-in failed')); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };
  const checkOut = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await apiRequest(`/visits/${id}/check-out`, { method: 'POST', body: JSON.stringify({ outcome, nextAction, discussionSummary: summary }) });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Check-out failed'); }
  };
  const saveOutcome = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await apiRequest(`/visits/${id}/outcome`, { method: 'PATCH', body: JSON.stringify({ outcome, nextAction, discussionSummary: summary }) });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Outcome was not saved'); }
  };
  if (error && !row) return <div className="crm-card empty" role="alert">{error}</div>;
  if (!row) return <div className="crm-card crm-skel" />;
  return (
    <div className="crm-grid g2">
      <section className="crm-card">
        <p className="crumbs"><Link to="/dashboard/visits">Visits</Link> / {typeLabel(row.visitType)}</p>
        <h1>{row.accountName}</h1>
        <p><span className="badge b-info">{row.status.replaceAll('_', ' ')}</span> {typeLabel(row.visitType)} · {row.assigneeName}</p>
        <dl className="dl">
          <dt>Contact</dt><dd>{row.contactName || '—'}</dd>
          <dt>Project</dt><dd>{row.projectName || '—'}</dd>
          <dt>Planned</dt><dd>{when(row.plannedAt)}</dd>
          <dt>Check-in</dt><dd>{when(row.checkedInAt)}</dd>
          <dt>Check-out</dt><dd>{when(row.checkedOutAt)}</dd>
          <dt>Location</dt><dd>{row.locationCaptured ? `${row.latitude}, ${row.longitude}` : 'Coordinates were not recorded'}</dd>
          <dt>Summary</dt><dd>{row.discussionSummary || '—'}</dd>
          <dt>Notes</dt><dd>{row.notes || '—'}</dd>
          <dt>Outcome</dt><dd>{row.outcome || '—'}</dd>
          <dt>Next action</dt><dd>{row.nextAction || '—'}</dd>
        </dl>
        <p className="muted">Photos are not stored because secure file storage is not configured.</p>
        {locationNote && <p>{locationNote}</p>}
        {error && <div role="alert" className="text-danger">{error}</div>}
      </section>
      {write && (
        <section className="crm-card">
          <h3>Update this visit</h3>
          {row.status === 'PLANNED' && <button className="btn btn-primary" type="button" onClick={checkIn}>Check in</button>}
          {row.status === 'CHECKED_IN' && (
            <form onSubmit={checkOut}>
              <label className="crm-field">Discussion summary<textarea value={summary} onChange={(event) => setSummary(event.target.value)} /></label>
              <label className="crm-field">Outcome<input value={outcome} onChange={(event) => setOutcome(event.target.value)} /></label>
              <label className="crm-field">Next action<input value={nextAction} onChange={(event) => setNextAction(event.target.value)} /></label>
              <button className="btn btn-primary" type="submit">Check out</button>
            </form>
          )}
          {row.status !== 'PLANNED' && (
            <form onSubmit={saveOutcome}>
              <label className="crm-field">Outcome<input value={outcome} onChange={(event) => setOutcome(event.target.value)} /></label>
              <label className="crm-field">Next action<input value={nextAction} onChange={(event) => setNextAction(event.target.value)} /></label>
              <button className="btn btn-outline" type="submit">Save outcome</button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}

export function ProductInterestPage() {
  const { user } = useAuth();
  const write = can(user, 'product_interest.write');
  const [data, setData] = useState<Summary | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [interestLevel, setInterestLevel] = useState('MEDIUM');
  const [editing, setEditing] = useState<Interest | null>(null);
  const [saving, setSaving] = useState(false);
  const load = (nextPage = page) => {
    setPage(nextPage);
    apiRequest(`/product-interests?page=${nextPage}&pageSize=25`)
      .then((res) => {
        const body = res.data as Summary;
        setData(body);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? body.records.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Product interest could not be loaded'));
  };
  useEffect(() => { load(); }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(editing ? `/product-interests/${editing.id}` : '/product-interests', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          accountId,
          categoryId,
          subcategoryId: subcategoryId || null,
          interestLevel,
          projectId: editing?.projectId ?? null,
          opportunityId: editing?.opportunityId ?? null,
          activityId: editing?.activityId ?? null,
          visitId: editing?.visitId ?? null
        })
      });
      setNoticeTone('ok');
      setNotice(editing ? 'Product interest updated.' : 'Product interest saved.');
      setEditing(null);
      setAccountId('');
      setCategoryId('');
      setSubcategoryId('');
      setInterestLevel('MEDIUM');
      load();
    } catch (err) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'Interest was not saved');
    } finally {
      setSaving(false);
    }
  };
  const beginEdit = (row: Interest) => {
    setEditing(row);
    setAccountId(row.accountId);
    setCategoryId(row.categoryId);
    setSubcategoryId(row.subcategoryId ?? '');
    setInterestLevel(row.interestLevel);
    setNotice('');
  };
  if (error && !data) return <><p className="crumbs">Insights</p><div className="crm-head"><div><h1>Product interest</h1></div></div><ErrorState message={error} onRetry={() => { setError(''); load(); }} /></>;
  if (!data) return <div className="crm-card crm-skel" />;
  const category = data.categories.find((item) => item.id === categoryId);
  return (
    <>
      <p className="crumbs">Insights</p>
      <div className="crm-head"><div><h1>Product interest</h1><p>Interest recorded against accounts you are allowed to see. A row can be updated. It is not deleted.</p></div></div>
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      {error && <ErrorState message={error} onRetry={() => { setError(''); load(); }} />}
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>Customer</th>{data.categories.map((item) => <th key={item.id}>{item.label}</th>)}</tr></thead>
          <tbody>
            {data.accounts.map((account) => (
              <tr key={account.accountId}>
                <td>{account.accountName}<div className="muted">{[account.industry, account.accountType].filter(Boolean).join(' · ') || 'No industry recorded'}</div></td>
                {data.categories.map((item) => {
                  const level = account.levels[item.code];
                  const cls = level === 'HIGH' ? 'l3' : level === 'MEDIUM' ? 'l2' : level === 'LOW' ? 'l1' : 'l0';
                  const label = level === 'HIGH' ? 'High' : level === 'MEDIUM' ? 'Med' : level === 'LOW' ? 'Low' : '—';
                  return <td key={item.id}><span className={`cell ${cls}`}>{label}</span></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.accounts.length === 0 && <p className="empty">No product interest has been recorded.</p>}
      <div className="crm-grid g3" style={{ marginTop: 12 }}>
        {data.categories.map((item) => (
          <section key={item.id} className="crm-card"><h3>{item.label}</h3><div className="chips">{item.subcategories.map((sub) => <span key={sub.id} className="chip">{sub.label}</span>)}</div></section>
        ))}
        <section className="crm-card"><h3>Cross-sell gaps</h3>{data.crossSell.length === 0 ? <p className="empty">Cross-sell gaps appear when an account has interest in some categories and none in others.</p> : data.crossSell.map((line) => <p key={line}>{line}</p>)}</section>
      </div>
      {data.records.length === 0 ? <EmptyState title="No product interest has been recorded" /> : (
        <DataTable caption="Product interest records">
          <thead><tr><th>Customer</th><th>Category</th><th>Product</th><th>Interest</th><th>Updated</th><th>Recorded by</th><th>Source</th><th className="col-actions">Actions</th></tr></thead>
          <tbody>
            {data.records.map((row) => (
              <tr key={row.id}>
                <td>{can(user, 'accounts.read') ? <Link to={`/dashboard/accounts/${row.accountId}`}>{row.accountName}</Link> : row.accountName}</td>
                <td>{row.categoryLabel}</td>
                <td>{row.subcategoryLabel || '—'}</td>
                <td><StatusBadge value={row.interestLevel} /></td>
                <td>{when(row.updatedAt)}</td>
                <td>{row.recordedBy}</td>
                <td>{row.visitId ? 'Visit' : row.activityId ? 'Activity' : '—'}</td>
                <td className="col-actions">
                  <RowActions
                    viewTo={can(user, 'accounts.read') ? `/dashboard/accounts/${row.accountId}` : row.visitId ? `/dashboard/visits/${row.visitId}` : undefined}
                    onEdit={write ? () => beginEdit(row) : undefined}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={false} onPage={load} />
      {write && (
        <form className="form-stack" style={{ marginTop: 12 }} onSubmit={save}>
          <FormSection title={editing ? `Update interest for ${editing.accountName}` : 'Record interest'} description={editing ? 'The account stays the same. Category and interest level can be changed.' : 'Save one interest level for an account and category.'}>
            {editing ? <p>Account: {editing.accountName}</p> : <AccountSelect value={accountId} onChange={setAccountId} />}
            <OptionSelect label="Category" placeholder="Search and select a category" value={categoryId} selectedLabel={data.categories.find((item) => item.id === categoryId)?.label ?? ''} options={data.categories.map((item) => ({ id: item.id, label: item.label }))} emptyText="No categories are available." errorText="Categories could not be loaded." onSelect={(id) => { setCategoryId(id); setSubcategoryId(''); }} onClear={() => { setCategoryId(''); setSubcategoryId(''); }} />
            <OptionSelect label="Subcategory" placeholder="Select a subcategory" value={subcategoryId} selectedLabel={(category?.subcategories ?? []).find((item) => item.id === subcategoryId)?.label ?? ''} options={(category?.subcategories ?? []).map((item) => ({ id: item.id, label: item.label }))} disabled={!categoryId} disabledText="Select a category first" emptyText="This category has no subcategories. You can save the category only." errorText="Subcategories could not be loaded." onSelect={setSubcategoryId} onClear={() => setSubcategoryId('')} />
            <label className="crm-field"><span>Interest level<abbr className="req" title="Required">*</abbr></span>
              <select value={interestLevel} onChange={(event) => setInterestLevel(event.target.value)}>{LEVELS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
            </label>
          </FormSection>
          <FormActions>
            <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Update interest' : 'Save interest'}</button>
            {editing ? <button className="btn btn-outline" type="button" disabled={saving} onClick={() => { setEditing(null); setAccountId(''); setCategoryId(''); setSubcategoryId(''); setInterestLevel('MEDIUM'); }}>Cancel</button> : null}
          </FormActions>
        </form>
      )}
    </>
  );
}

export function CompetitorPage() {
  const { user } = useAuth();
  const write = can(user, 'competitor_intel.write');
  const [rows, setRows] = useState<Observation[]>([]);
  const [counts, setCounts] = useState({ observationCount: 0, accountCount: 0, competitorCount: 0 });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = (search = q, nextPage = page) => {
    setLoading(true);
    setPage(nextPage);
    const params = new URLSearchParams({ page: String(nextPage), pageSize: '25' });
    if (search) params.set('q', search);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    apiRequest(`/competitor-observations?${params.toString()}`)
      .then((res) => {
        const data = res.data as { observations: Observation[]; observationCount: number; accountCount: number; competitorCount: number };
        setRows(data.observations);
        setCounts(data);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? data.observationCount });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Observations could not be loaded'))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);
  return (
    <>
      <div className="crm-head">
        <div><p className="crumbs">Insights</p><h1>Competitor intelligence</h1><p>{counts.observationCount} observations across {counts.accountCount} accounts and {counts.competitorCount} competitors.</p></div>
        {write && <Link className="btn btn-primary" to="/dashboard/competitors/new">Add observation</Link>}
      </div>
      <FilterPanel onSubmit={(event) => { event.preventDefault(); load(q, 1); }}>
        <label className="crm-search" style={{ maxWidth: 'none' }}><input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search competitor, account, or brand" aria-label="Search observations" /></label>
        <label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} aria-label="From date" /></label>
        <label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} aria-label="To date" /></label>
        <button className="btn btn-outline" type="submit">Search</button>
      </FilterPanel>
      {error ? <ErrorState message={error} onRetry={() => load(q, page)} /> : null}
      {loading ? <LoadingState /> : (
        <div className="tbl-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Competitor</th><th>Brand / range</th><th>Pricing vs us</th><th>Lead time</th><th>Strength</th><th>Weakness</th><th>Account</th><th>Date</th><th>Recorded by</th><th className="col-actions">Actions</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.competitorName}</td>
                  <td>{row.brandRange || '—'}</td>
                  <td><span className={`badge ${row.pricingPosition === 'BELOW' ? 'b-bad' : row.pricingPosition === 'ABOVE' ? 'b-ok' : 'b-grey'}`}>{POSITIONS.find((item) => item[0] === row.pricingPosition)?.[1]}{row.pricingNote ? ` · ${row.pricingNote}` : ''}</span></td>
                  <td>{row.leadTime || '—'}</td>
                  <td><span className="clip" title={row.strengths || ''}>{row.strengths || '—'}</span></td>
                  <td><span className="clip" title={row.weaknesses || ''}>{row.weaknesses || '—'}</span></td>
                  <td>{row.accountName}{row.projectName ? <div className="muted">{row.projectName}</div> : null}</td>
                  <td>{row.observedOn}</td>
                  <td>{row.recordedBy}</td>
                  <td className="col-actions">
                    <RowActions viewTo={`/dashboard/competitors/${row.id}`} editTo={write ? `/dashboard/competitors/${row.id}/edit` : undefined} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="empty">No competitor observations yet.</p>}
        </div>
      )}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={(next) => load(q, next)} />
    </>
  );
}

export function CompetitorForm() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [accountId, setAccountId] = useState('');
  const [competitorName, setCompetitorName] = useState('');
  const [brandRange, setBrandRange] = useState('');
  const [pricingPosition, setPricingPosition] = useState('UNKNOWN');
  const [pricingNote, setPricingNote] = useState('');
  const [leadTime, setLeadTime] = useState('');
  const [strengths, setStrengths] = useState('');
  const [weaknesses, setWeaknesses] = useState('');
  const [observedOn, setObservedOn] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!id) return;
    apiRequest(`/competitor-observations/${id}`).then((res) => {
      const row = res.data as Observation & { accountId: string };
      setCompetitorName(row.competitorName);
      setBrandRange(row.brandRange || '');
      setPricingPosition(row.pricingPosition);
      setPricingNote(row.pricingNote || '');
      setLeadTime(row.leadTime || '');
      setStrengths(row.strengths || '');
      setWeaknesses(row.weaknesses || '');
      setObservedOn(String(row.observedOn).slice(0, 10));
      setNotes(row.notes || '');
      setAccountId(row.accountId);
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Observation not found'));
  }, [id]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const body = { accountId, competitorName, brandRange, pricingPosition, pricingNote, leadTime, strengths, weaknesses, observedOn, notes };
      const res = await apiRequest(id ? `/competitor-observations/${id}` : '/competitor-observations', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
      navigate(`/dashboard/competitors/${(res.data as Observation).id}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Observation was not saved'); }
    finally { setSaving(false); }
  };
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/competitors">Competitor intelligence</Link> / {id ? 'Edit' : 'Add'}</p>
      <div className="crm-head"><div><h1>{id ? 'Edit observation' : 'Add competitor observation'}</h1><p>Fields marked * are required. Observations stay on record and are not deleted.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 16 }} onSubmit={save}>
      <FormSection title="Customer details">
      {!id && <AccountSelect value={accountId} onChange={setAccountId} />}
      {id ? <p className="muted">The account stays with this observation.</p> : null}
      </FormSection>
      <FormSection title="Competitor">
      <label className="crm-field"><span>Competitor<abbr className="req" title="Required">*</abbr></span><input value={competitorName} placeholder="Enter the competitor company or brand" onChange={(event) => setCompetitorName(event.target.value)} required /></label>
      <label className="crm-field">Brand / product range<input value={brandRange} placeholder="e.g. HDPE pipes, 50kW inverters" onChange={(event) => setBrandRange(event.target.value)} /></label>
      <label className="crm-field">Pricing compared with our product
        <select value={pricingPosition} onChange={(event) => setPricingPosition(event.target.value)}>{POSITIONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
      </label>
      <label className="crm-field">Pricing note<input value={pricingNote} placeholder="e.g. About 8% lower on panels" onChange={(event) => setPricingNote(event.target.value)} /></label>
      <label className="crm-field">Delivery lead time<input value={leadTime} placeholder="e.g. 3 weeks" onChange={(event) => setLeadTime(event.target.value)} /></label>
      <label className="crm-field">Strengths<textarea value={strengths} placeholder="Describe the competitor's advantages" onChange={(event) => setStrengths(event.target.value)} /></label>
      <label className="crm-field">Weaknesses<textarea value={weaknesses} placeholder="Describe the competitor's limitations" onChange={(event) => setWeaknesses(event.target.value)} /></label>
      <label className="crm-field"><span>Observation date<abbr className="req" title="Required">*</abbr></span><input type="date" value={observedOn} onChange={(event) => setObservedOn(event.target.value)} required /></label>
      <label className="crm-field">Notes<textarea value={notes} placeholder="Enter key discussion points and observations" onChange={(event) => setNotes(event.target.value)} /></label>
      </FormSection>
      <FormActions>
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save observation'}</button>
        <Link className="btn btn-outline" to={id ? `/dashboard/competitors/${id}` : '/dashboard/competitors'}>Cancel</Link>
      </FormActions>
      </form>
    </>
  );
}

export function CompetitorDetail() {
  const { id } = useParams();
  const [row, setRow] = useState<(Observation & { accountId?: string; notes?: string | null }) | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest(`/competitor-observations/${id}`).then((res) => setRow(res.data as Observation)).catch((err: unknown) => setError(err instanceof Error ? err.message : 'Observation not found'));
  }, [id]);
  if (error) return <div className="crm-card empty" role="alert">{error}</div>;
  if (!row) return <div className="crm-card crm-skel" />;
  return (
    <section className="crm-card">
      <p className="crumbs"><Link to="/dashboard/competitors">Competitor intelligence</Link> / {row.competitorName}</p>
      <div className="crm-head"><h1>{row.competitorName}</h1><Link className="btn btn-outline" to={`/dashboard/competitors/${row.id}/edit`}>Edit</Link></div>
      <dl className="dl">
        <dt>Brand / range</dt><dd>{row.brandRange || '—'}</dd>
        <dt>Pricing</dt><dd>{row.pricingPosition}{row.pricingNote ? ` · ${row.pricingNote}` : ''}</dd>
        <dt>Lead time</dt><dd>{row.leadTime || '—'}</dd>
        <dt>Strengths</dt><dd>{row.strengths || '—'}</dd>
        <dt>Weaknesses</dt><dd>{row.weaknesses || '—'}</dd>
        <dt>Account</dt><dd>{row.accountName}</dd>
        <dt>Project</dt><dd>{row.projectName || '—'}</dd>
        <dt>Visit</dt><dd>{row.visitId ? <Link to={`/dashboard/visits/${row.visitId}`}>View visit</Link> : '—'}</dd>
        <dt>Observed</dt><dd>{row.observedOn}</dd>
        <dt>Recorded by</dt><dd>{row.recordedBy}</dd>
        <dt>Notes</dt><dd>{row.notes || '—'}</dd>
      </dl>
    </section>
  );
}

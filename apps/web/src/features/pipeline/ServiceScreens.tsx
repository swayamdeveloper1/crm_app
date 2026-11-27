import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ActivityHistory } from './ActivityHistory';
import { ListPager } from './ListPager';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { AccountSelect, OptionSelect } from '../../components/forms/LinkedSelects';
import { DataTable } from '../../components/crm/DataTable';
import { FilterPanel } from '../../components/crm/FilterPanel';
import { FormActions, FormSection } from '../../components/crm/FormSection';
import { EmptyState, ErrorState, LoadingState, Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { PICKER_CAP_MESSAGE, PICKER_PAGE_CAP } from '../../services/pages';

type Named = { id: string; label?: string; name?: string; code?: string; is_active?: boolean };
type Complaint = {
  id: string; complaintNo: string; subject: string; description?: string; impact?: string | null; status: string; accountId: string; accountName: string;
  priorityLabel?: string; categoryLabel?: string; receivedDate: string; responseHours?: number; resolutionHours?: number; slaPausedSeconds?: number;
  createdAt?: string; firstResponseAt?: string | null; firstResolvedAt?: string | null; responseDeadline?: string; resolutionDeadline?: string;
  responseState?: string; resolutionState?: string; slaNotices?: Array<{ kind: string; created_at: string }>;
  waitingReason?: string | null; nextReviewDate?: string | null; resolutionSummary?: string | null; assigneeName?: string;
  events?: Array<{ from_status: string | null; to_status: string; note: string | null; created_at: string }>;
};

const NEXT: Record<string, string[]> = {
  ASSIGNED: ['IN_PROGRESS'], IN_PROGRESS: ['WAITING', 'RESOLVED'], WAITING: ['IN_PROGRESS'], RESOLVED: ['CLOSURE_REQUESTED'],
  CLOSURE_REQUESTED: ['CLOSED', 'IN_PROGRESS'], CLOSED: ['REOPENED'], REOPENED: ['IN_PROGRESS']
};

function messageOf(error: unknown) { return error instanceof Error ? error.message : 'The request could not be completed'; }
function labelState(state?: string) {
  if (state === 'met') return 'Met';
  if (state === 'breached') return 'Breached';
  if (state === 'due_soon') return 'Due soon';
  return 'On track';
}

export function ComplaintsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<Complaint[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [sla, setSla] = useState(searchParams.get('sla') ?? '');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    if (sla) params.set('sla', sla);
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/complaints?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const body = res as { data: Complaint[]; pagination?: { totalPages: number; total: number } };
        setRows(body.data);
        setPages({ totalPages: body.pagination?.totalPages ?? 0, total: body.pagination?.total ?? body.data.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(messageOf(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, status, sla, page, attempt]);
  return (
    <>
      <p className="crumbs">Service</p>
      <div className="crm-head"><div><h1>Complaints and service requests</h1><p>Service records move through status changes. They are not deleted.</p></div></div>
      {can(user, 'complaints.write') ? <ComplaintForm onSaved={() => { setPage(1); setAttempt((current) => current + 1); }} /> : null}
      <FilterPanel>
        <label className="crm-search" style={{ maxWidth: 'none' }}><input aria-label="Search complaints" value={query} placeholder="Search by number or subject" onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
        <label>Status
          <select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {['ASSIGNED', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED', 'REOPENED'].map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label>Resolution clock
          <select aria-label="Resolution clock" value={sla} onChange={(event) => { setSla(event.target.value); setPage(1); }}>
            <option value="">All open and closed</option>
            <option value="breached">Currently past the resolution deadline</option>
          </select>
        </label>
      </FilterPanel>
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No complaints yet"><p>Service requests you register will be listed here.</p></EmptyState> : null}
      {rows && rows.length > 0 ? (
        <DataTable caption="Complaints and service requests"><thead><tr><th>Number</th><th>Subject</th><th>Account</th><th>Received</th><th>Status</th><th>Assignee</th><th className="col-actions">Actions</th></tr></thead><tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="b">{row.complaintNo}</td>
              <td><span className="clip" title={row.subject}>{row.subject}</span></td>
              <td>{row.accountName}</td>
              <td>{row.receivedDate ? String(row.receivedDate).slice(0, 10) : '—'}</td>
              <td><StatusBadge value={row.status} /></td>
              <td>{row.assigneeName}</td>
              <td className="col-actions"><RowActions viewTo={`/dashboard/complaints/${row.id}`} /></td>
            </tr>
          ))}
        </tbody></DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

function ComplaintForm({ onSaved }: { onSaved: () => void }) {
  const [accountId, setAccountId] = useState('');
  const [contactId, setContactId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assigneeUserId, setAssigneeUserId] = useState('');
  const [contacts, setContacts] = useState<Array<{ id: string; name: string }>>([]);
  const [projects, setProjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [linkStatus, setLinkStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [lists, setLists] = useState<Record<string, Named[]>>({});
  const [assignees, setAssignees] = useState<Array<{ id: string; name: string }>>([]);
  const [assigneeStatus, setAssigneeStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    apiRequest('/masters/reference').then((res) => setLists(res.data as Record<string, Named[]>)).catch(() => setLists({}));
    apiRequest('/complaints/lookups/assignees')
      .then((res) => { setAssignees(res.data as Array<{ id: string; name: string }>); setAssigneeStatus('ready'); })
      .catch(() => { setAssignees([]); setAssigneeStatus('error'); });
  }, []);
  useEffect(() => {
    if (!accountId) { setContacts([]); setProjects([]); setContactId(''); setProjectId(''); setLinkStatus('idle'); return; }
    setLinkStatus('loading');
    const loadLinks = async () => {
      const contacts: Array<{ id: string; name: string }> = [];
      const projects: Array<{ id: string; code: string; name: string }> = [];
      let page = 1;
      let contactPages = 1;
      let projectPages = 1;
      while (page <= Math.max(contactPages, projectPages) && page <= PICKER_PAGE_CAP) {
        const res = await apiRequest(`/complaints/lookups/accounts/${accountId}?page=${page}&pageSize=100`);
        const data = res.data as { contacts: Array<{ id: string; name: string }>; projects: Array<{ id: string; code: string; name: string }>; pagination: { contacts: { totalPages: number }; projects: { totalPages: number } } };
        contacts.push(...data.contacts);
        projects.push(...data.projects);
        contactPages = data.pagination.contacts.totalPages;
        projectPages = data.pagination.projects.totalPages;
        page += 1;
      }
      if (contactPages > PICKER_PAGE_CAP || projectPages > PICKER_PAGE_CAP) throw new Error(PICKER_CAP_MESSAGE);
      return { contacts, projects };
    };
    loadLinks().then((data) => {
      setContacts(data.contacts); setProjects(data.projects);
      setContactId((current) => (data.contacts.some((row) => row.id === current) ? current : ''));
      setProjectId((current) => (data.projects.some((row) => row.id === current) ? current : ''));
      setLinkStatus('ready');
    }).catch((err: unknown) => { setContacts([]); setProjects([]); setContactId(''); setProjectId(''); setNotice(err instanceof Error ? err.message : 'Account links could not be loaded'); setLinkStatus('error'); });
  }, [accountId]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setNotice(''); setErrors({});
    setSaving(true);
    try {
      const res = await apiRequest('/complaints', {
        method: 'POST',
        body: JSON.stringify({
          accountId, contactId: contactId || null, projectId: projectId || null,
          categoryId: String(form.get('categoryId') ?? ''), priorityId: String(form.get('priorityId') ?? ''),
          assigneeUserId: assigneeUserId || null, subject: String(form.get('subject') ?? ''),
          description: String(form.get('description') ?? ''), impact: String(form.get('impact') ?? ''), receivedDate: String(form.get('receivedDate') ?? '')
        })
      });
      const saved = res.data as { complaintNo: string };
      setNoticeTone('ok');
      setNotice(`Complaint ${saved.complaintNo} registered.`);
      event.currentTarget.reset();
      setAccountId(''); setContactId(''); setProjectId(''); setAssigneeUserId('');
      onSaved();
    } catch (err: unknown) {
      const error = err as Error & { errors?: Record<string, string> };
      if (error.errors) setErrors(error.errors);
      setNoticeTone('bad');
      setNotice(messageOf(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="form-stack" onSubmit={submit} style={{ marginBottom: 16 }}>
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      <FormSection title="Customer" description="Choose the account this service request belongs to.">
        <AccountSelect value={accountId} onChange={setAccountId} source="complaints" />
        {errors.accountId ? <p className="text-danger">{errors.accountId}</p> : null}
        <div className="crm-grid g2">
          <OptionSelect label="Contact" placeholder="Select a contact" value={contactId} selectedLabel={contacts.find((row) => row.id === contactId)?.name ?? ''} options={contacts.map((row) => ({ id: row.id, label: row.name }))} status={accountId ? linkStatus : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no active contacts." errorText="Contacts could not be loaded." onSelect={setContactId} onClear={() => setContactId('')} />
          <OptionSelect label="Project" placeholder="Select a project" value={projectId} selectedLabel={projects.find((row) => row.id === projectId) ? `${projects.find((row) => row.id === projectId)?.code} · ${projects.find((row) => row.id === projectId)?.name}` : ''} options={projects.map((row) => ({ id: row.id, label: row.name, hint: row.code }))} status={accountId ? linkStatus : 'idle'} disabled={!accountId} disabledText="Select an account first" emptyText="This account has no active projects." errorText="Projects could not be loaded." onSelect={setProjectId} onClear={() => setProjectId('')} />
        </div>
      </FormSection>
      <FormSection title="Request details" description="Category, priority, subject, and description are required.">
        <div className="crm-grid g2">
          <label className="crm-field"><span>Category<abbr className="req" title="Required">*</abbr></span>
            <select name="categoryId" defaultValue="" aria-invalid={Boolean(errors.categoryId)}>{(lists.complaint_categories ?? []).filter((row) => row.is_active !== false).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</select>
            {errors.categoryId ? <span className="text-danger">{errors.categoryId}</span> : null}
          </label>
          <label className="crm-field"><span>Priority<abbr className="req" title="Required">*</abbr></span>
            <select name="priorityId" defaultValue="" aria-invalid={Boolean(errors.priorityId)}>{(lists.complaint_priorities ?? []).filter((row) => row.is_active !== false).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</select>
            {errors.priorityId ? <span className="text-danger">{errors.priorityId}</span> : null}
          </label>
        </div>
        <OptionSelect label="Assigned employee" placeholder="Select a service executive" value={assigneeUserId} selectedLabel={assignees.find((row) => row.id === assigneeUserId)?.name ?? ''} options={assignees.map((row) => ({ id: row.id, label: row.name }))} status={assigneeStatus} emptyText="No active service executives are available." errorText="Employees could not be loaded." onSelect={setAssigneeUserId} onClear={() => setAssigneeUserId('')} />
        <label className="crm-field"><span>Subject<abbr className="req" title="Required">*</abbr></span><input name="subject" aria-label="Subject" placeholder="Briefly describe the customer's issue" aria-invalid={Boolean(errors.subject)} />{errors.subject ? <span className="text-danger">{errors.subject}</span> : null}</label>
        <label className="crm-field"><span>Description<abbr className="req" title="Required">*</abbr></span><textarea name="description" aria-label="Description" placeholder="Describe what happened and what the customer expects" aria-invalid={Boolean(errors.description)} />{errors.description ? <span className="text-danger">{errors.description}</span> : null}</label>
        <label className="crm-field">Impact<textarea name="impact" placeholder="How is this affecting the customer or the site?" aria-invalid={Boolean(errors.impact)} />{errors.impact ? <span className="text-danger">{errors.impact}</span> : null}</label>
        <label className="crm-field"><span>Received date<abbr className="req" title="Required">*</abbr></span><input name="receivedDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} aria-invalid={Boolean(errors.receivedDate)} />{errors.receivedDate ? <span className="text-danger">{errors.receivedDate}</span> : null}</label>
      </FormSection>
      <FormActions>
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save complaint'}</button>
      </FormActions>
    </form>
  );
}

export function ComplaintDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [row, setRow] = useState<Complaint | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = () => apiRequest(`/complaints/${id}`).then((res) => setRow(res.data as Complaint)).catch((err: unknown) => setError(messageOf(err)));
  useEffect(() => { load(); }, [id]);
  const move = async (status: string) => {
    try {
      await apiRequest(`/complaints/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, note }) });
      setNotice(`Status is now ${status}.`);
      setNote('');
      load();
    } catch (err: unknown) { setNotice(messageOf(err)); }
  };
  if (error) return <div className="crm-card empty" role="alert"><p>{error}</p></div>;
  if (!row) return <div className="crm-card crm-skel" aria-busy="true" />;
  const pausedHours = Math.round((row.slaPausedSeconds ?? 0) / 360) / 10;
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/complaints">Complaints</Link> / {row.complaintNo}</p>
      <div className="crm-head"><div><h1>{row.subject}</h1><p>{row.complaintNo} · {row.status} · {row.accountName}</p></div></div>
      {notice ? <p role="status">{notice}</p> : null}
      <section className="crm-card">
        <p>{row.description}</p>
        <dl className="dl" style={{ marginTop: 12 }}>
          <dt>Category</dt><dd>{row.categoryLabel}</dd>
          <dt>Priority</dt><dd>{row.priorityLabel}</dd>
          <dt>Received</dt><dd>{row.receivedDate}</dd>
          <dt>Response target</dt><dd>{row.responseHours} hours · {labelState(row.responseState)}{row.responseDeadline ? ` · ${new Date(row.responseDeadline).toLocaleString()}` : ''}</dd>
          <dt>Resolution target</dt><dd>{row.resolutionHours} hours · {labelState(row.resolutionState)}{row.resolutionDeadline ? ` · ${new Date(row.resolutionDeadline).toLocaleString()}` : ''}</dd>
          <dt>First response</dt><dd>{row.firstResponseAt ? new Date(row.firstResponseAt).toLocaleString() : 'Not yet'}</dd>
          <dt>Resolved</dt><dd>{row.firstResolvedAt ? new Date(row.firstResolvedAt).toLocaleString() : 'Not yet'}</dd>
          <dt>Paused while waiting</dt><dd>{pausedHours} hours</dd>
          <dt>Waiting reason</dt><dd>{row.waitingReason ?? 'None'}</dd>
          <dt>Next review</dt><dd>{row.nextReviewDate ?? 'None'}</dd>
        </dl>
        <p className="small muted" style={{ marginTop: 12 }}>SLA uses elapsed clock time. Time spent in Waiting is subtracted. Entering Waiting sets the next review to seven days ahead and requires a note. There is no business-hours calendar. Closure is requested by the assignee and confirmed by an administrator.</p>
      </section>
      {can(user, 'complaints.write') ? (
        <section className="crm-card" style={{ marginTop: 16 }}>
          <h3>Update status</h3>
          <label className="crm-field">Note<textarea value={note} placeholder="Explain what changed. Waiting needs a note of at least 8 characters." onChange={(event) => setNote(event.target.value)} /></label>
          <div className="crm-row">{(NEXT[row.status] ?? []).map((status) => <button className="btn btn-outline" key={status} type="button" onClick={() => move(status)}>{status.replaceAll('_', ' ')}</button>)}</div>
        </section>
      ) : null}
      {row.slaNotices?.length ? <section className="crm-card" style={{ marginTop: 16 }}><h3>SLA alerts</h3>{row.slaNotices.map((notice) => <p key={notice.kind}>{new Date(notice.created_at).toLocaleString()} · {notice.kind.replaceAll('_', ' ')}</p>)}</section> : null}
      {row.events?.length ? <section className="crm-card" style={{ marginTop: 16 }}><h3>History</h3>{row.events.map((event, index) => <p key={index}>{new Date(event.created_at).toLocaleString()} · {event.from_status ?? 'Start'} → {event.to_status}{event.note ? ` — ${event.note}` : ''}</p>)}</section> : null}
      <ActivityHistory accountId={row.accountId} complaintId={row.id} />
      <DocumentsPanel parentType="COMPLAINT" parentId={row.id} />
    </>
  );
}

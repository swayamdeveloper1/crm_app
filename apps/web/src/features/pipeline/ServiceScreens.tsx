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
import { formatMoney } from '../../lib/money';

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

type Report = {
  sales: null | {
    currencyCode?: string | null;
    pipeline: Array<{ code: string; label?: string; count: number; value: string }>;
    tasks: { open: number; overdue: number; overdue_enquiry_follow_ups?: number };
    quotations: Array<{ status: string; count: number; value: string }>;
    enquiries: Array<{ status: string; count: number }>;
    enquirySources?: Array<{ label: string; count: number }>;
    enquiryCategories?: Array<{ label: string; count: number }>;
    owners?: Array<{ owner: string; count: number; value: string }>;
    activities?: { count: number };
    openPipeline?: { value: string; count: number };
    openByOwner?: Array<{ owner: string; count: number; value: string }>;
    openByTeam?: Array<{ team: string; count: number; value: string }>;
    ageing?: Array<{ stage: string; count: number; average_days: string }>;
    expectedClosure?: Array<{ period: string; count: number; value: string }>;
    performance?: { won: number; lost: number; wonExpectedValue: string; lostExpectedValue: string; conversionRate: number | null; averageClosureHours: string };
    forecast?: { months: Array<{ period: string; count: number; expected_value: string; weighted_value: string }>; stages: Array<{ stage: string; count: number; expected_value: string; weighted_value: string }>; owners: Array<{ owner: string; count: number; expected_value: string; weighted_value: string }>; wonExpectedValue: { won_expected_value: string; count: number } };
    enquiryOwners?: Array<{ owner: string; owned: number; assigned: number; qualified: number }>;
    opportunitiesCreated?: Array<{ creator: string; count: number }>;
    activityOwners?: Array<{ owner: string; count: number }>;
    visitsCompleted?: Array<{ assignee: string; count: number }>;
    overdueFollowUps?: Array<{ assignee: string; count: number }>;
    taskStatuses?: Array<{ status: string; count: number }>;
    taskAssignees?: Array<{ assignee: string; count: number }>;
    taskTeams?: Array<{ team: string; count: number }>;
    taskCompletionRate?: number | null;
    followUps?: { upcoming: number; overdue: number; completed: number; completionRate: number | null };
    activityTypes?: Array<{ label: string; count: number }>;
    activityAccounts?: Array<{ account: string; count: number }>;
    activityProjects?: Array<{ project: string; count: number }>;
    lostReasons?: Array<{ reason: string; count: number; value: string }>;
    lostOwners?: Array<{ owner: string; count: number; value: string }>;
    lostTeams?: Array<{ team: string; count: number; value: string }>;
    lostPeriods?: Array<{ period: string; count: number; value: string }>;
    lostQuarters?: Array<{ period: string; count: number; value: string }>;
    competitors?: Array<{ competitor: string; count: number; value: string }>;
  };
  work?: null | {
    taskStatuses?: Array<{ status: string; count: number }>;
    taskCompletionRate?: number | null;
    followUps?: { upcoming: number; overdue: number; completed: number; completionRate: number | null };
    activityTypes?: Array<{ label: string; count: number }>;
  };
  service: null | {
    complaints: Array<{ status: string; count: number }>;
    open?: number; overdue?: number; resolved?: number; responseBreaches?: number; resolutionBreaches?: number;
    responseAttainment?: number | null; resolutionAttainment?: number | null; averageResponseHours?: string; averageResolutionHours?: string;
    priorities?: Array<{ priority: string; count: number }>; assignees?: Array<{ assignee: string; count: number }>; teams?: Array<{ team: string; count: number }>;
  };
};

export function ReportsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [opportunityStatus, setOpportunityStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [attempt, setAttempt] = useState(0);
  const load = (nextFrom = from, nextTo = to, nextStatus = opportunityStatus) => {
    const params = new URLSearchParams();
    if (nextFrom) params.set('from', nextFrom);
    if (nextTo) params.set('to', nextTo);
    if (nextStatus) params.set('status', nextStatus);
    apiRequest(`/reports/summary?${params.toString()}`).then((res) => setReport(res.data as Report)).catch((err: unknown) => setError(messageOf(err)));
  };
  useEffect(() => { load(); }, [attempt]);
  if (error) return <><p className="crumbs">Insights</p><div className="crm-head"><div><h1>Reports</h1><p>Counts come from records you are allowed to see.</p></div></div><ErrorState message={error} onRetry={() => { setError(''); setReport(null); setAttempt((current) => current + 1); }} /></>;
  if (!report) return <><p className="crumbs">Insights</p><h1>Reports</h1><div className="crm-card crm-skel" aria-busy="true" /></>;
  const sales = report.sales;
  const currency = sales?.currencyCode ?? null;
  const enquiries = (sales?.enquiries ?? []).filter((row) => !status || row.status === status);
  return (
    <>
      <p className="crumbs">Insights</p>
      <div className="crm-head"><div><h1>Reports</h1><p>Counts come from records you are allowed to see.</p></div></div>
      {!sales && !report.service && !report.work ? <div className="crm-card empty"><p>No report is available for this role.</p></div> : null}
      {report.work ? (
        <div className="crm-grid g2">
          <section className="crm-card"><h3>Your tasks</h3><p>Completion rate: {report.work.taskCompletionRate == null ? '—' : `${report.work.taskCompletionRate}%`}</p><CountTable rows={report.work.taskStatuses ?? []} labelKey="status" /></section>
          <section className="crm-card"><h3>Your follow-ups</h3><p>Upcoming {report.work.followUps?.upcoming ?? 0} · Overdue {report.work.followUps?.overdue ?? 0} · Completed {report.work.followUps?.completed ?? 0}</p></section>
          <section className="crm-card"><h3>Your activities</h3><CountTable rows={(report.work.activityTypes ?? []).map((row) => ({ type: row.label, count: row.count }))} labelKey="type" /></section>
        </div>
      ) : null}
      {sales ? (
        <>
          <form className="crm-row" onSubmit={(event) => { event.preventDefault(); load(); }}>
            <label className="crm-field">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="crm-field">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
            <label className="crm-field">Opportunity status
              <select value={opportunityStatus} onChange={(event) => setOpportunityStatus(event.target.value)}>
                <option value="">All</option>
                <option value="OPEN">Open</option>
                <option value="WON">Won</option>
                <option value="LOST">Lost</option>
              </select>
            </label>
            <button className="btn btn-outline" type="submit">Apply filters</button>
          </form>
          <p className="small muted">Dates use the organization timezone. Closed results use the closure time. The forecast uses the expected close date. Complaint figures use the creation time. Overdue follow-ups stay current. Expected value and accepted quotation totals are shown separately.</p>
          <div className="crm-grid g4">
            <article className="crm-card kpi"><span className="lbl">Open pipeline</span><span className="val">{sales.openPipeline?.count ?? 0}</span><span className="small">{formatMoney(currency, sales.openPipeline?.value ?? 0)} expected</span></article>
            <article className="crm-card kpi"><span className="lbl">Won expected value</span><span className="val">{sales.performance?.won ?? 0}</span><span className="small">{formatMoney(currency, sales.performance?.wonExpectedValue ?? 0)}</span></article>
            <article className="crm-card kpi"><span className="lbl">Lost expected value</span><span className="val">{sales.performance?.lost ?? 0}</span><span className="small">{formatMoney(currency, sales.performance?.lostExpectedValue ?? 0)}</span></article>
            <article className="crm-card kpi"><span className="lbl">Conversion</span><span className="val">{sales.performance?.conversionRate == null ? '—' : `${sales.performance.conversionRate}%`}</span><span className="small">{sales.performance?.averageClosureHours ?? '0.00'} hours to close</span></article>
          </div>
          <section className="crm-card" style={{ marginTop: 16 }}><h3>Opportunity pipeline</h3><CountTable rows={sales.pipeline} labelKey="label" extraKey="value" money currency={currency} /></section>
          <div className="crm-grid g2" style={{ marginTop: 16 }}>
            <section className="crm-card"><h3>Open pipeline by owner</h3><CountTable rows={sales.openByOwner ?? []} labelKey="owner" extraKey="value" money currency={currency} /></section>
            <section className="crm-card"><h3>Open pipeline by team</h3><CountTable rows={sales.openByTeam ?? []} labelKey="team" extraKey="value" money currency={currency} /></section>
          </div>
          <section className="crm-card" style={{ marginTop: 16 }}><h3>Age in the current stage</h3><p className="small muted">Average days since the latest move into the current stage, or since creation when there is no stage history. Open opportunities only.</p><CountTable rows={(sales.ageing ?? []).map((row) => ({ stage: row.stage, count: row.count, value: `${row.average_days} days` }))} labelKey="stage" extraKey="value" /></section>
          <section className="crm-card" style={{ marginTop: 16 }}><h3>Expected closure month</h3><CountTable rows={sales.expectedClosure ?? []} labelKey="period" extraKey="value" money currency={currency} /></section>
          <section className="crm-card" style={{ marginTop: 16 }}>
            <h3>Revenue forecast</h3>
            <p className="small muted">Weighted value is expected value multiplied by the opportunity probability. It is not an accepted quotation total. Won expected value below is recorded only after an opportunity is won.</p>
            <p>Won expected value in this period: {formatMoney(currency, sales.forecast?.wonExpectedValue?.won_expected_value ?? 0)} across {sales.forecast?.wonExpectedValue?.count ?? 0} opportunities.</p>
            <h4>By expected close month</h4>
            <ForecastTable rows={sales.forecast?.months ?? []} labelKey="period" currency={currency} />
            <h4>By stage</h4>
            <ForecastTable rows={sales.forecast?.stages ?? []} labelKey="stage" currency={currency} />
            <h4>By owner</h4>
            <ForecastTable rows={sales.forecast?.owners ?? []} labelKey="owner" currency={currency} />
          </section>
          <div className="crm-grid g2" style={{ marginTop: 16 }}>
            <section className="crm-card"><h3>Enquiries by owner</h3><p className="small muted">Owned is every enquiry. Assigned is the enquiry status. Qualified includes converted enquiries.</p>{(sales.enquiryOwners ?? []).length === 0 ? <p className="muted">Nothing to report yet.</p> : <div className="tbl-wrap"><table><thead><tr><th>Owner</th><th>Owned</th><th>Assigned</th><th>Qualified</th></tr></thead><tbody>{sales.enquiryOwners?.map((row) => <tr key={row.owner}><td>{row.owner}</td><td>{row.owned}</td><td>{row.assigned}</td><td>{row.qualified}</td></tr>)}</tbody></table></div>}</section>
            <section className="crm-card"><h3>Opportunities created</h3><CountTable rows={(sales.opportunitiesCreated ?? []).map((row) => ({ creator: row.creator, count: row.count }))} labelKey="creator" /></section>
            <section className="crm-card"><h3>Activities logged</h3><p className="small muted">This counts recorded activities. It is not a sales result.</p><CountTable rows={sales.activityOwners ?? []} labelKey="owner" /></section>
            <section className="crm-card"><h3>Visits completed</h3><CountTable rows={sales.visitsCompleted ?? []} labelKey="assignee" /></section>
            <section className="crm-card"><h3>Follow-ups overdue now</h3><CountTable rows={sales.overdueFollowUps ?? []} labelKey="assignee" /></section>
            <section className="crm-card"><h3>Tasks by status</h3><p className="small muted">Completion rate counts completed tasks against open, in progress, and completed tasks. Cancelled tasks stay in the status list and are left out of the rate.</p><p>Completion rate: {sales.taskCompletionRate == null ? '—' : `${sales.taskCompletionRate}%`}</p><CountTable rows={sales.taskStatuses ?? []} labelKey="status" /></section>
            <section className="crm-card"><h3>Tasks by assignee</h3><CountTable rows={sales.taskAssignees ?? []} labelKey="assignee" /></section>
            <section className="crm-card"><h3>Tasks by team</h3><CountTable rows={sales.taskTeams ?? []} labelKey="team" /></section>
            <section className="crm-card"><h3>Follow-up tasks</h3><p>Upcoming {sales.followUps?.upcoming ?? 0} · Overdue {sales.followUps?.overdue ?? 0} · Completed {sales.followUps?.completed ?? 0} · Completion rate {sales.followUps?.completionRate == null ? '—' : `${sales.followUps.completionRate}%`}</p></section>
            <section className="crm-card"><h3>Activities by type</h3><CountTable rows={(sales.activityTypes ?? []).map((row) => ({ type: row.label, count: row.count }))} labelKey="type" /></section>
            <section className="crm-card"><h3>Activities by account</h3><CountTable rows={sales.activityAccounts ?? []} labelKey="account" /></section>
            <section className="crm-card"><h3>Activities by project</h3><CountTable rows={sales.activityProjects ?? []} labelKey="project" /></section>
          </div>
          <section className="crm-card" style={{ marginTop: 16 }}><h3>Quotations</h3><CountTable rows={sales.quotations} labelKey="status" extraKey="value" money currency={currency} /></section>
          <section className="crm-card" style={{ marginTop: 16 }}>
            <h3>Enquiries by status</h3>
            <label className="crm-field">Status filter
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">All statuses</option>
                {(sales.enquiries ?? []).map((row) => <option key={row.status}>{row.status}</option>)}
              </select>
            </label>
            <CountTable rows={enquiries} labelKey="status" />
          </section>
          <div className="crm-grid g2" style={{ marginTop: 16 }}>
            <section className="crm-card"><h3>Enquiries by source</h3><CountTable rows={sales.enquirySources ?? []} labelKey="label" /></section>
            <section className="crm-card"><h3>Enquiries by category</h3><CountTable rows={sales.enquiryCategories ?? []} labelKey="label" /></section>
          </div>
          <section className="crm-card" style={{ marginTop: 16 }}><h3>Pipeline by owner</h3><CountTable rows={sales.owners ?? []} labelKey="owner" extraKey="value" money currency={currency} /></section>
          <section className="crm-card" style={{ marginTop: 16 }}>
            <h3>Lost opportunities</h3>
            <p className="small muted">Value is the opportunity expected value, not a quotation total.</p>
            <h4>By reason</h4><CountTable rows={sales.lostReasons ?? []} labelKey="reason" extraKey="value" money currency={currency} />
            <h4>By owner</h4><CountTable rows={sales.lostOwners ?? []} labelKey="owner" extraKey="value" money currency={currency} />
            <h4>By team</h4><CountTable rows={sales.lostTeams ?? []} labelKey="team" extraKey="value" money currency={currency} />
            <h4>By month</h4><CountTable rows={sales.lostPeriods ?? []} labelKey="period" extraKey="value" money currency={currency} />
            <h4>By quarter</h4><CountTable rows={sales.lostQuarters ?? []} labelKey="period" extraKey="value" money currency={currency} />
            <h4>By competitor</h4><CountTable rows={sales.competitors ?? []} labelKey="competitor" extraKey="value" money currency={currency} />
          </section>
        </>
      ) : null}
      {report.service ? (
        <section className="crm-card" style={{ marginTop: 16 }}>
          <h3>Service requests</h3>
          <CountTable rows={report.service.complaints} labelKey="status" />
          <div className="crm-grid g4" style={{ marginTop: 12 }}>
            <article className="crm-card kpi"><span className="lbl">Open</span><span className="val">{report.service.open ?? 0}</span></article>
            <article className="crm-card kpi"><span className="lbl">Resolved</span><span className="val">{report.service.resolved ?? 0}</span></article>
            <article className="crm-card kpi"><span className="lbl">Currently overdue</span><span className="val">{report.service.overdue ?? 0}</span></article>
            <article className="crm-card kpi"><span className="lbl">Response attainment</span><span className="val">{report.service.responseAttainment == null ? '—' : `${report.service.responseAttainment}%`}</span></article>
            <article className="crm-card kpi"><span className="lbl">Resolution attainment</span><span className="val">{report.service.resolutionAttainment == null ? '—' : `${report.service.resolutionAttainment}%`}</span></article>
          </div>
          <p className="small muted">Historical response breaches {report.service.responseBreaches ?? 0}. Historical resolution breaches {report.service.resolutionBreaches ?? 0}. Average response {report.service.averageResponseHours ?? '0.00'} hours. Average resolution {report.service.averageResolutionHours ?? '0.00'} hours. Currently overdue counts unresolved complaints past the live resolution deadline. A historical breach stays counted after the complaint is resolved.</p>
          <h4>By priority</h4><CountTable rows={report.service.priorities ?? []} labelKey="priority" />
          <h4>By assignee</h4><CountTable rows={report.service.assignees ?? []} labelKey="assignee" />
          <h4>By team</h4><CountTable rows={report.service.teams ?? []} labelKey="team" />
        </section>
      ) : null}
    </>
  );
}

function ForecastTable({ rows, labelKey, currency }: { rows: Array<Record<string, string | number>>; labelKey: string; currency: string | null }) {
  if (rows.length === 0) return <p className="muted">Nothing to report yet.</p>;
  return <div className="tbl-wrap"><table><thead><tr><th>Item</th><th>Count</th><th>Expected value</th><th>Weighted forecast</th></tr></thead><tbody>
    {rows.map((row) => <tr key={String(row[labelKey])}><td>{String(row[labelKey] ?? '')}</td><td>{String(row.count)}</td><td>{formatMoney(currency, row.expected_value)}</td><td>{formatMoney(currency, row.weighted_value)}</td></tr>)}
  </tbody></table></div>;
}

function CountTable({ rows, labelKey, extraKey, money, currency }: { rows: Array<Record<string, string | number>>; labelKey: string; extraKey?: string; money?: boolean; currency?: string | null }) {
  if (rows.length === 0) return <p className="muted">Nothing to report yet.</p>;
  return <div className="tbl-wrap"><table><thead><tr><th>Item</th><th>Count</th>{extraKey ? <th>Value</th> : null}</tr></thead><tbody>
    {rows.map((row) => <tr key={String(row[labelKey])}><td>{String(row[labelKey] ?? '')}</td><td>{String(row.count ?? '')}</td>{extraKey ? <td>{money ? formatMoney(currency, row[extraKey]) : String(row[extraKey] ?? '')}</td> : null}</tr>)}
  </tbody></table></div>;
}

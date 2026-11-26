import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiFile, apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ActivityHistory, FollowUpList } from './ActivityHistory';
import { ListPager } from './ListPager';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { AccountSelect, OptionSelect } from '../../components/forms/LinkedSelects';
import { DataTable } from '../../components/crm/DataTable';
import { FilterPanel } from '../../components/crm/FilterPanel';
import { FormActions, FormSection } from '../../components/crm/FormSection';
import { EmptyState, ErrorState, LoadingState } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { StatusBadge } from '../../components/crm/StatusBadge';
import { statusLabel } from '../../components/crm/statusTone';
import { formatWhen } from '../../lib/formatWhen';

type Named = { id: string; name?: string; fullName?: string; label?: string; code?: string; projectCode?: string; is_active?: boolean };
type Opportunity = {
  id: string; opportunityNo: string; title: string; description: string | null; status: string; stageCode: string; stageLabel: string;
  accountId: string; accountName: string; contactId: string | null; projectId: string | null; expectedValue: string | null; currencyCode: string | null;
  probability: number; expectedCloseDate: string | null; ownerName: string; nextFollowUpAt: string | null; nextActionWaivedReason: string | null;
  productInterest: string | null; stageHistory?: Array<{ created_at: string; from_code: string | null; to_code: string }>;
  closedAt?: string | null; closureNote?: string | null; competitorName?: string | null; lossReasonLabel?: string | null;
  projectName?: string | null; projectCode?: string | null; projectOwnerName?: string | null; wonExceptionReason?: string | null;
  acceptedQuotation?: { id: string; quotationNo: string; grandTotal: string; currencyCode: string } | null;
};
type QuoteLine = { product_id?: string; description: string; quantity: string; rate: string; discount_pct: string; line_total: string; line_no: number };
type Quotation = {
  id: string; quotationNo: string; revision: number; status: string; accountId: string; accountName: string; opportunityId: string; opportunityNo: string;
  currencyCode: string; subtotal: string; discountTotal: string; taxTotal: string; grandTotal: string; quoteDate: string; validUntil: string | null;
  lines: QuoteLine[]; decisions: Array<{ action: string; remarks: string | null; created_at: string }>; exceedsDiscountPolicy?: boolean; discountLimit?: string | null;
  createdBy?: string; ownerUserId?: string;
};
type Task = {
  id: string; title: string; description: string | null; status: string; dueAt: string; assigneeName: string; assigneeUserId: string; priorityId: string;
  accountId: string; contactId: string | null; projectId: string | null; enquiryId: string | null; opportunityId: string | null; complaintId: string | null;
  source: string; overdue: boolean; priorityLabel?: string; events?: Array<{ from_status: string | null; to_status: string; created_at: string }>;
};

const NEXT_STAGE: Record<string, string[]> = {
  QUALIFICATION: ['NEEDS_ANALYSIS', 'LOST'], NEEDS_ANALYSIS: ['PROPOSAL', 'LOST'], PROPOSAL: ['NEGOTIATION', 'LOST'], NEGOTIATION: ['WON', 'LOST']
};
const TASK_NEXT: Record<string, string[]> = { OPEN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };

function messageOf(error: unknown) { return error instanceof Error ? error.message : 'The request could not be completed'; }
function dateInput(value: string | null) { return value ? String(value).slice(0, 10) : ''; }
function dateTimeInput(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function useReference() {
  const [lists, setLists] = useState<Record<string, Named[]>>({});
  useEffect(() => { apiRequest('/masters/reference').then((res) => setLists(res.data as Record<string, Named[]>)).catch(() => setLists({})); }, []);
  return lists;
}

function AccountPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return <AccountSelect value={value} onChange={onChange} />;
}

function RelatedPickers({ accountId, contactId, projectId, onContact, onProject }: { accountId: string; contactId: string; projectId: string; onContact: (id: string) => void; onProject: (id: string) => void }) {
  const [contacts, setContacts] = useState<Named[]>([]);
  const [projects, setProjects] = useState<Named[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    if (!accountId) {
      setContacts([]);
      setProjects([]);
      setStatus('idle');
      onContact('');
      onProject('');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    Promise.all([
      collectPages<Named>(`/contacts?accountId=${accountId}&isActive=true&sort=fullName&direction=asc`),
      collectPages<Named>(`/projects?accountId=${accountId}&isActive=true&sort=name&direction=asc`)
    ]).then(([nextContacts, nextProjects]) => {
      if (cancelled) return;
      setContacts(nextContacts);
      setProjects(nextProjects);
      setLoadError('');
      if (contactId && !nextContacts.some((row) => row.id === contactId)) onContact('');
      if (projectId && !nextProjects.some((row) => row.id === projectId)) onProject('');
      setStatus('ready');
    }).catch((err: unknown) => {
      if (cancelled) return;
      setContacts([]);
      setProjects([]);
      onContact('');
      onProject('');
      setLoadError(err instanceof Error ? err.message : 'Related records could not be loaded');
      setStatus('error');
    });
    return () => { cancelled = true; };
  }, [accountId]);
  const contact = contacts.find((row) => row.id === contactId);
  const project = projects.find((row) => row.id === projectId);
  return (
    <>
      <OptionSelect
        label="Contact"
        placeholder="Select a contact"
        value={contactId}
        selectedLabel={contact?.fullName || contact?.name || ''}
        options={contacts.map((row) => ({ id: row.id, label: row.fullName || row.name || 'Contact' }))}
        status={accountId ? status : 'idle'}
        disabled={!accountId}
        disabledText="Select an account first"
        emptyText="This account has no active contacts."
        errorText={loadError || 'Contacts could not be loaded.'}
        onSelect={onContact}
        onClear={() => onContact('')}
      />
      <OptionSelect
        label="Project"
        placeholder="Select a project"
        value={projectId}
        selectedLabel={project ? `${project.projectCode ? `${project.projectCode} · ` : ''}${project.name ?? ''}` : ''}
        options={projects.map((row) => ({ id: row.id, label: row.name || 'Project', hint: row.projectCode }))}
        status={accountId ? status : 'idle'}
        disabled={!accountId}
        disabledText="Select an account first"
        emptyText="This account has no active projects."
        errorText={loadError || 'Projects could not be loaded.'}
        onSelect={onProject}
        onClear={() => onProject('')}
      />
    </>
  );
}

export function OpportunitiesPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [stage, setStage] = useState(searchParams.get('stage') ?? '');
  const [closeFrom, setCloseFrom] = useState('');
  const [closeTo, setCloseTo] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'table' | 'board'>('table');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    if (stage) params.set('stage', stage);
    if (closeFrom) params.set('closeFrom', closeFrom);
    if (closeTo) params.set('closeTo', closeTo);
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/opportunities?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const body = res as { data: Opportunity[]; pagination?: { totalPages: number; total: number } };
        setRows(body.data);
        setPages({ totalPages: body.pagination?.totalPages ?? 0, total: body.pagination?.total ?? body.data.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(messageOf(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, status, stage, closeFrom, closeTo, page, attempt]);
  const stages = ['QUALIFICATION', 'NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
  return (
    <>
      <p className="crumbs">Sales</p>
      <div className="crm-head"><div><h1>Opportunities</h1><p>Open opportunities can be edited. Won and lost opportunities stay on record.</p></div>{can(user, 'opportunities.write') ? <Link className="btn btn-primary" to="/dashboard/opportunities/new">Add opportunity</Link> : null}</div>
      <FilterPanel>
        <label className="crm-search" style={{ maxWidth: 'none' }}><input aria-label="Search opportunities" value={query} placeholder="Search by number or title" onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
        <label>Status
          <select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="WON">Won</option>
            <option value="LOST">Lost</option>
          </select>
        </label>
        <label>Stage
          <select aria-label="Stage" value={stage} onChange={(event) => { setStage(event.target.value); setPage(1); }}>
            <option value="">All stages</option>
            {stages.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label>Expected close from<input type="date" value={closeFrom} onChange={(event) => { setCloseFrom(event.target.value); setPage(1); }} /></label>
        <label>Expected close to<input type="date" value={closeTo} onChange={(event) => { setCloseTo(event.target.value); setPage(1); }} /></label>
      </FilterPanel>
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        <button type="button" className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Board</button>
      </div>
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No opportunities yet"><p>Opportunities you add will be listed here.</p></EmptyState> : null}
      {rows && rows.length > 0 && view === 'table' ? (
        <DataTable caption="Opportunities">
          <thead><tr><th>Number</th><th>Title</th><th>Account</th><th>Stage</th><th>Status</th><th className="num">Value</th><th>Owner</th><th>Expected close</th><th className="col-actions">Actions</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="b">{row.opportunityNo}</td>
                <td><span className="clip" title={row.title}>{row.title}</span></td>
                <td>{row.accountName}</td>
                <td>{row.stageLabel}</td>
                <td><StatusBadge value={row.status} /></td>
                <td className="num">{row.expectedValue ? formatMoney(row.currencyCode, row.expectedValue) : '—'}</td>
                <td>{row.ownerName}</td>
                <td>{row.expectedCloseDate ? row.expectedCloseDate.slice(0, 10) : '—'}</td>
                <td className="col-actions">
                  <RowActions viewTo={`/dashboard/opportunities/${row.id}`} editTo={can(user, 'opportunities.write') && row.status === 'OPEN' ? `/dashboard/opportunities/${row.id}/edit` : undefined} />
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}
      {rows && rows.length > 0 && view === 'board' ? (
        <div className="kanban">
          {stages.map((column) => {
            const cards = rows.filter((row) => row.stageCode === column);
            return (
              <section className="col" key={column}>
                <div className="col-head"><span>{column.replaceAll('_', ' ')}</span><span>{cards.length}</span></div>
                {cards.map((row) => (
                  <div key={row.id}>
                    <Link className="opp" to={`/dashboard/opportunities/${row.id}`}>
                      <p className="b">{row.opportunityNo}</p>
                      <p>{row.title}</p>
                      <p className="small muted">{row.accountName} · {row.ownerName}</p>
                      <p className="small">{row.expectedValue ? formatMoney(row.currencyCode, row.expectedValue) : 'No value'}</p>
                      <p><StatusBadge value={row.status} /></p>
                      {row.closedAt ? <p className="small muted">Closed {new Date(row.closedAt).toLocaleDateString()}</p> : null}
                    </Link>
                    {can(user, 'opportunities.write') && row.status === 'OPEN' ? <div className="row-actions" style={{ marginTop: 6 }}><RowActions editTo={`/dashboard/opportunities/${row.id}/edit`} /></div> : null}
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

export function OpportunityForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [accountId, setAccountId] = useState('');
  const [contactId, setContactId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [interest, setInterest] = useState('');
  const [value, setValue] = useState('');
  const [probability, setProbability] = useState('10');
  const [closeDate, setCloseDate] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [waiver, setWaiver] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(Boolean(id));

  useEffect(() => {
    if (!id) return;
    apiRequest(`/opportunities/${id}`).then((res) => {
      const row = res.data as Opportunity;
      setAccountId(row.accountId); setContactId(row.contactId ?? ''); setProjectId(row.projectId ?? '');
      setTitle(row.title); setDescription(row.description ?? ''); setInterest(row.productInterest ?? '');
      setValue(row.expectedValue ?? ''); setProbability(String(row.probability)); setCloseDate(dateInput(row.expectedCloseDate));
      setFollowUp(dateTimeInput(row.nextFollowUpAt)); setWaiver(row.nextActionWaivedReason ?? '');
    }).catch((err: unknown) => setError(messageOf(err))).finally(() => setLoading(false));
  }, [id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest(id ? `/opportunities/${id}` : '/opportunities', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({
          accountId, contactId: contactId || null, projectId: projectId || null, title, description, productInterest: interest,
          expectedValue: value || null, probability: Number(probability), expectedCloseDate: closeDate || null,
          nextFollowUpAt: followUp ? new Date(followUp).toISOString() : null, nextActionWaivedReason: waiver || null
        })
      });
      const saved = res.data as Opportunity;
      navigate(`/dashboard/opportunities/${saved.id}`);
    } catch (err: unknown) { setError(messageOf(err)); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="crm-card crm-skel" aria-busy="true" />;
  return (
    <>
      <p className="crumbs">Sales / Opportunities</p>
      <div className="crm-head"><div><h1>{id ? 'Edit opportunity' : 'Add opportunity'}</h1><p>Fields marked * are required. Currency is taken from the organization when a value is saved.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="form-stack" onSubmit={submit}>
        <FormSection title="Customer details" description={id ? 'The account stays with this opportunity.' : 'Choose the account this opportunity belongs to.'}>
          {id ? null : <AccountPicker value={accountId} onChange={setAccountId} />}
          <RelatedPickers accountId={accountId} contactId={contactId} projectId={projectId} onContact={setContactId} onProject={setProjectId} />
        </FormSection>
        <FormSection title="Opportunity information">
          <label className="crm-field"><span>Title<abbr className="req" title="Required">*</abbr></span><input value={title} placeholder="Enter the sales opportunity name" onChange={(event) => setTitle(event.target.value)} required /></label>
          <label className="crm-field">Description<textarea value={description} placeholder="Describe the opportunity" onChange={(event) => setDescription(event.target.value)} /></label>
          <label className="crm-field">Product interest<input value={interest} placeholder="Which product or service is the customer considering?" onChange={(event) => setInterest(event.target.value)} /></label>
        </FormSection>
        <FormSection title="Value and follow-up" description="Set a follow-up, or explain why none is needed.">
          <div className="crm-grid g2">
            <label className="crm-field">Expected value<input value={value} placeholder="e.g. 25000" onChange={(event) => setValue(event.target.value)} /></label>
            <label className="crm-field">Probability<input value={probability} placeholder="Chance of winning, from 0 to 100" onChange={(event) => setProbability(event.target.value)} /></label>
            <label className="crm-field">Expected close date<input type="date" value={closeDate} onChange={(event) => setCloseDate(event.target.value)} /></label>
            <label className="crm-field">Next follow-up<input type="datetime-local" value={followUp} onChange={(event) => setFollowUp(event.target.value)} /></label>
          </div>
          <label className="crm-field">Why no follow-up is needed<textarea value={waiver} placeholder="Explain why no follow-up is needed" onChange={(event) => setWaiver(event.target.value)} /></label>
        </FormSection>
        <FormActions>
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save opportunity'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/opportunities/${id}` : '/dashboard/opportunities'}>Cancel</Link>
        </FormActions>
      </form>
    </>
  );
}

export function OpportunityDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const lists = useReference();
  const [row, setRow] = useState<Opportunity | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lossReasonId, setLossReasonId] = useState('');
  const [exception, setException] = useState('');
  const [closureNote, setClosureNote] = useState('');
  const [competitorName, setCompetitorName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projects, setProjects] = useState<Array<{ id: string; name: string; projectCode: string }>>([]);
  const [projectError, setProjectError] = useState('');
  const [pending, setPending] = useState<'WON' | 'LOST' | null>(null);
  const load = () => apiRequest(`/opportunities/${id}`).then((res) => setRow(res.data as Opportunity)).catch((err: unknown) => setError(messageOf(err)));
  useEffect(() => { load(); }, [id]);
  useEffect(() => {
    if (!row?.accountId) return;
    collectPages<{ id: string; name: string; projectCode: string }>(`/projects?accountId=${row.accountId}`)
      .then((rows) => { setProjects(rows); setProjectError(''); })
      .catch((err: unknown) => { setProjects([]); setProjectError(err instanceof Error ? err.message : 'Projects could not be loaded'); });
  }, [row?.accountId]);
  const move = async (stageCode: string) => {
    setNotice('');
    try {
      const res = await apiRequest(`/opportunities/${id}/stage`, { method: 'PATCH', body: JSON.stringify({ stageCode, lossReasonId: lossReasonId || null, wonExceptionReason: exception || null, closureNote: closureNote || null, competitorName: competitorName || null, projectId: projectId || null, projectName: projectName || null }) });
      setRow(res.data as Opportunity);
      setPending(null);
      setNotice(stageCode === 'WON' || stageCode === 'LOST' ? 'Closure recorded.' : `Stage is now ${stageCode}.`);
    } catch (err: unknown) { setNotice(messageOf(err)); }
  };
  if (error) return <div className="crm-card empty" role="alert"><p>{error}</p></div>;
  if (!row) return <div className="crm-card crm-skel" aria-busy="true" />;
  const next = NEXT_STAGE[row.stageCode] ?? [];
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/opportunities">Opportunities</Link> / {row.opportunityNo}</p>
      <div className="crm-head">
        <div><h1>{row.title}</h1><p>{row.opportunityNo} · {row.stageLabel} · {row.status}</p></div>
        <div className="crm-row">
          {can(user, 'opportunities.write') && row.status === 'OPEN' ? <Link className="btn btn-outline" to={`/dashboard/opportunities/${row.id}/edit`}>Edit</Link> : null}
          {can(user, 'quotations.write') ? <Link className="btn btn-primary" to={`/dashboard/quotations/new?opportunityId=${row.id}&accountId=${row.accountId}`}>New quotation</Link> : null}
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      <section className="crm-card">
        <dl className="dl">
          <dt>Account</dt><dd><Link to={`/dashboard/accounts/${row.accountId}`}>{row.accountName}</Link></dd>
          <dt>Value</dt><dd>{row.expectedValue ? formatMoney(row.currencyCode, row.expectedValue) : 'None'}</dd>
          <dt>Probability</dt><dd>{row.probability}%</dd>
          <dt>Expected close</dt><dd>{row.expectedCloseDate ?? 'None'}</dd>
          <dt>Owner</dt><dd>{row.ownerName}</dd>
          <dt>Next follow-up</dt><dd>{row.nextFollowUpAt ? new Date(row.nextFollowUpAt).toLocaleString() : row.nextActionWaivedReason ?? 'None'}</dd>
          {row.closedAt ? <><dt>Closed</dt><dd>{new Date(row.closedAt).toLocaleString()}</dd></> : null}
          {row.lossReasonLabel ? <><dt>Lost reason</dt><dd>{row.lossReasonLabel}</dd></> : null}
          {row.competitorName ? <><dt>Competitor</dt><dd>{row.competitorName}</dd></> : null}
          {row.closureNote ? <><dt>Closure note</dt><dd>{row.closureNote}</dd></> : null}
          {row.wonExceptionReason ? <><dt>Won without quotation</dt><dd>{row.wonExceptionReason}</dd></> : null}
          {row.acceptedQuotation ? <><dt>Accepted quotation</dt><dd>{row.acceptedQuotation.quotationNo} · {formatMoney(row.acceptedQuotation.currencyCode, row.acceptedQuotation.grandTotal)}</dd></> : null}
          {row.projectId ? <><dt>Delivery project</dt><dd>{row.projectCode ? `${row.projectCode} · ` : ''}{row.projectName ?? 'Linked'}{row.projectOwnerName ? ` · ${row.projectOwnerName}` : ''}</dd></> : null}
        </dl>
        {row.description ? <p style={{ marginTop: 12 }}>{row.description}</p> : null}
      </section>
      {can(user, 'opportunities.write') && next.length > 0 ? (
        <section className="crm-card" style={{ marginTop: 16 }}>
          <h3>Change stage</h3>
          <label className="crm-field">Loss reason
            <select value={lossReasonId} onChange={(event) => setLossReasonId(event.target.value)}>
              <option value="">Choose if marking lost</option>
              {(lists.opportunity_loss_reasons ?? []).filter((item) => item.is_active !== false).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          {next.some((stage) => stage === 'LOST') ? (
            <>
              <label className="crm-field">Closure note
                <textarea value={closureNote} placeholder="Required when marking lost. At least 8 characters." onChange={(event) => setClosureNote(event.target.value)} />
              </label>
              <label className="crm-field">Competitor
                <input value={competitorName} placeholder="Optional. Recorded only when the opportunity is lost." onChange={(event) => setCompetitorName(event.target.value)} />
              </label>
            </>
          ) : null}
          {next.includes('WON') ? (
            <>
              <label className="crm-field">Won without an accepted quotation
                <textarea value={exception} placeholder="Required only when no quotation has been accepted. At least 8 characters." onChange={(event) => setException(event.target.value)} />
              </label>
              <label className="crm-field">Link an existing project
                <select value={projectId} onChange={(event) => { setProjectId(event.target.value); if (event.target.value) setProjectName(''); }}>
                  <option value="">No project handoff</option>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.projectCode} · {project.name}</option>)}
                </select>
              </label>
              {projectError ? <p className="small text-danger" role="alert">{projectError}</p> : null}
              <label className="crm-field">Or create a project
                <input value={projectName} placeholder="New project name" onChange={(event) => { setProjectName(event.target.value); if (event.target.value) setProjectId(''); }} />
              </label>
            </>
          ) : null}
          <div className="crm-row">{next.filter((stage) => stage !== 'WON' && stage !== 'LOST').map((stage) => <button className="btn btn-outline" key={stage} type="button" onClick={() => move(stage)}>{stage.replaceAll('_', ' ')}</button>)}</div>
          <div className="crm-row">
            {next.includes('WON') ? <button className="btn btn-outline" type="button" onClick={() => setPending('WON')}>Mark won</button> : null}
            {next.includes('LOST') ? <button className="btn btn-outline" type="button" onClick={() => setPending('LOST')}>Mark lost</button> : null}
          </div>
          {pending ? (
            <div role="status">
              <p>{pending === 'WON' ? 'Confirm this win. A linked or new project keeps its assigned owner.' : 'Confirm this loss. A reason and a closure note are required. A closed opportunity cannot be reopened.'}</p>
              <div className="crm-row">
                <button className="btn btn-primary" type="button" onClick={() => move(pending)}>Confirm closure</button>
                <button className="btn btn-outline" type="button" onClick={() => setPending(null)}>Cancel</button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
      {row.stageHistory && row.stageHistory.length > 0 ? (
        <section className="crm-card" style={{ marginTop: 16 }}>
          <h3>Stage history</h3>
          {row.stageHistory.map((event, index) => <p key={`${event.created_at}-${index}`}>{new Date(event.created_at).toLocaleString()} · {event.from_code ?? 'Start'} → {event.to_code}</p>)}
        </section>
      ) : null}
      {can(user, 'tasks.read') ? <FollowUpList opportunityId={row.id} /> : null}
      <ActivityHistory accountId={row.accountId} opportunityId={row.id} />
      <DocumentsPanel parentType="OPPORTUNITY" parentId={row.id} />
    </>
  );
}

export function QuotationsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<Quotation[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/quotations?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const body = res as { data: Quotation[]; pagination?: { totalPages: number; total: number } };
        setRows(body.data);
        setPages({ totalPages: body.pagination?.totalPages ?? 0, total: body.pagination?.total ?? body.data.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(messageOf(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, status, from, to, page, attempt]);
  return (
    <>
      <p className="crumbs">Sales</p>
      <div className="crm-head"><div><h1>Quotations</h1><p>Drafts can be edited. Approved and sent quotations stay on record and are revised instead of deleted.</p></div>{can(user, 'quotations.write') ? <Link className="btn btn-primary" to="/dashboard/quotations/new">Add quotation</Link> : null}</div>
      <FilterPanel>
        <label className="crm-search" style={{ maxWidth: 'none' }}><input aria-label="Search quotations" value={query} placeholder="Search by number or account" onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
        <label>Status
          <select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED'].map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
          </select>
        </label>
        <label>Quote date from<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
        <label>Quote date to<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
      </FilterPanel>
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No quotations yet"><p>Quotations you add will be listed here.</p></EmptyState> : null}
      {rows && rows.length > 0 ? (
        <DataTable caption="Quotations"><thead><tr><th>Number</th><th>Revision</th><th>Account</th><th>Quote date</th><th>Status</th><th className="num">Total</th><th className="col-actions">Actions</th></tr></thead><tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="b">{row.quotationNo}</td>
              <td>{row.revision}</td>
              <td>{row.accountName}</td>
              <td>{row.quoteDate ? String(row.quoteDate).slice(0, 10) : '—'}</td>
              <td><StatusBadge value={row.status} /></td>
              <td className="num">{formatMoney(row.currencyCode, row.grandTotal)}</td>
              <td className="col-actions">
                <RowActions
                  viewTo={`/dashboard/quotations/${row.id}`}
                  editTo={can(user, 'quotations.write') && row.status === 'DRAFT' ? `/dashboard/quotations/${row.id}/edit` : undefined}
                />
              </td>
            </tr>
          ))}
        </tbody></DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

function loadActiveProducts() {
  return collectPages<{ id: string; name: string; defaultPrice: string }>('/products?active=true');
}

export function QuotationForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string; defaultPrice: string }>>([]);
  const [opportunityId, setOpportunityId] = useState(params.get('opportunityId') ?? '');
  const [accountId, setAccountId] = useState(params.get('accountId') ?? '');
  const [quoteDate, setQuoteDate] = useState(new Date().toISOString().slice(0, 10));
  const [validUntil, setValidUntil] = useState('');
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string; rate: string; discountPct: string }>>([{ productId: '', quantity: '1', rate: '', discountPct: '0' }]);
  const [error, setError] = useState('');
  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [currency, setCurrency] = useState<string | null>(CURRENCY_CONFIG.code);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    apiRequest('/dashboard/stats')
      .then((res) => setCurrency((res.data as { currencyCode?: string | null }).currencyCode ?? CURRENCY_CONFIG.code))
      .catch(() => setCurrency(CURRENCY_CONFIG.code));
  }, []);
  useEffect(() => {
    setListStatus('loading');
    Promise.all([
      collectPages<Opportunity>('/opportunities?status=OPEN'),
      loadActiveProducts()
    ]).then(([opportunityRows, productRows]) => {
      setOpportunities(opportunityRows);
      setProducts(productRows);
      setListStatus('ready');
    }).catch((err: unknown) => {
      setOpportunities([]);
      setProducts([]);
      setError(err instanceof Error ? err.message : 'The quotation lists could not be loaded');
      setListStatus('error');
    });
    if (!id) return;
    apiRequest(`/quotations/${id}`).then((res) => {
      const row = res.data as Quotation;
      setOpportunityId(row.opportunityId); setAccountId(row.accountId); setQuoteDate(dateInput(row.quoteDate)); setValidUntil(dateInput(row.validUntil));
      setLines(row.lines.map((line) => ({ productId: line.product_id ?? '', quantity: line.quantity, rate: line.rate, discountPct: line.discount_pct })));
    }).catch((err: unknown) => setError(messageOf(err)));
  }, [id]);
  const preview = lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.rate || 0) * (1 - Number(line.discountPct || 0) / 100), 0);
  const chosenOpportunity = opportunities.find((row) => row.id === opportunityId);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const opportunity = opportunities.find((row) => row.id === opportunityId);
    setSaving(true);
    try {
      const res = await apiRequest(id ? `/quotations/${id}` : '/quotations', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({ opportunityId, accountId: accountId || opportunity?.accountId, quoteDate, validUntil: validUntil || null, lines })
      });
      navigate(`/dashboard/quotations/${(res.data as Quotation).id}`);
    } catch (err: unknown) { setError(messageOf(err)); }
    finally { setSaving(false); }
  };
  return (
    <>
      <p className="crumbs">Sales / Quotations</p>
      <div className="crm-head"><div><h1>{id ? 'Edit draft quotation' : 'Add quotation'}</h1><p>Only drafts can be edited. Approved quotations are revised instead of deleted.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="form-stack" onSubmit={submit}>
        <section className="crm-card">
          <h3>Customer details</h3>
          <OptionSelect
            label="Opportunity"
            placeholder="Search and select an open opportunity"
            value={opportunityId}
            selectedLabel={chosenOpportunity ? `${chosenOpportunity.opportunityNo} · ${chosenOpportunity.title}` : ''}
            options={opportunities.map((row) => ({ id: row.id, label: row.title, hint: row.opportunityNo }))}
            status={listStatus}
            emptyText="No open opportunities are available."
            errorText="Opportunities could not be loaded."
            onSelect={(id) => { const next = opportunities.find((row) => row.id === id); setOpportunityId(id); setAccountId(next?.accountId ?? ''); }}
            onClear={() => { setOpportunityId(''); setAccountId(''); }}
          />
          <p className="muted">{chosenOpportunity?.accountName ? `Account: ${chosenOpportunity.accountName}` : 'Choose an opportunity to attach this quotation to its account.'}</p>
        </section>
        <section className="crm-card">
          <h3>Quotation information</h3>
          <div className="crm-grid g2">
            <label className="crm-field"><span>Quote date<abbr className="req" title="Required">*</abbr></span><input type="date" value={quoteDate} onChange={(event) => setQuoteDate(event.target.value)} required /></label>
            <label className="crm-field">Valid until<input type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></label>
          </div>
        </section>
        <section className="crm-card">
          <h3>Products or services</h3>
          {lines.map((line, index) => (
            <div className="crm-grid g4" key={index}>
              <OptionSelect
                label="Product"
                placeholder="Search and select a catalogue product"
                value={line.productId}
                selectedLabel={products.find((product) => product.id === line.productId)?.name ?? ''}
                options={products.map((product) => ({ id: product.id, label: product.name }))}
                status={listStatus}
                emptyText="No active products are available."
                errorText="Products could not be loaded."
                onSelect={(productId) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, productId, rate: products.find((product) => product.id === productId)?.defaultPrice ?? item.rate } : item))}
                onClear={() => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, productId: '' } : item))}
              />
              <label className="crm-field">Quantity<input value={line.quantity} placeholder="e.g. 1" onChange={(event) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} /></label>
              <label className="crm-field">Rate<input value={line.rate} placeholder="Price for one unit" onChange={(event) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, rate: event.target.value } : item))} /></label>
              <label className="crm-field">Discount %<input value={line.discountPct} placeholder="e.g. 5" onChange={(event) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, discountPct: event.target.value } : item))} /></label>
            </div>
          ))}
          <button className="btn btn-outline" type="button" onClick={() => setLines((current) => [...current, { productId: '', quantity: '1', rate: '', discountPct: '0' }])}>Add line</button>
          {products.length === 0 ? <p>Add a product in Product Catalogue before a quotation can be saved.</p> : null}
        </section>
        <section className="crm-card">
          <h3>Pricing and taxes</h3>
          <p className="small muted">Preview before tax: {formatMoney(currency, preview)}. The server calculates tax and the stored total.</p>
        </section>
        <FormActions>
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save draft'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/quotations/${id}` : '/dashboard/quotations'}>Cancel</Link>
        </FormActions>
      </form>
    </>
  );
}

export function QuotationDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [row, setRow] = useState<Quotation | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [remarks, setRemarks] = useState('');
  const load = () => apiRequest(`/quotations/${id}`).then((res) => setRow(res.data as Quotation)).catch((err: unknown) => setError(messageOf(err)));
  useEffect(() => { load(); }, [id]);
  const act = async (path: string, body?: unknown) => {
    setNotice('');
    try {
      const res = await apiRequest(`/quotations/${id}/${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
      const saved = res.data as Quotation;
      if (path === 'revise') navigate(`/dashboard/quotations/${saved.id}`);
      else setRow(saved);
      setNotice('Saved.');
    } catch (err: unknown) { setNotice(messageOf(err)); }
  };
  const download = async () => {
    try {
      const blob = await apiFile(`/quotations/${id}/pdf`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `${row?.quotationNo ?? 'quotation'}.pdf`; link.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) { setNotice(messageOf(err)); }
  };
  if (error) return <div className="crm-card empty" role="alert"><p>{error}</p></div>;
  if (!row) return <div className="crm-card crm-skel" aria-busy="true" />;
  const own = user?.id === row.createdBy || user?.id === row.ownerUserId;
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/quotations">Quotations</Link> / {row.quotationNo}</p>
      <div className="crm-head"><div><h1>{row.quotationNo}</h1><p>Revision {row.revision} · {row.status} · {row.accountName}</p></div>
        <div className="crm-row">
          {row.status === 'DRAFT' && can(user, 'quotations.write') ? <Link className="btn btn-outline" to={`/dashboard/quotations/${row.id}/edit`}>Edit draft</Link> : null}
          <button className="btn btn-outline" type="button" onClick={download}>Download PDF</button>
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {row.exceedsDiscountPolicy ? <p role="status">A line discount is above the configured limit of {row.discountLimit}%. Approval is still required.</p> : null}
      <section className="crm-card">
        <DataTable caption="Quotation lines"><thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Discount</th><th className="num">Total</th></tr></thead><tbody>
          {row.lines.map((line) => <tr key={line.line_no}><td>{line.description}</td><td className="num">{line.quantity}</td><td className="num">{formatMoney(row.currencyCode, line.rate)}</td><td className="num">{line.discount_pct}%</td><td className="num">{formatMoney(row.currencyCode, line.line_total)}</td></tr>)}
        </tbody></DataTable>
        <p style={{ marginTop: 12 }}>Subtotal {formatMoney(row.currencyCode, row.subtotal)} · Discount {formatMoney(row.currencyCode, row.discountTotal)} · Tax {formatMoney(row.currencyCode, row.taxTotal)} · Total {formatMoney(row.currencyCode, row.grandTotal)}</p>
      </section>
      <section className="crm-card" style={{ marginTop: 16 }}>
        <h3>Workflow</h3>
        <div className="crm-row">
          {row.status === 'DRAFT' && can(user, 'quotations.write') ? <button className="btn btn-primary" type="button" onClick={() => act('submit')}>Submit for approval</button> : null}
          {row.status === 'APPROVED' && can(user, 'quotations.write') ? <button className="btn btn-primary" type="button" onClick={() => act('send')}>Mark sent</button> : null}
          {row.status === 'APPROVED' && can(user, 'quotations.write') ? <p className="small muted">This action updates the quotation status and records an audit entry. It does not email or otherwise deliver the quotation to the customer.</p> : null}
          {row.status === 'SENT' && can(user, 'quotations.write') ? ['ACCEPTED', 'DECLINED', 'EXPIRED'].map((status) => <button className="btn btn-outline" key={status} type="button" onClick={() => act('response', { status })}>{status}</button>) : null}
          {['APPROVED', 'SENT', 'REJECTED', 'DECLINED'].includes(row.status) && can(user, 'quotations.write') ? <button className="btn btn-outline" type="button" onClick={() => act('revise')}>Create revision</button> : null}
        </div>
        {row.status === 'SUBMITTED' && can(user, 'quotations.approve') ? (
          <div style={{ marginTop: 12 }}>
            {own ? <p>You cannot approve a quotation you created or own.</p> : null}
            <label className="crm-field">Remarks<textarea value={remarks} placeholder="Add a short reason for this decision" onChange={(event) => setRemarks(event.target.value)} /></label>
            <div className="crm-row">
              <button className="btn btn-primary" type="button" onClick={() => act('decision', { action: 'APPROVED', remarks })}>Approve</button>
              <button className="btn btn-outline" type="button" onClick={() => act('decision', { action: 'REJECTED', remarks })}>Reject</button>
            </div>
          </div>
        ) : null}
        {row.decisions?.length ? <div style={{ marginTop: 12 }}>{row.decisions.map((decision, index) => <p key={index}>{decision.action}{decision.remarks ? ` — ${decision.remarks}` : ''}</p>)}</div> : null}
      </section>
      <DocumentsPanel parentType="QUOTATION" parentId={row.id} />
    </>
  );
}

export function TasksPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const overdue = searchParams.get('overdue') === 'true';
  const [mine, setMine] = useState(false);
  const [status, setStatus] = useState(searchParams.get('status') ?? '');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Task[] | null>(null);
  const [pages, setPages] = useState({ page: 1, totalPages: 0, total: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (mine) params.set('mine', 'true');
    if (status) params.set('status', status);
    if (overdue) params.set('overdue', 'true');
    if (query.trim()) params.set('q', query.trim());
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/tasks?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const body = res as { data: Task[]; pagination?: { page: number; totalPages: number; total: number } };
        setRows(body.data);
        setPages({ page: body.pagination?.page ?? page, totalPages: body.pagination?.totalPages ?? 0, total: body.pagination?.total ?? body.data.length });
      })
      .catch((err: unknown) => { if (!cancelled) setError(messageOf(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [mine, status, query, page, overdue, attempt]);
  return (
    <>
      <p className="crumbs">Sales</p>
      <div className="crm-head"><div><h1>Follow-ups and tasks</h1><p>{overdue ? 'Showing tasks that are still open and past due.' : 'Open and in-progress tasks can be edited. Finished tasks stay on record.'}</p></div>{can(user, 'tasks.write') ? <Link className="btn btn-primary" to="/dashboard/tasks/new">Add task</Link> : null}</div>
      <div className="tabs" style={{ marginBottom: 16 }}>
        <button className={mine ? '' : 'on'} type="button" onClick={() => { setMine(false); setPage(1); }}>Visible tasks</button>
        <button className={mine ? 'on' : ''} type="button" onClick={() => { setMine(true); setPage(1); }}>My tasks</button>
      </div>
      <FilterPanel>
        <label className="crm-search" style={{ maxWidth: 'none' }}><input aria-label="Search tasks" value={query} placeholder="Search by task title" onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
        <label>Status
          <select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </label>
      </FilterPanel>
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {loading && !rows ? <LoadingState /> : null}
      {!error ? <TaskTable rows={rows} canEdit={can(user, 'tasks.write')} /> : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

function TaskTable({ rows, canEdit }: { rows: Task[] | null; canEdit: boolean }) {
  if (!rows) return null;
  if (rows.length === 0) return <EmptyState title="Nothing here yet"><p>Records you are allowed to see will be listed here.</p></EmptyState>;
  return <DataTable caption="Tasks and follow-ups"><thead><tr><th>Title</th><th>Due</th><th>Assignee</th><th>Priority</th><th>Status</th><th>Source</th><th className="col-actions">Actions</th></tr></thead><tbody>
    {rows.map((row) => (
      <tr key={row.id}>
        <td><span className="clip" title={row.title}>{row.title}</span></td>
        <td>{formatWhen(row.dueAt)}</td>
        <td>{row.assigneeName}</td>
        <td>{row.priorityLabel ? <StatusBadge value={row.priorityLabel} /> : '—'}</td>
        <td><StatusBadge value={row.status} suffix={row.overdue ? '· overdue' : undefined} /></td>
        <td>{row.source}</td>
        <td className="col-actions">
          <RowActions
            viewTo={`/dashboard/tasks/${row.id}`}
            editTo={canEdit && (row.status === 'OPEN' || row.status === 'IN_PROGRESS') ? `/dashboard/tasks/${row.id}/edit` : undefined}
          />
        </td>
      </tr>
    ))}
  </tbody></DataTable>;
}

export function TaskForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const lists = useReference();
  const [accountId, setAccountId] = useState(params.get('accountId') ?? '');
  const [contactId, setContactId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priorityId, setPriorityId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [enquiryId, setEnquiryId] = useState(params.get('enquiryId') ?? '');
  const [opportunityId, setOpportunityId] = useState(params.get('opportunityId') ?? '');
  const [enquiries, setEnquiries] = useState<Array<{ id: string; title: string; enquiryNo?: string }>>([]);
  const [opportunities, setOpportunities] = useState<Array<{ id: string; title: string; opportunityNo?: string }>>([]);
  const [linkStatus, setLinkStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [saving, setSaving] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!accountId) { setEnquiries([]); setOpportunities([]); setLinkStatus('idle'); return; }
    let cancelled = false;
    setLinkStatus('loading');
    const optionalPages = <T,>(path: string) => collectPages<T>(path).catch((err: unknown) => {
      const status = (err as { status?: number }).status;
      if (status === 403) return [] as T[];
      throw err;
    });
    Promise.all([
      optionalPages<{ id: string; title: string; enquiryNo?: string }>(`/enquiries?accountId=${accountId}`),
      optionalPages<{ id: string; title: string; opportunityNo?: string }>(`/opportunities?accountId=${accountId}`)
    ]).then(([nextEnquiries, nextOpportunities]) => {
      if (cancelled) return;
      setEnquiries(nextEnquiries);
      setOpportunities(nextOpportunities);
      setLinkError('');
      setEnquiryId((current) => (nextEnquiries.some((row) => row.id === current) ? current : ''));
      setOpportunityId((current) => (nextOpportunities.some((row) => row.id === current) ? current : ''));
      setLinkStatus('ready');
    }).catch((err: unknown) => {
      if (cancelled) return;
      setEnquiries([]); setOpportunities([]); setEnquiryId(''); setOpportunityId('');
      setLinkError(err instanceof Error ? err.message : 'Related records could not be loaded');
      setLinkStatus('error');
    });
    return () => { cancelled = true; };
  }, [accountId]);
  useEffect(() => {
    if (!id) return;
    apiRequest(`/tasks/${id}`).then((res) => {
      const row = res.data as Task;
      setAccountId(row.accountId); setContactId(row.contactId ?? ''); setProjectId(row.projectId ?? '');
      setTitle(row.title); setDescription(row.description ?? ''); setPriorityId(row.priorityId); setDueAt(dateTimeInput(row.dueAt));
    }).catch((err: unknown) => setError(messageOf(err)));
  }, [id]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest(id ? `/tasks/${id}` : '/tasks', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({
          accountId, contactId: contactId || null, projectId: projectId || null, enquiryId: enquiryId || null, opportunityId: opportunityId || null, complaintId: params.get('complaintId'),
          title, description, priorityId, dueAt: new Date(dueAt).toISOString()
        })
      });
      navigate(`/dashboard/tasks/${(res.data as Task).id}`);
    } catch (err: unknown) { setError(messageOf(err)); }
    finally { setSaving(false); }
  };
  return (
    <>
      <p className="crumbs">Sales / Tasks</p>
      <div className="crm-head"><div><h1>{id ? 'Edit task' : 'Add task'}</h1><p>Fields marked * are required.</p></div></div>
      {error ? <ErrorState message={error} /> : null}
      <form className="form-stack" onSubmit={submit}>
        <FormSection title="Customer details" description={id ? 'The related account stays with this task.' : 'Choose the account this task belongs to.'}>
          {id ? null : <AccountPicker value={accountId} onChange={setAccountId} />}
          <RelatedPickers accountId={accountId} contactId={contactId} projectId={projectId} onContact={setContactId} onProject={setProjectId} />
        </FormSection>
        <FormSection title="Related records">
        <OptionSelect
          label="Related enquiry"
          placeholder="Select an enquiry"
          value={enquiryId}
          selectedLabel={enquiries.find((row) => row.id === enquiryId)?.title ?? ''}
          options={enquiries.map((row) => ({ id: row.id, label: row.title, hint: row.enquiryNo }))}
          status={accountId ? linkStatus : 'idle'}
          disabled={!accountId}
          disabledText="Select an account first"
          emptyText="This account has no enquiries you can use."
          errorText={linkError || 'Enquiries could not be loaded.'}
          onSelect={setEnquiryId}
          onClear={() => setEnquiryId('')}
        />
        <OptionSelect
          label="Related opportunity"
          placeholder="Select an opportunity"
          value={opportunityId}
          selectedLabel={opportunities.find((row) => row.id === opportunityId)?.title ?? ''}
          options={opportunities.map((row) => ({ id: row.id, label: row.title, hint: row.opportunityNo }))}
          status={accountId ? linkStatus : 'idle'}
          disabled={!accountId}
          disabledText="Select an account first"
          emptyText="This account has no opportunities you can use."
          errorText={linkError || 'Opportunities could not be loaded.'}
          onSelect={setOpportunityId}
          onClear={() => setOpportunityId('')}
        />
        </FormSection>
        <FormSection title="Task information">
          <label className="crm-field"><span>Title<abbr className="req" title="Required">*</abbr></span><input value={title} placeholder="What needs to be completed?" onChange={(event) => setTitle(event.target.value)} required /></label>
          <label className="crm-field">Description<textarea value={description} placeholder="Add any details the assignee should know" onChange={(event) => setDescription(event.target.value)} /></label>
          <div className="crm-grid g2">
            <label className="crm-field"><span>Priority<abbr className="req" title="Required">*</abbr></span>
              <select value={priorityId} onChange={(event) => setPriorityId(event.target.value)} required>
                <option value="">Choose a priority</option>
                {(lists.task_priorities ?? []).filter((row) => row.is_active !== false).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
            </label>
            <label className="crm-field"><span>Due<abbr className="req" title="Required">*</abbr></span><input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} required /></label>
          </div>
        </FormSection>
        <FormActions>
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save task'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/tasks/${id}` : '/dashboard/tasks'}>Cancel</Link>
        </FormActions>
      </form>
    </>
  );
}

export function TaskDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [row, setRow] = useState<Task | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [outcome, setOutcome] = useState('');
  const load = () => apiRequest(`/tasks/${id}`).then((res) => setRow(res.data as Task)).catch((err: unknown) => setError(messageOf(err)));
  useEffect(() => { load(); }, [id]);
  const move = async (status: string) => {
    try { const res = await apiRequest(`/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, outcome }) }); setRow({ ...(row as Task), ...(res.data as Task) }); setNotice(`Status is now ${status}.`); setOutcome(''); }
    catch (err: unknown) { setNotice(messageOf(err)); }
  };
  if (error) return <div className="crm-card empty" role="alert"><p>{error}</p></div>;
  if (!row) return <div className="crm-card crm-skel" aria-busy="true" />;
  return (
    <>
      <p className="crumbs"><Link to="/dashboard/tasks">Tasks</Link> / {row.title}</p>
      <div className="crm-head"><div><h1>{row.title}</h1><p>{row.status}{row.overdue ? ' · overdue' : ''} · {row.source}</p></div>
        {can(user, 'tasks.write') && ['OPEN', 'IN_PROGRESS'].includes(row.status) ? <Link className="btn btn-outline" to={`/dashboard/tasks/${row.id}/edit`}>Edit</Link> : null}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      <section className="crm-card">
        <p>Due {new Date(row.dueAt).toLocaleString()}</p>
        <p>Assignee {row.assigneeName}</p>
        {row.description ? <p>{row.description}</p> : null}
        {(TASK_NEXT[row.status] ?? []).includes('COMPLETED') ? <label className="crm-field">Outcome<textarea value={outcome} placeholder="Record what happened, if this follow-up is being completed" onChange={(event) => setOutcome(event.target.value)} /></label> : null}
        <div className="crm-row" style={{ marginTop: 12 }}>{(TASK_NEXT[row.status] ?? []).map((status) => <button className="btn btn-outline" key={status} type="button" onClick={() => move(status)}>{status.replaceAll('_', ' ')}</button>)}</div>
      </section>
      {row.events?.length ? <section className="crm-card" style={{ marginTop: 16 }}><h3>History</h3>{row.events.map((event, index) => <p key={index}>{new Date(event.created_at).toLocaleString()} · {event.from_status ?? 'Start'} → {event.to_status}</p>)}</section> : null}
    </>
  );
}

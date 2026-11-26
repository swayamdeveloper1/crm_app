import { ReactNode, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Account } from './types';
import { Contact, BUYING_ROLES } from '../contacts/types';
import { Project } from '../projects/types';
import { Enquiry } from '../enquiries/types';
import { ActivityHistory } from '../pipeline/ActivityHistory';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { ListPager } from '../pipeline/ListPager';
import { RowActions } from '../../components/crm/RowActions';
import { formatMoney } from '../../lib/money';

const NEXT: Record<string, string | undefined> = { PROSPECT: 'QUALIFIED', QUALIFIED: 'CUSTOMER' };
const ROLE_LABEL = Object.fromEntries(BUYING_ROLES.map((role) => [role.value, role.label]));

const COUNT_LABELS: Record<string, string> = {
  openEnquiries: 'Open enquiries',
  openOpportunities: 'Open opportunities',
  openTasks: 'Open tasks',
  openComplaints: 'Open complaints',
  quotations: 'Quotations'
};

type Summary = { counts: Record<string, number>; latestActivityAt?: string | null };
type TimelineItem = { occurredAt: string; eventId: string; kind: string; title: string; sourceId: string; href: string | null };
type PageInfo = { totalPages: number; total: number };

export function AccountDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice ?? '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [summaryError, setSummaryError] = useState('');

  useEffect(() => {
    setError('');
    setAccount(null);
    apiRequest(`/accounts/${id}`)
      .then((res) => setAccount(res.data as Account))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Account could not be loaded'));
    apiRequest(`/accounts/${id}/summary`)
      .then((res) => setSummary(res.data as Summary))
      .catch((err: unknown) => setSummaryError(err instanceof Error ? err.message : 'Summary could not be loaded'));
  }, [id, attempt]);

  const changeStatus = async (status: string) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/accounts/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setAccount(res.data as Account);
      setNotice(`Status is now ${status}.`);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Status could not be changed');
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    setBusy(true);
    try {
      const res = await apiRequest(`/accounts/${id}/deactivate`, { method: 'PATCH', body: JSON.stringify({}) });
      setAccount(res.data as Account);
      setConfirm(false);
      setNotice('Account deactivated. The record is still here.');
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Account could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div>;
  }
  if (!account) return <div className="crm-card crm-skel" aria-busy="true" />;
  const next = NEXT[account.lifecycleStatus];

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/accounts">Accounts</Link> / {account.accountCode}</p>
      <div className="crm-head">
        <div>
          <h1>{account.displayName}</h1>
          <p>{account.accountCode} · {account.lifecycleStatus}{account.isActive ? '' : ' · inactive'}</p>
        </div>
        <div className="crm-row">
          {can(user, 'accounts.write') && account.isActive ? <Link className="btn btn-outline" to={`/dashboard/accounts/${account.id}/edit`}>Edit</Link> : null}
          {can(user, 'accounts.write') && next ? <button className="btn btn-primary" type="button" disabled={busy} onClick={() => changeStatus(next)}>Mark {next.toLowerCase()}</button> : null}
          {can(user, 'accounts.deactivate') && account.isActive ? <button className="btn btn-outline" type="button" onClick={() => setConfirm(true)}>Deactivate</button> : null}
        </div>
      </div>
      {notice ? <div className="crm-card" role="status" style={{ marginBottom: 16 }}>{notice}</div> : null}
      <section className="crm-card" style={{ marginBottom: 16 }}>
        <h3>Summary</h3>
        {summaryError ? <p role="alert">{summaryError}</p> : null}
        {!summary && !summaryError ? <div className="crm-skel" aria-busy="true" /> : null}
        {summary ? (
          <>
            <div className="crm-grid g2">
              {Object.entries(summary.counts).map(([key, value]) => (
                <p key={key}><span className="b">{value}</span> <span className="muted">{COUNT_LABELS[key] ?? key}</span></p>
              ))}
            </div>
            {summary.latestActivityAt !== undefined ? <p className="small muted">Latest visible activity or completed visit: {summary.latestActivityAt ? new Date(summary.latestActivityAt).toLocaleString() : 'none yet'}</p> : null}
            <p className="small muted">Counts include only records you are allowed to see.</p>
          </>
        ) : null}
      </section>
      <div className="crm-grid g2">
        <section className="crm-card">
          <h3>Identity</h3>
          <dl className="dl">
            <dt>Legal name</dt><dd>{account.legalName}</dd>
            <dt>Type</dt><dd>{account.accountType || '—'}</dd>
            <dt>Industry</dt><dd>{account.industry || '—'}</dd>
            <dt>Website</dt><dd>{account.website || '—'}</dd>
            <dt>GST</dt><dd>{account.gstNumber || '—'}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Contact details</h3>
          <dl className="dl">
            {(account.channels ?? []).length > 0 ? account.channels?.map((row, index) => (
              <span key={`${row.channelType}-${index}`} style={{ display: 'contents' }}>
                <dt>{row.contactName || (row.channelType === 'EMAIL' ? 'Email' : 'Phone')}</dt>
                <dd>{row.contactName ? `${row.channelType === 'EMAIL' ? 'Email' : 'Phone'} · ${row.value}` : row.value}</dd>
              </span>
            )) : <><dt>Contact</dt><dd>—</dd></>}
          </dl>
        </section>
        <section className="crm-card">
          <h3>Address</h3>
          <dl className="dl">
            <dt>Billing</dt><dd>{[account.billingLine1, account.billingLine2].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Shipping</dt><dd>{[account.shippingLine1, account.shippingLine2].filter(Boolean).join(', ') || '—'}</dd>
            <dt>City</dt><dd>{[account.city, account.state, account.postalCode, account.countryCode].filter(Boolean).join(', ') || '—'}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Ownership</h3>
          <dl className="dl">
            <dt>Owner</dt><dd>{account.ownerName}</dd>
            <dt>Team</dt><dd>{account.teamName || '—'}</dd>
            <dt>Created</dt><dd>{new Date(account.createdAt).toLocaleString()}</dd>
            <dt>Updated</dt><dd>{new Date(account.updatedAt).toLocaleString()}</dd>
          </dl>
        </section>
      </div>
      {account.notes ? <section className="crm-card" style={{ marginTop: 16 }}><h3>Notes</h3><p>{account.notes}</p></section> : null}
      <RelatedTable<Contact>
        title="Associated contacts"
        endpoint="/contacts"
        accountId={account.id}
        permission="contacts.read"
        empty="No contacts for this account."
        action={can(user, 'contacts.write') && account.isActive ? <Link className="btn btn-outline" to={`/dashboard/contacts/new?accountId=${account.id}`}>Add contact</Link> : null}
        columns={['Name', 'Buying role', 'Designation', 'Mobile', 'Email', 'Primary', 'Status', 'Actions']}
        render={(contact) => (
          <tr key={contact.id}>
            <td className="b">{contact.fullName}</td>
            <td>{contact.buyingRole ? ROLE_LABEL[contact.buyingRole] ?? contact.buyingRole : '—'}</td>
            <td>{contact.designation || '—'}</td>
            <td>{contact.mobile || '—'}</td>
            <td>{contact.email || '—'}</td>
            <td>{contact.isPrimary ? 'Primary' : '—'}</td>
            <td>{contact.isActive ? 'Active' : 'Inactive'}</td>
            <td className="col-actions">
              <RowActions
                viewTo={`/dashboard/contacts/${contact.id}`}
                editTo={can(user, 'contacts.write') && contact.isActive ? `/dashboard/contacts/${contact.id}/edit` : undefined}
              />
            </td>
          </tr>
        )}
      />
      <RelatedTable<Project>
        title="Projects"
        endpoint="/projects"
        accountId={account.id}
        permission="projects.read"
        empty="No projects for this account."
        action={can(user, 'projects.write') && account.isActive ? <Link className="btn btn-outline" to={`/dashboard/projects/new?accountId=${account.id}`}>Add project</Link> : null}
        columns={['Code', 'Name', 'Status', 'Owner', 'Actions']}
        render={(project) => (
          <tr key={project.id}>
            <td className="b">{project.projectCode}</td>
            <td>{project.name}</td>
            <td>{project.status}</td>
            <td>{project.ownerName}</td>
            <td className="col-actions">
              <RowActions
                viewTo={`/dashboard/projects/${project.id}`}
                editTo={can(user, 'projects.write') && project.isActive ? `/dashboard/projects/${project.id}/edit` : undefined}
              />
            </td>
          </tr>
        )}
      />
      <RelatedTable<Enquiry>
        title="Enquiries"
        endpoint="/enquiries"
        accountId={account.id}
        permission="enquiries.read"
        empty="No enquiries for this account."
        action={can(user, 'enquiries.write') && account.isActive ? <Link className="btn btn-outline" to={`/dashboard/enquiries/new?accountId=${account.id}`}>Add enquiry</Link> : null}
        columns={['Number', 'Title', 'Status', 'Owner', 'Actions']}
        render={(enquiry) => (
          <tr key={enquiry.id}>
            <td className="b">{enquiry.enquiryNo}</td>
            <td>{enquiry.title}</td>
            <td>{enquiry.status}</td>
            <td>{enquiry.ownerName}</td>
            <td className="col-actions">
              <RowActions
                viewTo={`/dashboard/enquiries/${enquiry.id}`}
                editTo={can(user, 'enquiries.write') ? `/dashboard/enquiries/${enquiry.id}/edit` : undefined}
              />
            </td>
          </tr>
        )}
      />
      <RelatedTable<{ id: string; opportunityNo: string; title: string; stageLabel: string; status: string }>
        title="Opportunities"
        endpoint="/opportunities"
        accountId={account.id}
        permission="opportunities.read"
        empty="No opportunities for this account."
        columns={['Number', 'Title', 'Stage', 'Status', 'Actions']}
        render={(row) => (
          <tr key={row.id}>
            <td className="b">{row.opportunityNo}</td>
            <td>{row.title}</td>
            <td>{row.stageLabel}</td>
            <td>{row.status}</td>
            <td className="col-actions"><RowActions viewTo={`/dashboard/opportunities/${row.id}`} editTo={can(user, 'opportunities.write') && row.status === 'OPEN' ? `/dashboard/opportunities/${row.id}/edit` : undefined} /></td>
          </tr>
        )}
      />
      <RelatedTable<{ id: string; quotationNo: string; revision: number; status: string; grandTotal: string; currencyCode: string }>
        title="Quotations"
        endpoint="/quotations"
        accountId={account.id}
        permission="quotations.read"
        empty="No quotations for this account."
        columns={['Number', 'Revision', 'Status', 'Total', 'Actions']}
        render={(row) => (
          <tr key={row.id}>
            <td className="b">{row.quotationNo}</td>
            <td>{row.revision}</td>
            <td>{row.status}</td>
            <td>{formatMoney(row.currencyCode, row.grandTotal)}</td>
            <td className="col-actions"><RowActions viewTo={`/dashboard/quotations/${row.id}`} editTo={can(user, 'quotations.write') && row.status === 'DRAFT' ? `/dashboard/quotations/${row.id}/edit` : undefined} /></td>
          </tr>
        )}
      />
      <RelatedTable<{ id: string; title: string; status: string; dueAt: string; assigneeName: string }>
        title="Tasks"
        endpoint="/tasks"
        accountId={account.id}
        permission="tasks.read"
        empty="No tasks for this account."
        columns={['Title', 'Status', 'Due', 'Assignee', 'Actions']}
        render={(row) => (
          <tr key={row.id}>
            <td className="b">{row.title}</td>
            <td>{row.status}</td>
            <td>{row.dueAt ? new Date(row.dueAt).toLocaleString() : '—'}</td>
            <td>{row.assigneeName}</td>
            <td className="col-actions"><RowActions viewTo={`/dashboard/tasks/${row.id}`} editTo={can(user, 'tasks.write') && (row.status === 'OPEN' || row.status === 'IN_PROGRESS') ? `/dashboard/tasks/${row.id}/edit` : undefined} /></td>
          </tr>
        )}
      />
      <RelatedTable<{ id: string; visitType: string; status: string; plannedAt: string | null; assigneeName: string }>
        title="Visits"
        endpoint="/visits"
        accountId={account.id}
        permission="visits.read"
        empty="No visits for this account."
        columns={['Type', 'Status', 'Planned', 'Assignee', 'Actions']}
        render={(row) => (
          <tr key={row.id}>
            <td className="b">{row.visitType}</td>
            <td>{row.status}</td>
            <td>{row.plannedAt ? new Date(row.plannedAt).toLocaleString() : '—'}</td>
            <td>{row.assigneeName}</td>
            <td className="col-actions"><RowActions viewTo={`/dashboard/visits/${row.id}`} /></td>
          </tr>
        )}
      />
      <RelatedTable<{ id: string; complaintNo: string; subject: string; status: string; resolutionState?: string }>
        title="Complaints"
        endpoint="/complaints"
        accountId={account.id}
        permission="complaints.read"
        empty="No complaints for this account."
        columns={['Number', 'Subject', 'Status', 'Resolution SLA', 'Actions']}
        render={(row) => (
          <tr key={row.id}>
            <td className="b">{row.complaintNo}</td>
            <td>{row.subject}</td>
            <td>{row.status}</td>
            <td>{row.resolutionState ?? '—'}</td>
            <td className="col-actions"><RowActions viewTo={`/dashboard/complaints/${row.id}`} /></td>
          </tr>
        )}
      />
      {can(user, 'activities.read') ? <ActivityHistory accountId={account.id} /> : null}
      <DocumentsPanel parentType="ACCOUNT" parentId={account.id} />
      <Timeline accountId={account.id} />
      {confirm ? (
        <div className="crm-card" role="dialog" aria-labelledby="deactivate-title" style={{ marginTop: 16 }}>
          <h3 id="deactivate-title">Deactivate this account?</h3>
          <p>The account stays in the directory with its history. It is not deleted.</p>
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={busy} onClick={deactivate}>Deactivate</button>
            <button className="btn btn-outline" type="button" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
      <button className="btn btn-outline" type="button" style={{ marginTop: 16 }} onClick={() => navigate('/dashboard/accounts')}>Back to accounts</button>
    </>
  );
}

function RelatedTable<T extends { id: string }>({ title, endpoint, accountId, permission, empty, columns, render, action }: {
  title: string;
  endpoint: string;
  accountId: string;
  permission: string;
  empty: string;
  columns: string[];
  render: (row: T) => ReactNode;
  action?: ReactNode;
}) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  const [pages, setPages] = useState<PageInfo>({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const allowed = can(user, permission);
  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ accountId, page: String(page), pageSize: '25' });
    if (q.trim()) params.set('q', q.trim());
    apiRequest(`${endpoint}?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const items = res.data as T[];
        setRows(items);
        const total = res.pagination?.total ?? items.length;
        const size = res.pagination?.pageSize ?? 25;
        setPages({ totalPages: res.pagination?.totalPages ?? (total === 0 ? 0 : Math.ceil(total / size)), total });
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : `${title} could not be loaded`); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accountId, allowed, endpoint, page, q, title]);
  if (!allowed) return null;
  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <div className="crm-head">
        <h3>{title}</h3>
        {action}
      </div>
      <form className="crm-row" onSubmit={(event) => { event.preventDefault(); setPage(1); }}>
        <input aria-label={`Search ${title}`} value={q} placeholder={`Search ${title.toLowerCase()}`} onChange={(event) => { setQ(event.target.value); setPage(1); }} />
      </form>
      {error ? <p role="alert">{error}</p> : null}
      {loading && !rows ? <div className="crm-skel" aria-busy="true" /> : null}
      {rows && rows.length === 0 ? <p className="muted">{empty}</p> : null}
      {rows && rows.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead><tr>{columns.map((column) => <th key={column || 'action'} className={column === 'Actions' ? 'col-actions' : undefined}>{column}</th>)}</tr></thead>
            <tbody>{rows.map((row) => render(row))}</tbody>
          </table>
        </div>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </section>
  );
}

function Timeline({ accountId }: { accountId: string }) {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<TimelineItem[] | null>(null);
  const [error, setError] = useState('');
  const [pages, setPages] = useState<PageInfo>({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/accounts/${accountId}/timeline?page=${page}&pageSize=25`)
      .then((res) => {
        if (cancelled) return;
        const items = res.data as TimelineItem[];
        setRows(items);
        const total = res.pagination?.total ?? items.length;
        const size = res.pagination?.pageSize ?? 25;
        setPages({ totalPages: res.pagination?.totalPages ?? (total === 0 ? 0 : Math.ceil(total / size)), total });
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'History could not be loaded'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accountId, page]);
  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <h3>History</h3>
      {error ? <p role="alert">{error}</p> : null}
      {loading && !rows ? <div className="crm-skel" aria-busy="true" /> : null}
      {rows && rows.length === 0 ? <p className="muted">No visible history for this account.</p> : null}
      {rows?.map((row) => (
        <article className="list-item" key={row.eventId}>
          <p className="b">{row.kind} · {row.title}</p>
          <p className="small muted">{new Date(row.occurredAt).toLocaleString()}{row.href ? <> · <Link to={row.href}>Open</Link></> : null}</p>
        </article>
      ))}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </section>
  );
}

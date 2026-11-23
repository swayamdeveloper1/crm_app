import { FormEvent, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ListPager } from './ListPager';

type Activity = { id: string; subject: string; description: string | null; outcome: string | null; occurredAt: string; typeLabel: string; ownerName: string; recordKind?: 'activity' | 'visit' };
type Master = { id: string; label: string; is_active: boolean };

export function FollowUpList({ enquiryId, opportunityId }: { enquiryId?: string; opportunityId?: string }) {
  const [rows, setRows] = useState<Array<{ id: string; title: string; status: string; dueAt: string; overdue: boolean; assigneeName: string }> | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const query = enquiryId ? `enquiryId=${enquiryId}` : `opportunityId=${opportunityId ?? ''}`;
  useEffect(() => {
    setLoading(true);
    apiRequest(`/tasks?${query}&page=${page}&pageSize=25`)
      .then((res) => {
        const items = res.data as Array<{ id: string; title: string; status: string; dueAt: string; overdue: boolean; assigneeName: string }>;
        setRows(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Follow-ups could not be loaded'))
      .finally(() => setLoading(false));
  }, [query, page]);
  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <h3>Follow-up history</h3>
      {error ? <p role="alert">{error}</p> : null}
      {!rows ? <div className="crm-skel" aria-busy="true" /> : null}
      {rows && rows.length === 0 ? <p className="muted">No follow-up tasks yet.</p> : null}
      {rows?.map((row) => (
        <article className="list-item" key={row.id}>
          <p className="b">{row.title}</p>
          <p className="small muted">{row.status}{row.overdue ? ' · overdue' : ''} · due {new Date(row.dueAt).toLocaleString()} · {row.assigneeName}</p>
        </article>
      ))}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </section>
  );
}

export function ActivityHistory({ accountId, contactId, projectId, enquiryId, opportunityId, complaintId }: { accountId: string; contactId?: string; projectId?: string; enquiryId?: string; opportunityId?: string; complaintId?: string }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [error, setError] = useState('');
  const [types, setTypes] = useState<Master[]>([]);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const filter = new URLSearchParams();
  if (contactId) filter.set('contactId', contactId);
  else if (projectId) filter.set('projectId', projectId);
  else if (enquiryId) filter.set('enquiryId', enquiryId);
  else if (opportunityId) filter.set('opportunityId', opportunityId);
  else if (complaintId) filter.set('complaintId', complaintId);
  else filter.set('accountId', accountId);

  useEffect(() => {
    setError('');
    setLoading(true);
    apiRequest(`/activities?${filter.toString()}&page=${page}&pageSize=25`)
      .then((res) => {
        const items = res.data as Activity[];
        setRows(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Activities could not be loaded'))
      .finally(() => setLoading(false));
    if (can(user, 'activities.write')) {
      apiRequest('/masters/reference').then((res) => {
        const lists = res.data as { activity_types?: Master[] };
        setTypes((lists.activity_types ?? []).filter((row) => row.is_active));
      }).catch(() => setTypes([]));
    }
  }, [filter.toString(), attempt, user, page]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setNotice('');
    try {
      await apiRequest('/activities', {
        method: 'POST',
        body: JSON.stringify({
          activityTypeId: String(form.get('activityTypeId') ?? ''),
          accountId,
          contactId: contactId ?? null,
          projectId: projectId ?? null,
          enquiryId: enquiryId ?? null,
          opportunityId: opportunityId ?? null,
          complaintId: complaintId ?? null,
          subject: String(form.get('subject') ?? ''),
          description: String(form.get('description') ?? ''),
          outcome: String(form.get('outcome') ?? ''),
          occurredAt: String(form.get('occurredAt') ?? '')
        })
      });
      event.currentTarget.reset();
      setNotice('Activity saved.');
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'The activity could not be saved');
    }
  };

  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <h3>Activity history</h3>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {rows && rows.length === 0 ? <p className="muted">No activities yet.</p> : null}
      {rows?.map((row) => (
        <article className="list-item" key={row.id}>
          <div>
            <p className="b">{row.subject}</p>
            <p className="small muted">{row.typeLabel} · {new Date(row.occurredAt).toLocaleString()} · {row.ownerName}{row.recordKind === 'visit' ? ' · same visit record' : ''}</p>
            {row.description ? <p>{row.description}</p> : null}
            {row.outcome ? <p>Outcome: {row.outcome}</p> : null}
          </div>
        </article>
      ))}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      {can(user, 'activities.write') ? (
        <form onSubmit={submit} style={{ marginTop: 12 }}>
          <div className="crm-grid g2">
            <label className="crm-field">Type
              <select name="activityTypeId" required defaultValue="">
                <option value="" disabled>Choose a type</option>
                {types.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
              </select>
            </label>
            <label className="crm-field">Date and time
              <input name="occurredAt" type="datetime-local" required />
            </label>
            <label className="crm-field">Subject
              <input name="subject" placeholder="e.g. Follow-up call regarding quotation" required />
            </label>
            <label className="crm-field">Outcome
              <input name="outcome" placeholder="What was the result?" />
            </label>
          </div>
          <label className="crm-field">Notes
            <textarea name="description" placeholder="Enter key discussion points and observations" />
          </label>
          {types.length === 0 ? <p className="small muted">Activity types are managed by an administrator.</p> : null}
          <button className="btn btn-primary" type="submit">Log activity</button>
        </form>
      ) : null}
    </section>
  );
}

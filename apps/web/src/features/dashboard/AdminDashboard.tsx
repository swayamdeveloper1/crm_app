import { ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeDollarSign, Building2, CalendarRange, ClipboardList, Contact, FileText,
  FolderKanban, Inbox, LifeBuoy, Target
} from 'lucide-react';
import { useFetch } from '../../hooks/useFetch';
import { recordPath } from '../crm/NotificationCenter';

type Trend = { percent: number | null; text: string };
type Flow = { value: number; trend: Trend | null };
type Stage = { code: string; label: string; count: number; value: string; countPercent: number | null; valuePercent: number | null };
type ActionItem = {
  id: string; kind: string; title: string; detail: string; at: string;
  entityType: string; entityId: string; accountId: string | null;
};
type ActivityItem = {
  id: string; subject: string; occurredAt: string; typeLabel: string; actorName: string;
  accountName: string; contactName: string | null; opportunityTitle: string | null;
  accountId: string; contactId: string | null; opportunityId: string | null;
};

type Executive = {
  refreshedAt: string;
  currencyCode: string | null;
  range: { preset: string; timezone: string; from: string; to: string; previousFrom: string; previousTo: string };
  kpis: {
    accounts: Flow | null;
    contacts: Flow | null;
    openEnquiries: Flow | null;
    activeOpportunities: (Flow & { pipelineValue: string }) | null;
    pendingApprovals: number | null;
  };
  operations: { activeProjects: number | null; pendingTasks: number | null; overdueTasks: number | null; openComplaints: number | null };
  growth: { months: string[]; enquiries: number[]; opportunities: number[]; conversions: number[]; empty: boolean };
  pipeline: { totalCount: number; totalValue: string; stages: Stage[] } | null;
  sales: {
    won: number; lost: number; wonExpectedValue: string; lostExpectedValue: string;
    conversionRate: number | null; weightedForecast: string; weightedCount: number;
  } | null;
  tasks: {
    completed: number; pending: number; overdue: number; onTrack: number;
    completionRate: number | null; trend: Trend | null;
  } | null;
  service: {
    open: number; overdue: number; resolved: number;
    responseAttainment: number | null; resolutionAttainment: number | null;
    responseBreaches: number; resolutionBreaches: number;
    averageResponseHours: string | null; averageResolutionHours: string | null;
  } | null;
  actions: ActionItem[];
  activities: ActivityItem[] | null;
};

const RANGES: Array<[string, string]> = [
  ['today', 'Today'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['this_year', 'This year'],
  ['custom', 'Custom']
];

const SERIES = [
  { key: 'enquiries', label: 'Enquiries', color: '#003c52' },
  { key: 'opportunities', label: 'Opportunities', color: '#03704e' },
  { key: 'conversions', label: 'Conversions', color: '#c48400' }
] as const;

function money(currency: string | null, value: string | number | null | undefined) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '—';
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
    } catch {
      return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
  }
  return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function when(value: string | null | undefined, timeZone: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function monthLabel(period: string) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function actionHref(item: ActionItem) {
  if (item.entityType === 'visit') return `/dashboard/visits/${item.entityId}`;
  if (item.entityType === 'activity') return item.accountId ? `/dashboard/accounts/${item.accountId}` : '/dashboard/activities';
  return recordPath(item.entityType, item.entityId) ?? '/dashboard';
}

function activityHref(item: ActivityItem) {
  if (item.opportunityId) return `/dashboard/opportunities/${item.opportunityId}`;
  if (item.contactId) return `/dashboard/contacts/${item.contactId}`;
  return `/dashboard/accounts/${item.accountId}`;
}

function TrendLine({ trend }: { trend: Trend | null }) {
  if (!trend) return null;
  const direction = trend.percent == null ? '' : trend.percent > 0 ? 'up' : trend.percent < 0 ? 'down' : '';
  return <span className={`bi-trend ${direction}`}>{trend.text}</span>;
}

function LineChart({ data }: { data: Executive['growth'] }) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const height = 220;
  const pad = { l: 36, r: 12, t: 16, b: 28 };
  const visible = SERIES.filter((series) => !hidden[series.key]);
  const max = Math.max(1, ...visible.flatMap((series) => data[series.key]));
  const step = data.months.length <= 1 ? 0 : (width - pad.l - pad.r) / (data.months.length - 1);
  const x = (index: number) => (data.months.length <= 1 ? (pad.l + width - pad.r) / 2 : pad.l + step * index);
  const y = (value: number) => pad.t + (height - pad.t - pad.b) * (1 - value / max);
  const ticks = [0, Math.round(max / 2), max];
  return (
    <div>
      <div className="bi-legend">
        {SERIES.map((series) => (
          <button key={series.key} type="button" className={hidden[series.key] ? 'off' : ''} aria-pressed={!hidden[series.key]} onClick={() => setHidden((current) => ({ ...current, [series.key]: !current[series.key] }))}>
            <i style={{ background: series.color }} />{series.label}
          </button>
        ))}
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly enquiries, opportunities, and conversions" onMouseLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} className="bi-gridline" />
            <text x={pad.l - 6} y={y(tick) + 4} textAnchor="end" className="bi-axis">{tick}</text>
          </g>
        ))}
        {visible.map((series) => {
          const points = data[series.key].map((value, index) => `${x(index)},${y(value)}`).join(' ');
          return <polyline key={series.key} points={points} fill="none" stroke={series.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />;
        })}
        {data.months.map((period, index) => (
          <g key={period} onMouseEnter={() => setHover(index)}>
            <rect x={x(index) - (step || 24) / 2} y={pad.t} width={step || 48} height={height - pad.t - pad.b} fill="transparent" />
            {(index === 0 || index === data.months.length - 1 || data.months.length <= 8 || index % Math.ceil(data.months.length / 6) === 0) && (
              <text x={x(index)} y={height - 8} textAnchor="middle" className="bi-axis">{monthLabel(period)}</text>
            )}
          </g>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} className="bi-guide" />}
        {hover != null && visible.map((series) => <circle key={series.key} cx={x(hover)} cy={y(data[series.key][hover])} r="3.5" fill={series.color} />)}
      </svg>
      {hover != null && (
        <p className="bi-tip"><strong>{monthLabel(data.months[hover])}</strong> {SERIES.filter((series) => !hidden[series.key]).map((series) => `${series.label} ${data[series.key][hover].toLocaleString()}`).join(' · ')}</p>
      )}
      <table className="bi-sr">
        <caption>Business growth by month</caption>
        <thead><tr><th>Month</th><th>Enquiries</th><th>Opportunities</th><th>Conversions</th></tr></thead>
        <tbody>
          {data.months.map((period, index) => <tr key={period}><td>{period}</td><td>{data.enquiries[index]}</td><td>{data.opportunities[index]}</td><td>{data.conversions[index]}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function PipelineChart({ pipeline, currency }: { pipeline: NonNullable<Executive['pipeline']>; currency: string | null }) {
  const max = Math.max(...pipeline.stages.map((stage) => stage.count));
  return (
    <div className="bi-bars">
      {pipeline.stages.map((stage) => (
        <div key={stage.code}>
          <div className="bi-bar-label"><span>{stage.label}</span><strong>{stage.count.toLocaleString()}</strong></div>
          <div className="bar"><i style={{ width: `${Math.max(6, (stage.count / max) * 100)}%` }} /></div>
          <p className="small muted">{money(currency, stage.value)} · {stage.countPercent == null ? '—' : `${stage.countPercent}% of open opportunities`}{stage.valuePercent == null ? '' : ` · ${stage.valuePercent}% of value`}</p>
        </div>
      ))}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}

export function AdminDashboard() {
  const [preset, setPreset] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [endpoint, setEndpoint] = useState('/dashboard/executive?preset=30d');
  useEffect(() => {
    if (preset !== 'custom') {
      setEndpoint(`/dashboard/executive?preset=${preset}`);
      return;
    }
    if (from && to && from <= to) setEndpoint(`/dashboard/executive?preset=custom&from=${from}&to=${to}`);
  }, [preset, from, to]);
  const { data, loading, error, reload } = useFetch<Executive>(endpoint);
  const showSkeleton = loading && !data;

  return (
    <div className="bi">
      <p className="crumbs">Overview</p>
      <div className="crm-head">
        <div>
          <h1>Executive dashboard</h1>
          <p>Organization totals are current. Trends and charts follow the selected period.</p>
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={reload}>Refresh</button>
      </div>
      <div className="bi-filters" role="group" aria-label="Dashboard date range">
        {RANGES.map(([value, label]) => (
          <button key={value} type="button" className={preset === value ? 'on' : ''} aria-pressed={preset === value} onClick={() => setPreset(value)}>{label}</button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="bi-custom">
          <label>From<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>To<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></label>
          {from && to && from > to ? <p role="alert">The start date must be on or before the end date.</p> : null}
        </div>
      )}
      {data && <p className="small muted">Showing {data.range.from} to {data.range.to}. Compared with {data.range.previousFrom} to {data.range.previousTo}. Updated {when(data.refreshedAt, data.range.timezone)}.</p>}
      {error && (
        <div className="crm-card empty" role="alert">
          <p>Dashboard figures could not be loaded.</p>
          <button className="btn btn-outline" type="button" onClick={reload}>Try again</button>
        </div>
      )}
      {showSkeleton && (
        <div className="bi-kpis" aria-busy="true" aria-label="Loading dashboard">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="crm-card crm-skel" />)}
        </div>
      )}
      {data && (
        <>
          <section>
            <h2>Organization snapshot</h2>
            <div className="bi-kpis">
              <Kpi icon={<Building2 size={16} />} label="Total accounts" value={data.kpis.accounts?.value} href="/dashboard/accounts" note="Current records" trend={data.kpis.accounts?.trend ?? null} />
              <Kpi icon={<Contact size={16} />} label="Total contacts" value={data.kpis.contacts?.value} href="/dashboard/contacts" note="Current records" trend={data.kpis.contacts?.trend ?? null} />
              <Kpi icon={<Inbox size={16} />} label="Open enquiries" value={data.kpis.openEnquiries?.value} href="/dashboard/enquiries" note="New through qualified, now" trend={data.kpis.openEnquiries?.trend ?? null} />
              <Kpi icon={<Target size={16} />} label="Active opportunities" value={data.kpis.activeOpportunities?.value} href="/dashboard/opportunities?status=OPEN" note="Open now" trend={data.kpis.activeOpportunities?.trend ?? null} />
              <Kpi icon={<BadgeDollarSign size={16} />} label="Total pipeline value" text={data.kpis.activeOpportunities ? money(data.currencyCode, data.kpis.activeOpportunities.pipelineValue) : null} href="/dashboard/opportunities?status=OPEN" note="Expected value of open opportunities" />
              <Kpi icon={<FileText size={16} />} label="Pending approvals" value={data.kpis.pendingApprovals} href="/dashboard/quotations?status=SUBMITTED" note="Quotations submitted for approval" />
            </div>
          </section>
          <section>
            <h2>Operations</h2>
            <div className="bi-ops">
              <Kpi icon={<FolderKanban size={16} />} label="Active projects" value={data.operations.activeProjects} href="/dashboard/projects?status=ACTIVE" note="Current status" compact />
              <Kpi icon={<ClipboardList size={16} />} label="Pending tasks" value={data.operations.pendingTasks} href="/dashboard/tasks" note="Open or in progress now" compact />
              <Kpi icon={<CalendarRange size={16} />} label="Overdue tasks" value={data.operations.overdueTasks} href="/dashboard/tasks?overdue=true" note="Still open and past due" compact />
              <Kpi icon={<LifeBuoy size={16} />} label="Open complaints" value={data.operations.openComplaints} href="/dashboard/complaints" note="Not closed now" compact />
            </div>
          </section>
          <section className="bi-charts">
            <article className="crm-card">
              <h3>Business growth</h3>
              <p className="small muted">Enquiries use the received date. Opportunities use the created time. Conversions are enquiries marked converted.</p>
              {data.growth.empty || data.growth.months.length === 0 ? <Empty text="No enquiries, opportunities, or conversions in this period." /> : <LineChart data={data.growth} />}
            </article>
            <article className="crm-card">
              <h3>Sales performance</h3>
              <p className="small muted">Won and lost use opportunity expected value on the close date. This is not quotation value or collected payment.</p>
              {!data.sales ? <Empty text="Opportunity figures are outside your access." /> : data.sales.won + data.sales.lost === 0 && Number(data.sales.weightedForecast) === 0 ? <Empty text="No won, lost, or forecast opportunities in this period." /> : (
                <div className="bi-metrics">
                  <Metric label="Won deals" value={data.sales.won.toLocaleString()} detail={money(data.currencyCode, data.sales.wonExpectedValue)} />
                  <Metric label="Lost deals" value={data.sales.lost.toLocaleString()} detail={money(data.currencyCode, data.sales.lostExpectedValue)} />
                  <Metric label="Win rate" value={data.sales.conversionRate == null ? '—' : `${data.sales.conversionRate}%`} detail="Won divided by won and lost" />
                  <Metric label="Weighted forecast" value={money(data.currencyCode, data.sales.weightedForecast)} detail={`${data.sales.weightedCount.toLocaleString()} open opportunities expected to close in this period`} />
                </div>
              )}
            </article>
          </section>
          <section className="bi-split">
            <article className="crm-card">
              <h3>Open pipeline</h3>
              <p className="small muted">Current open opportunities by stage. The date range does not change this snapshot.</p>
              {!data.pipeline ? <Empty text="Pipeline figures are outside your access." /> : data.pipeline.stages.length === 0 ? <Empty text="No open opportunities." /> : <PipelineChart pipeline={data.pipeline} currency={data.currencyCode} />}
            </article>
            <article className="crm-card">
              <h3>Task performance</h3>
              <p className="small muted">Completed tasks use the completion time in this period. Pending and overdue are the current queue.</p>
              {!data.tasks ? <Empty text="Task figures are outside your access." /> : data.tasks.completed + data.tasks.pending === 0 ? <Empty text="No completed tasks in this period and no open tasks." /> : (
                <>
                  <div className="bi-metrics">
                    <Metric label="Completed" value={data.tasks.completed.toLocaleString()} detail={data.tasks.trend?.text ?? 'In this period'} />
                    <Metric label="Pending" value={data.tasks.pending.toLocaleString()} detail={`${data.tasks.onTrack.toLocaleString()} still on time`} />
                    <Metric label="Overdue" value={data.tasks.overdue.toLocaleString()} detail="Included in pending" />
                    <Metric label="Completion rate" value={data.tasks.completionRate == null ? '—' : `${data.tasks.completionRate}%`} detail="Completed in period relative to those plus tasks still open" />
                  </div>
                  <TaskBar tasks={data.tasks} />
                </>
              )}
            </article>
          </section>
          <section className="bi-lower">
            <div>
              <article className="crm-card">
                <h3>Service performance</h3>
                <p className="small muted">Counts use complaints created in the selected period. Deadlines follow each priority’s response and resolution hours.</p>
                {!data.service ? <Empty text="Complaint figures are outside your access." /> : data.service.open + data.service.resolved + data.service.overdue === 0 && data.service.responseAttainment == null ? <Empty text="No complaints were opened in this period." /> : (
                  <div className="bi-metrics">
                    <Metric label="Open" value={data.service.open.toLocaleString()} detail="Created in period and not closed" />
                    <Metric label="Resolved" value={data.service.resolved.toLocaleString()} detail={data.service.averageResolutionHours == null ? 'No resolution timestamp in this set' : `Average ${data.service.averageResolutionHours} hours`} />
                    <Metric label="Overdue" value={data.service.overdue.toLocaleString()} detail="Unresolved and past the resolution deadline" />
                    <Metric label="Response attainment" value={data.service.responseAttainment == null ? '—' : `${data.service.responseAttainment}%`} detail={data.service.responseAttainment == null ? 'No response timestamps to score' : `${data.service.responseBreaches.toLocaleString()} response breaches`} />
                    <Metric label="Resolution attainment" value={data.service.resolutionAttainment == null ? '—' : `${data.service.resolutionAttainment}%`} detail={data.service.resolutionAttainment == null ? 'No resolution timestamps to score' : `${data.service.resolutionBreaches.toLocaleString()} resolution breaches`} />
                  </div>
                )}
              </article>
              <article className="crm-card" style={{ marginTop: 12 }}>
                <div className="bi-card-head"><h3>Recent activities</h3><Link className="crm-more" to="/dashboard/activities">View all</Link></div>
                {data.activities == null ? <Empty text="Activity history is outside your access." /> : data.activities.length === 0 ? <Empty text="No activities in this period." /> : (
                  <ul className="bi-feed">
                    {data.activities.map((item) => (
                      <li key={item.id}>
                        <Link to={activityHref(item)}>
                          <strong>{item.subject}</strong>
                          <span>{item.typeLabel} · {item.actorName}</span>
                          <span className="muted">{[item.accountName, item.contactName, item.opportunityTitle].filter(Boolean).join(' · ')}</span>
                          <time dateTime={item.occurredAt}>{when(item.occurredAt, data.range.timezone)}</time>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
            <article className="crm-card">
              <h3>Action centre</h3>
              <p className="small muted">Approvals, overdue work, and the next scheduled visits or activities.</p>
              {data.actions.length === 0 ? <Empty text="Nothing in these queues needs attention." /> : (
                <ul className="bi-feed">
                  {data.actions.map((item) => (
                    <li key={item.id}>
                      <Link to={actionHref(item)}>
                        <span className="badge b-info">{item.kind}</span>
                        <strong>{item.title}</strong>
                        <span className="muted">{item.detail}</span>
                        <time dateTime={item.at}>{when(item.at, data.range.timezone)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        </>
      )}
    </div>
  );
}

function Kpi({ icon, label, value, text, href, note, trend, compact }: { icon: ReactNode; label: string; value?: number | null; text?: string | null; href: string; note: string; trend?: Trend | null; compact?: boolean }) {
  if (value == null && text == null) return null;
  return (
    <Link className={`crm-card kpi bi-kpi${compact ? ' compact' : ''}`} to={href}>
      <span className="bi-kpi-icon">{icon}</span>
      <span className="lbl">{label}</span>
      <span className="val">{text ?? Number(value).toLocaleString()}</span>
      <span className="small muted">{note}</span>
      <TrendLine trend={trend ?? null} />
    </Link>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div><span className="lbl">{label}</span><strong>{value}</strong><span className="small muted">{detail}</span></div>;
}

function TaskBar({ tasks }: { tasks: NonNullable<Executive['tasks']> }) {
  const parts = [
    { label: 'Completed in period', value: tasks.completed, className: 'done' },
    { label: 'On time now', value: tasks.onTrack, className: 'open' },
    { label: 'Overdue now', value: tasks.overdue, className: 'late' }
  ];
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
  return (
    <div className="bi-stack" aria-hidden="true">
      {parts.map((part) => part.value > 0 ? <span key={part.label} className={part.className} style={{ width: `${(part.value / total) * 100}%` }} title={`${part.label}: ${part.value}`} /> : null)}
    </div>
  );
}

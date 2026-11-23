import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFetch } from '../../hooks/useFetch';

type ActivityRow = { subject: string; occurredAt: string; typeLabel: string };
type FollowUp = { title: string; dueAt: string };
type PipelineRow = { code: string; label: string; count: number; value: string };

type Stats = {
  currencyCode?: string | null;
  accounts?: number | null;
  contacts?: number | null;
  activeProjects?: number | null;
  openEnquiries?: number | null;
  openOpportunities?: number | null;
  pipelineValue?: string | null;
  pendingTasks?: number | null;
  myOpenTasks?: number | null;
  myOverdueTasks?: number | null;
  dueTodayTasks?: number | null;
  overdueTasks?: number | null;
  quotationsAwaitingApproval?: number | null;
  openComplaints?: number | null;
  recentActivities?: ActivityRow[];
  upcomingFollowUps?: FollowUp[];
  upcomingVisits?: Array<{ title: string; plannedAt: string }>;
  sales?: {
    pipeline?: PipelineRow[];
    tasks?: { overdue_follow_ups?: number };
    performance?: { won: number; lost: number; wonExpectedValue: string; lostExpectedValue: string; conversionRate: number | null };
    forecast?: { months?: Array<{ weighted_value: string }>; wonExpectedValue?: { won_expected_value: string } };
  } | null;
  service?: {
    open?: number;
    overdue?: number;
    resolved?: number;
    responseBreaches?: number;
    resolutionBreaches?: number;
    responseAttainment?: number | null;
    resolutionAttainment?: number | null;
  } | null;
};

function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 420);
      setShown(Math.round(value * progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown.toLocaleString()}</>;
}

function money(currency: string | null | undefined, value: string | null | undefined) {
  const amount = Number(value ?? 0);
  return `${currency || ''} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
}

export function StatsGrid() {
  const { user } = useAuth();
  const role = user?.roles?.[0] ?? '';
  const { data: stats, loading, error, reload } = useFetch<Stats>('/dashboard/stats');
  const cards = [
    { label: 'Total accounts', value: stats?.accounts, href: '/dashboard/accounts' },
    { label: 'Total contacts', value: stats?.contacts, href: '/dashboard/contacts' },
    { label: 'Active projects', value: stats?.activeProjects, href: '/dashboard/projects' },
    { label: 'Open enquiries', value: stats?.openEnquiries, href: '/dashboard/enquiries' },
    { label: 'Open opportunities', value: stats?.openOpportunities, href: '/dashboard/opportunities' },
    { label: 'Pipeline value', text: money(stats?.currencyCode, stats?.pipelineValue), href: '/dashboard/opportunities', show: stats?.pipelineValue != null },
    { label: 'Pending tasks', value: stats?.pendingTasks, href: '/dashboard/tasks' },
    { label: 'My open tasks', value: stats?.myOpenTasks, href: '/dashboard/tasks' },
    { label: 'My overdue tasks', value: stats?.myOverdueTasks, href: '/dashboard/tasks?overdue=true' },
    { label: 'Tasks due today', value: stats?.dueTodayTasks, href: '/dashboard/tasks' },
    { label: 'Overdue tasks', value: stats?.overdueTasks, href: '/dashboard/tasks?overdue=true' },
    { label: 'Quotations awaiting approval', value: stats?.quotationsAwaitingApproval, href: '/dashboard/quotations' },
    { label: 'Open complaints', value: stats?.openComplaints, href: '/dashboard/complaints' }
  ].filter((card) => card.show !== false && (card.text != null || card.value != null));

  if (loading) {
    return (
      <div className="crm-grid g4" aria-busy="true" aria-label="Loading dashboard">
        {Array.from({ length: 8 }, (_, index) => <div key={index} className="crm-card crm-skel" />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="crm-card empty" role="alert">
        <p>Dashboard figures could not be loaded.</p>
        <button className="btn btn-outline" type="button" onClick={reload}>Try again</button>
      </div>
    );
  }

  const pipeline = stats?.sales?.pipeline ?? [];
  const max = Math.max(1, ...pipeline.map((row) => Number(row.count)));
  const salesRole = role === 'ADMIN' || role === 'SALES_MANAGER' || role === 'SALES_EXECUTIVE';
  const serviceRole = role === 'ADMIN' || role === 'SERVICE_EXECUTIVE' || role === 'SALES_EXECUTIVE';
  const weighted = (stats?.sales?.forecast?.months ?? []).reduce((sum, row) => sum + Number(row.weighted_value || 0), 0);
  const heading = role === 'SALES_MANAGER' ? 'Team pipeline' : role === 'SALES_EXECUTIVE' ? 'Your pipeline' : role === 'SERVICE_EXECUTIVE' ? 'Your complaints' : 'Business performance';

  return (
    <>
      <h2>{heading}</h2>
      <div className="crm-grid g4">
        {cards.map((card) => {
          const body = (
            <>
              <span className="lbl">{card.label}</span>
              <span className="val">{card.text ?? <CountUp value={Number(card.value)} />}</span>
            </>
          );
          return <Link key={card.label} className="crm-card kpi" to={card.href}>{body}</Link>;
        })}
      </div>
      {salesRole && stats?.sales ? (
        <div className="crm-grid g4" style={{ marginTop: 12 }}>
          <article className="crm-card kpi"><span className="lbl">{role === 'SALES_EXECUTIVE' ? 'Your won' : 'Won'}</span><span className="val"><CountUp value={stats.sales.performance?.won ?? 0} /></span><span className="small">{money(stats.currencyCode, stats.sales.performance?.wonExpectedValue)} expected</span></article>
          <article className="crm-card kpi"><span className="lbl">{role === 'SALES_EXECUTIVE' ? 'Your lost' : 'Lost'}</span><span className="val"><CountUp value={stats.sales.performance?.lost ?? 0} /></span><span className="small">{money(stats.currencyCode, stats.sales.performance?.lostExpectedValue)} expected</span></article>
          <article className="crm-card kpi"><span className="lbl">Conversion</span><span className="val">{stats.sales.performance?.conversionRate == null ? '—' : `${stats.sales.performance.conversionRate}%`}</span></article>
          <article className="crm-card kpi"><span className="lbl">Weighted forecast</span><span className="val">{money(stats.currencyCode, weighted.toFixed(2))}</span><span className="small">Won expected {money(stats.currencyCode, stats.sales.forecast?.wonExpectedValue?.won_expected_value)}</span></article>
          <article className="crm-card kpi"><span className="lbl">Follow-ups overdue</span><span className="val"><CountUp value={stats.sales.tasks?.overdue_follow_ups ?? 0} /></span></article>
        </div>
      ) : null}
      {serviceRole && stats?.service ? (
        <div className="crm-grid g4" style={{ marginTop: 12 }}>
          <article className="crm-card kpi"><span className="lbl">Open complaints</span><span className="val"><CountUp value={stats.service.open ?? 0} /></span></article>
          <article className="crm-card kpi"><span className="lbl">Resolved</span><span className="val"><CountUp value={stats.service.resolved ?? 0} /></span></article>
          <article className="crm-card kpi"><span className="lbl">Currently overdue</span><span className="val"><CountUp value={stats.service.overdue ?? 0} /></span></article>
          <article className="crm-card kpi"><span className="lbl">Response attainment</span><span className="val">{stats.service.responseAttainment == null ? '—' : `${stats.service.responseAttainment}%`}</span><span className="small">{stats.service.responseBreaches ?? 0} historical response breaches</span></article>
          <article className="crm-card kpi"><span className="lbl">Resolution attainment</span><span className="val">{stats.service.resolutionAttainment == null ? '—' : `${stats.service.resolutionAttainment}%`}</span><span className="small">{stats.service.resolutionBreaches ?? 0} historical resolution breaches</span></article>
        </div>
      ) : null}
      <div className="crm-grid g2" style={{ marginTop: 12 }}>
        {salesRole ? <section className="crm-card">
          <h3>Pipeline</h3>
          {pipeline.length === 0 ? <p className="empty">No opportunities in your scope.</p> : pipeline.map((row) => (
            <div key={row.code} style={{ display: 'grid', gridTemplateColumns: '140px 1fr auto', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <span>{row.label}</span>
              <span className="bar"><i style={{ width: `${Math.max(8, (Number(row.count) / max) * 100)}%` }} /></span>
              <strong>{row.count}</strong>
            </div>
          ))}
        </section> : null}
        <section className="crm-card">
          <h3>Recent activities</h3>
          {(stats?.recentActivities ?? []).length === 0 ? <p className="empty">No activities yet.</p> : (
            <ul>
              {(stats?.recentActivities ?? []).map((row) => (
                <li key={`${row.occurredAt}-${row.subject}`} style={{ marginBottom: 8 }}>
                  <strong>{row.subject}</strong>
                  <div className="muted">{row.typeLabel} · {new Date(row.occurredAt).toLocaleString()}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="crm-card">
          <h3>Upcoming follow-ups</h3>
          {(stats?.upcomingFollowUps ?? []).length === 0 ? <p className="empty">No upcoming follow-ups.</p> : (
            <ul>
              {(stats?.upcomingFollowUps ?? []).map((row) => (
                <li key={`${row.dueAt}-${row.title}`} style={{ marginBottom: 8 }}>
                  <Link to="/dashboard/tasks">{row.title}</Link>
                  <div className="muted">{new Date(row.dueAt).toLocaleString()}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="crm-card">
          <h3>Upcoming visits</h3>
          {(stats?.upcomingVisits ?? []).length === 0 ? <p className="empty">No scheduled visits.</p> : (
            <ul>
              {(stats?.upcomingVisits ?? []).map((row) => (
                <li key={`${row.plannedAt}-${row.title}`} style={{ marginBottom: 8 }}>
                  <Link to="/dashboard/visits">{row.title}</Link>
                  <div className="muted">{new Date(row.plannedAt).toLocaleString()}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

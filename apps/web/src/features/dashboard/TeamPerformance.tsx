import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowDownWideNarrow, ArrowUpRight, ArrowUpWideNarrow,
  BadgeCheck, BarChart3, CheckCircle2, ClipboardList, Clock3, GitCompare, MapPin, Minus,
  RefreshCw, RotateCcw, ShieldAlert, Target, TrendingUp, Trophy, Users, Wrench
} from 'lucide-react';
import { ExecutiveSelect, type ExecutiveOption, useExecutiveOptions } from '../../components/forms/ExecutiveSelect';
import { useFetch } from '../../hooks/useFetch';
import { formatMoney } from '../../lib/money';

type ScoreBreakdown = {
  wins: number;
  conversion: number;
  pipeline: number;
  activity: number;
  discipline: number;
  max: { wins: number; conversion: number; pipeline: number; activity: number; discipline: number };
};

type Executive = {
  rank: number;
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  primaryRole: string;
  openDeals: number;
  openPipelineValue: string;
  weightedForecast: string;
  dealsCreated: number;
  won: number;
  lost: number;
  wonValue: string;
  lostValue: string;
  conversionRate: number | null;
  averageClosureHours: string | null;
  enquiries: number;
  enquiriesQualified: number;
  activities: number;
  visitsCompleted: number;
  overdueFollowUps: number;
  openTasks: number;
  performanceScore: number;
  scoreBreakdown?: ScoreBreakdown;
  contributionShare: number;
  previous: {
    won: number;
    lost: number;
    wonValue: string;
    conversionRate: number | null;
    activities: number;
  };
  deltas: {
    wonValue: number | null;
    conversionRate: number | null;
    activities: number | null;
    won: number | null;
  };
  attention: 'overdue_followups' | 'low_conversion' | null;
};

type ServiceExecutiveRow = {
  userId: string;
  name: string;
  assigned: number;
  open: number;
  resolved: number;
  overdue: number;
  responseAttainment: number | null;
  resolutionAttainment: number | null;
  averageResponseHours: string | null;
  averageResolutionHours: string | null;
};

type TeamPerformanceData = {
  refreshedAt: string;
  currencyCode: string | null;
  timezone: string;
  range: { from: string; to: string; preset: string; previousFrom: string; previousTo: string };
  filters?: {
    canFilterSales: boolean;
    canFilterService: boolean;
    salesExecutives: ExecutiveOption[];
    serviceExecutives: ExecutiveOption[];
    applied: { salesExecutiveId: string | null; serviceExecutiveId: string | null };
  };
  team: { id: string | null; memberCount: number; executiveCount: number };
  salesTarget?: {
    configured: boolean;
    targetValue: string | null;
    achievedValue: string;
    achievementPercent: number | null;
  };
  insights: {
    topPerformer: { userId: string; name: string; performanceScore: number; wonValue: string } | null;
    averageScore: number;
    averageConversion: number | null;
    attentionCount: number;
    salesConcentration: number;
    activeClosers: number;
  };
  totals: {
    openDeals: number;
    openPipelineValue: string;
    weightedForecast: string;
    won: number;
    lost: number;
    wonValue: string;
    lostValue: string;
    enquiries: number;
    activities: number;
    visitsCompleted: number;
    overdueFollowUps: number;
    openTasks: number;
    conversionRate: number | null;
    previous: {
      won: number;
      lost: number;
      wonValue: string;
      activities: number;
      conversionRate: number | null;
    };
    deltas: {
      wonValue: number | null;
      conversionRate: number | null;
      activities: number | null;
      won: number | null;
    };
  };
  salesTrend: Array<{
    period: string;
    value: string;
    deals: number;
    byOwner: Array<{ userId: string; name: string; value: string; deals: number }>;
  }>;
  leaderboard: Array<{
    rank: number;
    userId: string;
    name: string;
    performanceScore: number;
    wonValue: string;
    conversionRate: number | null;
    contributionShare: number;
  }>;
  needsAttention: Array<{
    userId: string;
    name: string;
    reason: 'overdue_followups' | 'low_conversion' | null;
    overdueFollowUps: number;
    conversionRate: number | null;
  }>;
  executives: Executive[];
  recentOpportunities?: Array<{
    id: string;
    opportunityNo: string;
    title: string;
    accountName: string;
    stageLabel: string;
    status: string;
    expectedValue: string;
    expectedCloseDate: string | null;
    closedAt: string | null;
    ownerName: string;
  }>;
  recentSalesActivities?: Array<{
    id: string;
    subject: string;
    typeLabel: string;
    accountName: string;
    ownerName: string;
    occurredAt: string;
    outcome: string | null;
  }>;
  pendingSalesTasks?: Array<{
    id: string;
    title: string;
    status: string;
    source: string;
    dueAt: string;
    accountName: string;
    assigneeName: string;
  }>;
  service?: {
    assignedComplaints: number;
    openComplaints: number;
    resolvedComplaints: number;
    overdueComplaints: number;
    responseAttainment: number | null;
    resolutionAttainment: number | null;
    responseBreaches: number;
    resolutionBreaches: number;
    averageResponseHours: string | null;
    averageResolutionHours: string | null;
    assignedTasksOpen: number;
    assignedTasksOverdue: number;
    pendingServiceFollowUps: number;
    serviceActivities: number;
    deltas?: { assignedComplaints: number | null; resolvedComplaints: number | null };
    complaintsByStatus: Array<{ status: string; count: number }>;
    complaintsByPriority: Array<{ priority: string; count: number }>;
    executives: ServiceExecutiveRow[];
    recentComplaints: Array<{
      id: string;
      complaintNo: string;
      subject: string;
      accountName: string;
      status: string;
      priority: string;
      assigneeName: string;
      createdAt: string;
      resolvedAt: string | null;
    }>;
    recentServiceTasks: Array<{
      id: string;
      title: string;
      status: string;
      dueAt: string;
      accountName: string;
      assigneeName: string;
      complaintNo: string | null;
    }>;
    recentServiceActivities: Array<{
      id: string;
      subject: string;
      typeLabel: string;
      accountName: string;
      actorName: string;
      occurredAt: string;
      complaintNo: string | null;
    }>;
  } | null;
};

type SortKey = 'rank' | 'name' | 'wonValue' | 'conversionRate' | 'openPipelineValue' | 'activities' | 'overdueFollowUps' | 'performanceScore' | 'contributionShare';
type SortDir = 'asc' | 'desc';

const PRESETS = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'this_year', label: 'This year' },
  { id: 'financial_year', label: 'Financial year' }
] as const;

const BREAKDOWN_META: Array<{ key: keyof Omit<ScoreBreakdown, 'max'>; label: string; hint: string }> = [
  { key: 'wins', label: 'Wins', hint: 'Won deals & value' },
  { key: 'conversion', label: 'Conversion', hint: 'Win rate quality' },
  { key: 'pipeline', label: 'Pipeline', hint: 'Open & weighted forecast' },
  { key: 'activity', label: 'Activity', hint: 'Calls, visits, qualified demand' },
  { key: 'discipline', label: 'Discipline', hint: 'Follow-up hygiene' }
];

function initials(name: string) {
  return name.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'SE';
}

function roleLabel(role: string) {
  if (role === 'SALES_EXECUTIVE') return 'Sales Executive';
  if (role === 'SALES_MANAGER') return 'Sales Manager';
  if (role === 'ADMIN') return 'Admin';
  return role.replaceAll('_', ' ');
}

function attentionLabel(reason: Executive['attention']) {
  if (reason === 'overdue_followups') return 'Overdue follow-ups';
  if (reason === 'low_conversion') return 'Low conversion';
  return null;
}

function scoreTone(score: number) {
  if (score >= 70) return 'ok';
  if (score >= 45) return 'mid';
  return 'low';
}

function shortMonth(period: string) {
  const date = new Date(`${period}-01T00:00:00`);
  return date.toLocaleString('en-IN', { month: 'short' });
}

function DeltaBadge({ value, suffix = '%' }: { value: number | null | undefined; suffix?: string }) {
  if (value == null) return <span className="tp-delta flat"><Minus size={12} /> vs prior</span>;
  if (value === 0) return <span className="tp-delta flat"><Minus size={12} /> 0{suffix}</span>;
  const up = value > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`tp-delta ${up ? 'up' : 'down'}`}>
      <Icon size={12} />
      {up ? '+' : ''}{value}{suffix}
    </span>
  );
}

function DonutChart({
  slices,
  centerLabel,
  centerValue
}: {
  slices: Array<{ label: string; value: number; color: string }>;
  centerLabel: string;
  centerValue: string;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const size = 188;
  const stroke = 24;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const visible = slices.filter((slice) => slice.value > 0);

  return (
    <div className="tp-donut">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--gray-light)" strokeWidth={stroke} />
        {total === 0 ? null : visible.map((slice) => {
          const length = (slice.value / total) * circumference;
          const dash = `${length} ${circumference - length}`;
          const el = (
            <circle
              key={slice.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth={stroke}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += length;
          return el;
        })}
        <text x={size / 2} y={size / 2 - 4} textAnchor="middle" className="tp-donut-value">{centerValue}</text>
        <text x={size / 2} y={size / 2 + 16} textAnchor="middle" className="tp-donut-label">{centerLabel}</text>
      </svg>
      <ul className="tp-donut-legend">
        {slices.map((slice) => (
          <li key={slice.label}>
            <i style={{ background: slice.color }} />
            <span>{slice.label}</span>
            <strong>{slice.value.toLocaleString('en-IN')}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrendChart({ months, currency }: { months: TeamPerformanceData['salesTrend']; currency: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (months.length === 0) return <p className="empty">No monthly trend for this period.</p>;
  const width = 640;
  const height = 220;
  const pad = { l: 56, r: 14, t: 24, b: 36 };
  const values = months.map((month) => Number(month.value));
  const peak = Math.max(1, ...values);
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const slot = innerW / Math.max(months.length, 1);
  const y = (value: number) => pad.t + innerH * (1 - value / peak);
  const active = hover == null ? null : months[hover];

  return (
    <div className="tp-trend">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Team sales booked by month">
        {[0, peak / 2, peak].map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} className="tp-grid" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end" className="tp-axis">{formatMoney(currency, tick)}</text>
          </g>
        ))}
        {months.map((month, index) => {
          const value = values[index];
          const barW = Math.min(36, slot - 12);
          const x = pad.l + slot * index + (slot - barW) / 2;
          const barH = value === 0 ? 8 : Math.max(y(0) - y(value), 4);
          const top = y(0) - barH;
          return (
            <g key={month.period} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + slot * index} y={pad.t} width={slot} height={innerH} fill="transparent" />
              <rect className={`tp-trend-bar ${hover === index ? 'on' : ''}`} x={x} y={top} width={barW} height={barH} rx="6" />
              <text x={pad.l + slot * index + slot / 2} y={height - 12} textAnchor="middle" className="tp-axis">{shortMonth(month.period)}</text>
            </g>
          );
        })}
      </svg>
      {active ? (
        <p className="tp-trend-tip">
          <strong>{shortMonth(active.period)}</strong> · {formatMoney(currency, active.value)} booked · {active.deals} wins
        </p>
      ) : (
        <p className="tp-trend-tip muted">Hover a month to inspect booked sales.</p>
      )}
    </div>
  );
}

function ScoreBars({ breakdown }: { breakdown: ScoreBreakdown }) {
  return (
    <div className="tp-scorebars">
      {BREAKDOWN_META.map((item) => {
        const value = breakdown[item.key];
        const max = breakdown.max[item.key];
        return (
          <div key={item.key} className="tp-scorebar">
            <div className="tp-scorebar-meta">
              <span>{item.label}</span>
              <strong>{value}/{max}</strong>
            </div>
            <div className="tp-bar"><i style={{ width: `${Math.max(4, (value / max) * 100)}%` }} /></div>
            <em>{item.hint}</em>
          </div>
        );
      })}
    </div>
  );
}

function ComparePanel({
  left,
  right,
  currency,
  onClear
}: {
  left: Executive;
  right: Executive;
  currency: string | null;
  onClear: () => void;
}) {
  const rows: Array<{ label: string; left: string; right: string; better: 'left' | 'right' | 'tie' }> = [
    {
      label: 'Performance score',
      left: String(left.performanceScore),
      right: String(right.performanceScore),
      better: left.performanceScore === right.performanceScore ? 'tie' : left.performanceScore > right.performanceScore ? 'left' : 'right'
    },
    {
      label: 'Won value',
      left: formatMoney(currency, left.wonValue),
      right: formatMoney(currency, right.wonValue),
      better: Number(left.wonValue) === Number(right.wonValue) ? 'tie' : Number(left.wonValue) > Number(right.wonValue) ? 'left' : 'right'
    },
    {
      label: 'Conversion',
      left: left.conversionRate == null ? '—' : `${left.conversionRate}%`,
      right: right.conversionRate == null ? '—' : `${right.conversionRate}%`,
      better: (left.conversionRate ?? -1) === (right.conversionRate ?? -1)
        ? 'tie'
        : (left.conversionRate ?? -1) > (right.conversionRate ?? -1) ? 'left' : 'right'
    },
    {
      label: 'Open pipeline',
      left: formatMoney(currency, left.openPipelineValue),
      right: formatMoney(currency, right.openPipelineValue),
      better: Number(left.openPipelineValue) === Number(right.openPipelineValue) ? 'tie' : Number(left.openPipelineValue) > Number(right.openPipelineValue) ? 'left' : 'right'
    },
    {
      label: 'Activities',
      left: String(left.activities),
      right: String(right.activities),
      better: left.activities === right.activities ? 'tie' : left.activities > right.activities ? 'left' : 'right'
    },
    {
      label: 'Visits completed',
      left: String(left.visitsCompleted),
      right: String(right.visitsCompleted),
      better: left.visitsCompleted === right.visitsCompleted ? 'tie' : left.visitsCompleted > right.visitsCompleted ? 'left' : 'right'
    },
    {
      label: 'Overdue follow-ups',
      left: String(left.overdueFollowUps),
      right: String(right.overdueFollowUps),
      better: left.overdueFollowUps === right.overdueFollowUps ? 'tie' : left.overdueFollowUps < right.overdueFollowUps ? 'left' : 'right'
    },
    {
      label: 'Team contribution',
      left: `${left.contributionShare}%`,
      right: `${right.contributionShare}%`,
      better: left.contributionShare === right.contributionShare ? 'tie' : left.contributionShare > right.contributionShare ? 'left' : 'right'
    }
  ];

  return (
    <section className="crm-card tp-compare-panel">
      <div className="bi-card-head">
        <h3><GitCompare size={16} /> Side-by-side comparison</h3>
        <button type="button" className="btn btn-outline btn-sm" onClick={onClear}>Clear</button>
      </div>
      <div className="tp-compare-heads">
        <div className="tp-person">
          <span className="tp-avatar">{initials(left.name)}</span>
          <span><strong>{left.name}</strong><em>Rank #{left.rank}</em></span>
        </div>
        <div className="tp-vs">vs</div>
        <div className="tp-person">
          <span className="tp-avatar">{initials(right.name)}</span>
          <span><strong>{right.name}</strong><em>Rank #{right.rank}</em></span>
        </div>
      </div>
      <div className="tbl-wrap">
        <table className="tp-compare-table">
          <thead>
            <tr><th>Metric</th><th>{left.name.split(' ')[0]}</th><th>{right.name.split(' ')[0]}</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className={row.better === 'left' ? 'win' : ''}>{row.left}</td>
                <td className={row.better === 'right' ? 'win' : ''}>{row.right}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TeamPerformance() {
  const [preset, setPreset] = useState<string>('this_month');
  const [salesExecutiveId, setSalesExecutiveId] = useState('');
  const [serviceExecutiveId, setServiceExecutiveId] = useState('');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'executives' | 'attention'>('executives');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [sortKey, setSortKey] = useState<SortKey>('performanceScore');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const execOptions = useExecutiveOptions();
  const endpoint = useMemo(() => {
    const params = new URLSearchParams({ preset });
    if (salesExecutiveId) params.set('salesExecutiveId', salesExecutiveId);
    if (serviceExecutiveId) params.set('serviceExecutiveId', serviceExecutiveId);
    return `/dashboard/team-performance?${params.toString()}`;
  }, [preset, salesExecutiveId, serviceExecutiveId]);
  const { data, loading, error, reload } = useFetch<TeamPerformanceData>(endpoint);
  const currency = data?.currencyCode ?? null;
  const salesExecList = data?.filters?.salesExecutives ?? execOptions.directory.salesExecutives;
  const serviceExecList = data?.filters?.serviceExecutives ?? execOptions.directory.serviceExecutives;
  const canFilterSales = data?.filters?.canFilterSales ?? execOptions.directory.canFilterSales;
  const canFilterService = data?.filters?.canFilterService ?? execOptions.directory.canFilterService;
  const selectedSalesExec = salesExecList.find((item) => item.id === salesExecutiveId) ?? null;
  const selectedServiceExec = serviceExecList.find((item) => item.id === serviceExecutiveId) ?? null;
  const hasActiveExecutiveFilter = Boolean(salesExecutiveId || serviceExecutiveId || query.trim());

  const resetExecutiveFilters = () => {
    setSalesExecutiveId('');
    setServiceExecutiveId('');
    setQuery('');
    setSelectedId(null);
    setCompareIds([]);
  };

  const refreshAll = () => {
    execOptions.reload();
    reload();
  };

  const executives = useMemo(() => {
    const rows = data?.executives ?? [];
    const needle = query.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (salesExecutiveId) return row.userId === salesExecutiveId;
      if (roleFilter === 'executives' && row.primaryRole !== 'SALES_EXECUTIVE') return false;
      if (roleFilter === 'attention' && !row.attention) return false;
      if (!needle) return true;
      return row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle);
    });
    return [...filtered].sort((a, b) => {
      const direction = sortDir === 'asc' ? 1 : -1;
      const left = a[sortKey];
      const right = b[sortKey];
      if (sortKey === 'name') return String(left).localeCompare(String(right)) * direction;
      const leftNum = left == null ? -1 : Number(left);
      const rightNum = right == null ? -1 : Number(right);
      return (leftNum - rightNum) * direction;
    });
  }, [data?.executives, query, roleFilter, salesExecutiveId, sortDir, sortKey]);

  const selected = useMemo(() => {
    const list = data?.executives ?? [];
    if (selectedId) return list.find((row) => row.userId === selectedId) ?? executives[0] ?? null;
    return executives[0] ?? null;
  }, [data?.executives, executives, selectedId]);

  const comparePair = useMemo(() => {
    if (compareIds.length !== 2 || !data) return null;
    const left = data.executives.find((row) => row.userId === compareIds[0]);
    const right = data.executives.find((row) => row.userId === compareIds[1]);
    if (!left || !right) return null;
    return { left, right };
  }, [compareIds, data]);

  const maxWon = Math.max(1, ...(data?.leaderboard ?? []).map((row) => Number(row.wonValue || 0)));
  const maxScore = Math.max(1, ...(data?.leaderboard ?? []).map((row) => row.performanceScore));
  const comparisonBars = useMemo(() => {
    const rows = (data?.executives ?? [])
      .filter((row) => roleFilter !== 'executives' || row.primaryRole === 'SALES_EXECUTIVE')
      .slice()
      .sort((a, b) => Number(b.wonValue) - Number(a.wonValue))
      .slice(0, 8);
    const peak = Math.max(1, ...rows.map((row) => Number(row.wonValue)));
    return { rows, peak };
  }, [data?.executives, roleFilter]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'name' ? 'asc' : 'desc');
  };

  const toggleCompare = (userId: string) => {
    setCompareIds((current) => {
      if (current.includes(userId)) return current.filter((id) => id !== userId);
      if (current.length >= 2) return [current[1], userId];
      return [...current, userId];
    });
  };

  const SortIcon = sortDir === 'asc' ? ArrowUpWideNarrow : ArrowDownWideNarrow;

  if (loading && !data) {
    return (
      <div className="tp" aria-busy="true" aria-label="Loading team performance">
        <div className="crm-grid g4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="crm-card crm-skel" style={{ minHeight: 120 }} />)}</div>
        <div className="crm-card crm-skel" style={{ minHeight: 360, marginTop: 16 }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="crm-card empty" role="alert">
        <p>Sales executive performance could not be loaded.</p>
        <p className="muted">{error}</p>
        <button className="btn btn-outline" type="button" onClick={reload}>Try again</button>
      </div>
    );
  }

  if (!data) return null;

  const winLossSlices = selected
    ? [
        { label: 'Won', value: selected.won, color: '#0f766e' },
        { label: 'Lost', value: selected.lost, color: '#c2410c' }
      ]
    : [];

  return (
    <div className="tp">
      <div className="crm-head rh-head">
        <div>
          <h1>Executive performance</h1>
          <p>Compare and review sales and service executive performance across wins, pipeline health, conversion, SLA compliance, and follow-up discipline.</p>
        </div>
        <div className="rh-head-actions">
          <button className="btn btn-outline" type="button" onClick={refreshAll} disabled={loading}><RefreshCw size={16} /> Refresh</button>
          <Link className="btn btn-outline" to="/dashboard/reports?tab=analysis">Open analytics</Link>
        </div>
      </div>

      <div className="bi-filters tp-presets" role="tablist" aria-label="Period">
        {PRESETS.map((item) => (
          <button key={item.id} type="button" className={preset === item.id ? 'on' : ''} onClick={() => setPreset(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      <section className="crm-card exec-filter-card" aria-label="Executive filters">
        <div className="exec-filter-grid">
          <ExecutiveSelect
            kind="sales"
            value={salesExecutiveId}
            executives={salesExecList}
            status={execOptions.status}
            canFilter={canFilterSales}
            onChange={(id) => {
              setSalesExecutiveId(id);
              setSelectedId(id || null);
            }}
          />
          <ExecutiveSelect
            kind="service"
            value={serviceExecutiveId}
            executives={serviceExecList}
            status={execOptions.status}
            canFilter={canFilterService}
            onChange={(id) => setServiceExecutiveId(id)}
          />
          <div className="exec-filter-actions">
            {hasActiveExecutiveFilter ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetExecutiveFilters}>
                <RotateCcw size={14} /> Reset Filters
              </button>
            ) : null}
            {loading && data ? <span className="exec-refreshing" role="status">Refreshing…</span> : null}
          </div>
        </div>
        <div className="exec-active-bar">
          <span>Active view:</span>
          <span className="exec-chip">Sales: {selectedSalesExec ? selectedSalesExec.name : 'All Sales Executives'}</span>
          <span className="exec-chip">Service: {selectedServiceExec ? selectedServiceExec.name : 'All Service Executives'}</span>
          {data.salesTarget && !data.salesTarget.configured ? (
            <span className="muted">Sales targets: Not configured in masters</span>
          ) : null}
        </div>
      </section>

      <div className="bi-meta">
        <span>Period <strong>{data.range.from}</strong> → <strong>{data.range.to}</strong></span>
        <span>Compared to <strong>{data.range.previousFrom}</strong> → <strong>{data.range.previousTo}</strong></span>
        <span>Team members <strong>{data.team.memberCount}</strong></span>
        <span>Sales executives <strong>{data.team.executiveCount}</strong></span>
        <span>Updated <strong>{new Date(data.refreshedAt).toLocaleString()}</strong></span>
      </div>

      <div className="crm-grid g4 tp-kpis">
        <article className="crm-card bi-kpi bi-kpi-ok">
          <div className="bi-kpi-top"><span className="bi-kpi-icon"><Trophy size={16} /></span><span className="lbl">Sales booked</span></div>
          <span className="val">{formatMoney(currency, data.totals.wonValue)}</span>
          <span className="bi-trend">{data.totals.won} won · {data.totals.lost} lost</span>
          <DeltaBadge value={data.totals.deltas.wonValue} />
        </article>
        <article className="crm-card bi-kpi bi-kpi-info">
          <div className="bi-kpi-top"><span className="bi-kpi-icon"><Target size={16} /></span><span className="lbl">Open pipeline</span></div>
          <span className="val">{formatMoney(currency, data.totals.openPipelineValue)}</span>
          <span className="bi-trend">{data.totals.openDeals} open deals · weighted {formatMoney(currency, data.totals.weightedForecast)}</span>
        </article>
        <article className="crm-card bi-kpi">
          <div className="bi-kpi-top"><span className="bi-kpi-icon"><TrendingUp size={16} /></span><span className="lbl">Team conversion</span></div>
          <span className="val">{data.totals.conversionRate == null ? '—' : `${data.totals.conversionRate}%`}</span>
          <span className="bi-trend">{data.totals.enquiries} enquiries · {data.totals.activities} activities</span>
          <DeltaBadge value={data.totals.deltas.conversionRate} suffix=" pts" />
        </article>
        <article className={`crm-card bi-kpi ${data.totals.overdueFollowUps > 0 ? 'bi-kpi-warn' : 'bi-kpi-ok'}`}>
          <div className="bi-kpi-top"><span className="bi-kpi-icon"><ClipboardList size={16} /></span><span className="lbl">Follow-up health</span></div>
          <span className="val">{data.totals.overdueFollowUps}</span>
          <span className="bi-trend">Overdue follow-ups · {data.totals.openTasks} open tasks</span>
        </article>
      </div>

      <div className="tp-insights">
        <article className="crm-card">
          <span className="lbl">Top performer</span>
          <strong>{data.insights.topPerformer?.name ?? '—'}</strong>
          <em>{data.insights.topPerformer ? `Score ${data.insights.topPerformer.performanceScore} · ${formatMoney(currency, data.insights.topPerformer.wonValue)}` : 'No closers yet'}</em>
        </article>
        <article className="crm-card">
          <span className="lbl">Average score</span>
          <strong>{data.insights.averageScore}</strong>
          <em>{data.insights.activeClosers} active closers this period</em>
        </article>
        <article className="crm-card">
          <span className="lbl">Avg conversion</span>
          <strong>{data.insights.averageConversion == null ? '—' : `${data.insights.averageConversion}%`}</strong>
          <em>Across executives with closed deals</em>
        </article>
        <article className={`crm-card ${data.insights.attentionCount > 0 ? 'warn' : ''}`}>
          <span className="lbl">Needs coaching</span>
          <strong>{data.insights.attentionCount}</strong>
          <em>{data.insights.salesConcentration}% of booked sales from #1</em>
        </article>
      </div>

      <div className="tp-split">
        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3>Leaderboard</h3>
            <span className="bi-badge">Top performers</span>
          </div>
          {data.leaderboard.length === 0 ? <p className="empty">No team members in scope.</p> : (
            <div className="tp-lead">
              {data.leaderboard.map((row) => (
                <button key={row.userId} type="button" className={`tp-lead-row ${selected?.userId === row.userId ? 'on' : ''}`} onClick={() => setSelectedId(row.userId)}>
                  <span className={`tp-rank r${row.rank}`}>{row.rank}</span>
                  <span className="tp-avatar" aria-hidden="true">{initials(row.name)}</span>
                  <span className="tp-lead-meta">
                    <strong>{row.name}</strong>
                    <em>Score {row.performanceScore} · {row.contributionShare}% of team sales</em>
                    <span className="tp-bar" aria-hidden="true"><i style={{ width: `${Math.max(8, (row.performanceScore / maxScore) * 100)}%` }} /></span>
                  </span>
                  <span className="tp-lead-value">
                    <strong>{formatMoney(currency, row.wonValue)}</strong>
                    <em>won</em>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3>Needs attention</h3>
            <Link className="crm-more" to="/dashboard/tasks?overdue=true">Follow-ups</Link>
          </div>
          {data.needsAttention.length === 0 ? (
            <div className="tp-ok">
              <BadgeCheck size={22} />
              <div>
                <strong>Team looks healthy</strong>
                <p className="muted">No overdue follow-up or low-conversion flags in this period.</p>
              </div>
            </div>
          ) : (
            <ul className="tp-attention">
              {data.needsAttention.map((row) => (
                <li key={row.userId}>
                  <button type="button" onClick={() => { setSelectedId(row.userId); setRoleFilter('attention'); }}>
                    <AlertTriangle size={16} />
                    <span>
                      <strong>{row.name}</strong>
                      <em>{attentionLabel(row.reason)}</em>
                    </span>
                    <span className="tp-chip warn">
                      {row.reason === 'overdue_followups' ? `${row.overdueFollowUps} overdue` : `${row.conversionRate ?? 0}% win rate`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="tp-split">
        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3><BarChart3 size={16} /> Won value by executive</h3>
            <span className="bi-badge">Comparison</span>
          </div>
          {comparisonBars.rows.length === 0 ? <p className="empty">No booked sales in this period.</p> : (
            <div className="tp-hbars">
              {comparisonBars.rows.map((row) => (
                <button key={row.userId} type="button" className={`tp-hbar ${selected?.userId === row.userId ? 'on' : ''}`} onClick={() => setSelectedId(row.userId)}>
                  <div className="tp-hbar-meta">
                    <span>{row.name}</span>
                    <strong>{formatMoney(currency, row.wonValue)}</strong>
                  </div>
                  <div className="tp-bar"><i style={{ width: `${Math.max(4, (Number(row.wonValue) / comparisonBars.peak) * 100)}%` }} /></div>
                  <em>{row.won} wins · {row.conversionRate == null ? 'no closed rate' : `${row.conversionRate}% conversion`}</em>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3>Team sales trend</h3>
            <span className="bi-badge">Monthly</span>
          </div>
          <TrendChart months={data.salesTrend} currency={currency} />
        </section>
      </div>

      <section className="crm-card tp-table-card">
        <div className="tp-table-toolbar">
          <div>
            <h3>Executive scorecard</h3>
            <p className="muted">Select a row for coaching detail. Use Compare to put two executives side by side.</p>
          </div>
          <div className="tp-table-filters">
            <div className="bi-filters">
              <button type="button" className={roleFilter === 'all' ? 'on' : ''} onClick={() => setRoleFilter('all')}>All</button>
              <button type="button" className={roleFilter === 'executives' ? 'on' : ''} onClick={() => setRoleFilter('executives')}>Executives</button>
              <button type="button" className={roleFilter === 'attention' ? 'on' : ''} onClick={() => setRoleFilter('attention')}>Needs attention</button>
            </div>
            <label className="tp-search">
              <span className="bi-sr">Search executive</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or email" />
            </label>
          </div>
        </div>

        {compareIds.length > 0 ? (
          <p className="tp-compare-hint">
            <GitCompare size={14} />
            {compareIds.length === 1 ? 'Select one more executive to compare.' : 'Comparison ready below.'}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setCompareIds([])}>Clear selection</button>
          </p>
        ) : null}

        {executives.length === 0 ? <p className="empty">No executives match these filters.</p> : (
          <div className="tbl-wrap">
            <table className="tp-table">
              <thead>
                <tr>
                  <th>Compare</th>
                  {([
                    ['rank', 'Rank'],
                    ['name', 'Executive'],
                    ['performanceScore', 'Score'],
                    ['wonValue', 'Won value'],
                    ['conversionRate', 'Conversion'],
                    ['contributionShare', 'Share'],
                    ['openPipelineValue', 'Pipeline'],
                    ['activities', 'Activity'],
                    ['overdueFollowUps', 'Overdue']
                  ] as Array<[SortKey, string]>).map(([key, label]) => (
                    <th key={key}>
                      <button type="button" className="tp-sort" onClick={() => toggleSort(key)}>
                        {label}
                        {sortKey === key ? <SortIcon size={14} /> : null}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {executives.map((row) => (
                  <tr key={row.userId} className={selected?.userId === row.userId ? 'on' : ''} onClick={() => setSelectedId(row.userId)}>
                    <td onClick={(event) => event.stopPropagation()}>
                      <label className="tp-check">
                        <input
                          type="checkbox"
                          checked={compareIds.includes(row.userId)}
                          onChange={() => toggleCompare(row.userId)}
                          aria-label={`Compare ${row.name}`}
                        />
                      </label>
                    </td>
                    <td><span className={`tp-rank r${Math.min(row.rank, 3)}`}>{row.rank}</span></td>
                    <td>
                      <div className="tp-person">
                        <span className="tp-avatar">{initials(row.name)}</span>
                        <span>
                          <strong>{row.name}</strong>
                          <em>{roleLabel(row.primaryRole)}</em>
                        </span>
                      </div>
                    </td>
                    <td><span className={`tp-score ${scoreTone(row.performanceScore)}`}>{row.performanceScore}</span></td>
                    <td>
                      <strong>{formatMoney(currency, row.wonValue)}</strong>
                      <div className="small muted">{row.won} won · {row.lost} lost</div>
                      <DeltaBadge value={row.deltas.wonValue} />
                    </td>
                    <td>
                      {row.conversionRate == null ? '—' : `${row.conversionRate}%`}
                      <div><DeltaBadge value={row.deltas.conversionRate} suffix=" pts" /></div>
                    </td>
                    <td>{row.contributionShare}%</td>
                    <td>
                      <strong>{formatMoney(currency, row.openPipelineValue)}</strong>
                      <div className="small muted">{row.openDeals} open</div>
                    </td>
                    <td>
                      <div className="tp-act">
                        <span title="Activities"><Activity size={13} /> {row.activities}</span>
                        <span title="Visits"><MapPin size={13} /> {row.visitsCompleted}</span>
                      </div>
                    </td>
                    <td>
                      {row.overdueFollowUps > 0
                        ? <span className="tp-chip warn">{row.overdueFollowUps}</span>
                        : <span className="tp-chip ok">0</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {comparePair ? (
        <ComparePanel
          left={comparePair.left}
          right={comparePair.right}
          currency={currency}
          onClear={() => setCompareIds([])}
        />
      ) : null}

      {selected ? (
        <section className="crm-card tp-detail">
          <div className="tp-detail-head">
            <div className="tp-person lg">
              <span className="tp-avatar lg">{initials(selected.name)}</span>
              <div>
                <h3>{selected.name}</h3>
                <p className="muted">{selected.email} · {roleLabel(selected.primaryRole)}</p>
              </div>
            </div>
            <div className="tp-detail-score">
              <span className="lbl">Performance score</span>
              <strong className={scoreTone(selected.performanceScore)}>{selected.performanceScore}</strong>
              <em>Rank #{selected.rank} of {data.team.memberCount} · {selected.contributionShare}% of team sales</em>
            </div>
          </div>

          <div className="crm-grid g4">
            <div className="rh-mini bi-kpi-ok">
              <span className="lbl">Won value</span>
              <strong>{formatMoney(currency, selected.wonValue)}</strong>
              <span className="small muted">{selected.won} deals</span>
              <DeltaBadge value={selected.deltas.wonValue} />
            </div>
            <div className="rh-mini">
              <span className="lbl">Lost value</span>
              <strong>{formatMoney(currency, selected.lostValue)}</strong>
              <span className="small muted">{selected.lost} deals</span>
            </div>
            <div className="rh-mini bi-kpi-info">
              <span className="lbl">Open pipeline</span>
              <strong>{formatMoney(currency, selected.openPipelineValue)}</strong>
              <span className="small muted">{selected.openDeals} open · weighted {formatMoney(currency, selected.weightedForecast)}</span>
            </div>
            <div className="rh-mini">
              <span className="lbl">Conversion</span>
              <strong>{selected.conversionRate == null ? '—' : `${selected.conversionRate}%`}</strong>
              <span className="small muted">{selected.averageClosureHours ? `Avg close ${selected.averageClosureHours}h` : 'No closed deals yet'}</span>
              <DeltaBadge value={selected.deltas.conversionRate} suffix=" pts" />
            </div>
          </div>

          <div className="tp-detail-grid tp-detail-grid-4">
            <article>
              <h4><Users size={15} /> Demand & pipeline</h4>
              <ul>
                <li><span>Enquiries owned</span><strong>{selected.enquiries}</strong></li>
                <li><span>Qualified / converted</span><strong>{selected.enquiriesQualified}</strong></li>
                <li><span>Deals created</span><strong>{selected.dealsCreated}</strong></li>
                <li><span>Open tasks</span><strong>{selected.openTasks}</strong></li>
              </ul>
            </article>
            <article>
              <h4><Activity size={15} /> Field & engagement</h4>
              <ul>
                <li><span>Activities logged</span><strong>{selected.activities}</strong></li>
                <li><span>Visits completed</span><strong>{selected.visitsCompleted}</strong></li>
                <li><span>Overdue follow-ups</span><strong className={selected.overdueFollowUps > 0 ? 'bad' : ''}>{selected.overdueFollowUps}</strong></li>
                <li><span>Attention flag</span><strong>{attentionLabel(selected.attention) ?? 'None'}</strong></li>
              </ul>
            </article>
            <article>
              <h4><TrendingUp size={15} /> Score breakdown</h4>
              {selected.scoreBreakdown
                ? <ScoreBars breakdown={selected.scoreBreakdown} />
                : <p className="muted">Score components unavailable.</p>}
            </article>
            <article>
              <h4><Trophy size={15} /> Win / loss mix</h4>
              <DonutChart
                slices={winLossSlices}
                centerLabel="closed"
                centerValue={String(selected.won + selected.lost)}
              />
              <div className="tp-compare" style={{ marginTop: 12 }}>
                <div>
                  <span>Won value vs leader</span>
                  <span className="tp-bar"><i style={{ width: `${Math.max(4, (Number(selected.wonValue) / maxWon) * 100)}%` }} /></span>
                </div>
                <div>
                  <span>Score vs leader</span>
                  <span className="tp-bar"><i style={{ width: `${Math.max(4, (selected.performanceScore / maxScore) * 100)}%` }} /></span>
                </div>
              </div>
            </article>
          </div>

          <div className="tp-detail-links">
            <Link className="btn btn-outline btn-sm" to={`/dashboard/opportunities?ownerUserId=${selected.userId}`}>Opportunities</Link>
            <Link className="btn btn-outline btn-sm" to={`/dashboard/opportunities?ownerUserId=${selected.userId}&status=WON`}>Won deals</Link>
            <Link className="btn btn-outline btn-sm" to="/dashboard/tasks?overdue=true">Follow-ups</Link>
            <Link className="btn btn-outline btn-sm" to="/dashboard/visits">Visits</Link>
            <Link className="btn btn-outline btn-sm" to="/dashboard/reports?tab=analysis">Full analytics</Link>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => toggleCompare(selected.userId)}>
              <GitCompare size={14} /> {compareIds.includes(selected.userId) ? 'Remove from compare' : 'Add to compare'}
            </button>
          </div>
        </section>
      ) : null}

      <div className="tp-split">
        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3><Target size={16} /> Opportunity details</h3>
            <span className="bi-badge">{data.recentOpportunities?.length ?? 0} shown</span>
          </div>
          {!data.recentOpportunities || data.recentOpportunities.length === 0 ? (
            <p className="empty">No matching opportunities for the selected sales executive and period.</p>
          ) : (
            <ul className="tp-detail-list">
              {data.recentOpportunities.map((opp) => (
                <li key={opp.id}>
                  <span>
                    <strong><Link to={`/dashboard/opportunities/${opp.id}`}>{opp.opportunityNo} · {opp.title}</Link></strong>
                    <em>{opp.accountName} · {opp.stageLabel} ({opp.status}) · {opp.ownerName}</em>
                  </span>
                  <strong>{formatMoney(currency, opp.expectedValue)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="crm-card bi-viz">
          <div className="bi-card-head">
            <h3><Activity size={16} /> Sales activities & pending tasks</h3>
            <span className="bi-badge">{(data.recentSalesActivities?.length ?? 0) + (data.pendingSalesTasks?.length ?? 0)} items</span>
          </div>
          {(!data.recentSalesActivities?.length && !data.pendingSalesTasks?.length) ? (
            <p className="empty">No matching sales activities or pending tasks.</p>
          ) : (
            <ul className="tp-detail-list">
              {(data.pendingSalesTasks ?? []).slice(0, 4).map((task) => (
                <li key={`t-${task.id}`}>
                  <span>
                    <strong><Link to={`/dashboard/tasks/${task.id}`}>{task.title}</Link></strong>
                    <em>Task ({task.status}) · {task.accountName} · {task.assigneeName}</em>
                  </span>
                  <em>Due {new Date(task.dueAt).toLocaleDateString('en-IN')}</em>
                </li>
              ))}
              {(data.recentSalesActivities ?? []).slice(0, 4).map((act) => (
                <li key={`a-${act.id}`}>
                  <span>
                    <strong>{act.subject}</strong>
                    <em>{act.typeLabel} · {act.accountName} · {act.ownerName}</em>
                  </span>
                  <em>{new Date(act.occurredAt).toLocaleDateString('en-IN')}</em>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {data.service ? (
        <>
          <div className="tp-section-head">
            <h2><Wrench size={18} /> Service Executive Performance</h2>
            <span className="exec-chip">
              {selectedServiceExec ? selectedServiceExec.name : 'All Service Executives'}
            </span>
          </div>

          <div className="crm-grid g4 tp-kpis">
            <article className="crm-card bi-kpi bi-kpi-info">
              <div className="bi-kpi-top"><span className="bi-kpi-icon"><ClipboardList size={16} /></span><span className="lbl">Assigned complaints</span></div>
              <span className="val">{data.service.assignedComplaints}</span>
              <span className="bi-trend">{data.service.openComplaints} open · {data.service.resolvedComplaints} resolved</span>
              <DeltaBadge value={data.service.deltas?.assignedComplaints} />
            </article>
            <article className={`crm-card bi-kpi ${data.service.overdueComplaints > 0 ? 'bi-kpi-bad' : 'bi-kpi-ok'}`}>
              <div className="bi-kpi-top"><span className="bi-kpi-icon"><ShieldAlert size={16} /></span><span className="lbl">Overdue complaints</span></div>
              <span className="val">{data.service.overdueComplaints}</span>
              <span className="bi-trend">{data.service.resolutionBreaches} resolution breaches · {data.service.responseBreaches} response breaches</span>
            </article>
            <article className="crm-card bi-kpi bi-kpi-ok">
              <div className="bi-kpi-top"><span className="bi-kpi-icon"><Clock3 size={16} /></span><span className="lbl">Response & resolution time</span></div>
              <span className="val">{data.service.averageResolutionHours ? `${data.service.averageResolutionHours}h` : '—'}</span>
              <span className="bi-trend">
                Avg response {data.service.averageResponseHours ? `${data.service.averageResponseHours}h` : '—'} · SLA {data.service.resolutionAttainment != null ? `${data.service.resolutionAttainment}%` : '—'}
              </span>
            </article>
            <article className={`crm-card bi-kpi ${data.service.assignedTasksOverdue > 0 ? 'bi-kpi-warn' : 'bi-kpi-ok'}`}>
              <div className="bi-kpi-top"><span className="bi-kpi-icon"><CheckCircle2 size={16} /></span><span className="lbl">Service tasks & activities</span></div>
              <span className="val">{data.service.assignedTasksOpen}</span>
              <span className="bi-trend">{data.service.pendingServiceFollowUps} pending follow-ups · {data.service.serviceActivities} activities</span>
            </article>
          </div>

          <section className="crm-card tp-table-card">
            <div className="bi-card-head">
              <h3>Service executive SLA & workload</h3>
              <span className="bi-badge">{data.service.executives.length} in scope</span>
            </div>
            {data.service.executives.length === 0 ? (
              <p className="empty">No service executive records match the current filter.</p>
            ) : (
              <div className="tbl-wrap">
                <table className="tp-table">
                  <thead>
                    <tr>
                      <th>Service executive</th>
                      <th>Assigned</th>
                      <th>Open</th>
                      <th>Resolved</th>
                      <th>Overdue</th>
                      <th>Response SLA</th>
                      <th>Avg response</th>
                      <th>Resolution SLA</th>
                      <th>Avg resolution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.service.executives.map((row) => (
                      <tr key={row.userId}>
                        <td><strong>{row.name}</strong></td>
                        <td>{row.assigned}</td>
                        <td>{row.open}</td>
                        <td>{row.resolved}</td>
                        <td>{row.overdue > 0 ? <span className="tp-chip warn">{row.overdue}</span> : <span className="tp-chip ok">0</span>}</td>
                        <td>{row.responseAttainment == null ? '—' : `${row.responseAttainment}%`}</td>
                        <td>{row.averageResponseHours == null ? '—' : `${row.averageResponseHours}h`}</td>
                        <td>{row.resolutionAttainment == null ? '—' : `${row.resolutionAttainment}%`}</td>
                        <td>{row.averageResolutionHours == null ? '—' : `${row.averageResolutionHours}h`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="tp-split">
            <section className="crm-card bi-viz">
              <div className="bi-card-head">
                <h3>Assigned complaints</h3>
                <Link className="crm-more" to="/dashboard/complaints">View all</Link>
              </div>
              {data.service.recentComplaints.length === 0 ? (
                <p className="empty">No complaints match the selected service executive and period.</p>
              ) : (
                <ul className="tp-detail-list">
                  {data.service.recentComplaints.map((item) => (
                    <li key={item.id}>
                      <span>
                        <strong><Link to={`/dashboard/complaints/${item.id}`}>{item.complaintNo} · {item.subject}</Link></strong>
                        <em>{item.accountName} · {item.priority} · {item.assigneeName}</em>
                      </span>
                      <span className="exec-chip">{item.status.replaceAll('_', ' ')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="crm-card bi-viz">
              <div className="bi-card-head">
                <h3>Service tasks & activity history</h3>
                <span className="bi-badge">{data.service.recentServiceTasks.length + data.service.recentServiceActivities.length} items</span>
              </div>
              {data.service.recentServiceTasks.length === 0 && data.service.recentServiceActivities.length === 0 ? (
                <p className="empty">No assigned service tasks or service activities for this filter.</p>
              ) : (
                <ul className="tp-detail-list">
                  {data.service.recentServiceTasks.slice(0, 4).map((task) => (
                    <li key={`st-${task.id}`}>
                      <span>
                        <strong><Link to={`/dashboard/tasks/${task.id}`}>{task.title}</Link></strong>
                        <em>Service task ({task.status}){task.complaintNo ? ` · ${task.complaintNo}` : ''} · {task.assigneeName}</em>
                      </span>
                      <em>Due {new Date(task.dueAt).toLocaleDateString('en-IN')}</em>
                    </li>
                  ))}
                  {data.service.recentServiceActivities.slice(0, 4).map((act) => (
                    <li key={`sa-${act.id}`}>
                      <span>
                        <strong>{act.subject}</strong>
                        <em>{act.typeLabel}{act.complaintNo ? ` · ${act.complaintNo}` : ''} · {act.actorName}</em>
                      </span>
                      <em>{new Date(act.occurredAt).toLocaleDateString('en-IN')}</em>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

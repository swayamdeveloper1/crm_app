import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BadgeDollarSign, CheckCircle2, ClipboardCheck, Download, Hourglass,
  Inbox, Printer, RefreshCw, RotateCcw, Target, TrendingUp
} from 'lucide-react';
import { useFetch } from '../../hooks/useFetch';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { ExecutiveSelect, type ExecutiveOption, useExecutiveOptions } from '../../components/forms/ExecutiveSelect';
import { AccountSelect } from '../../components/forms/LinkedSelects';
import { apiRequest } from '../../services/api';

type MonthSales = { period: string; value: string; deals: number; unpriced: number };
type Stage = { code: string; label: string; count: number; value: string };
type EnquiryFunnel = {
  received: number; fresh: number; contacted: number; converted: number; lost: number;
  conversionPercent: number | null; currentMonth: number; previousMonth: number;
};
type Business = {
  moneyReceived: null;
  currencyCode: string | null;
  financialYear: { startYear: number; from: string; to: string; label: string; years: number[] };
  currentMonth: string;
  previousMonth: string;
  sales: {
    months: MonthSales[];
    currencyCode: string | null;
    otherCurrencies: Array<{ currencyCode: string; value: string }>;
    current: MonthSales;
    previous: MonthSales;
    yearTotal: string;
    zeroMonths: number;
    trailingZeroMonths: number;
    unpricedWins: number;
  } | null;
  enquiries: EnquiryFunnel | null;
  pipeline: { stages: Stage[]; wonValue: string; openValue: string } | null;
  activeOpportunities: { count: number; value: string } | null;
  pendingApprovals: number | null;
  overdueFollowUps: number | null;
  insight: {
    mode: 'current_month' | 'closed_year';
    currentValue: string;
    previousValue: string;
    yearTotal: string;
    zeroMonths: number;
    trailingZeroMonths: number;
    unpricedWins: number;
    otherCurrencies: Array<{ currencyCode: string; value: string }>;
  } | null;
};

type Executive = {
  refreshedAt: string;
  currencyCode: string | null;
  range: { timezone: string; from?: string; to?: string };
  filters?: {
    canFilterSales: boolean;
    canFilterService: boolean;
    salesExecutives: ExecutiveOption[];
    serviceExecutives: ExecutiveOption[];
  };
  business: Business;
};

type SummarySlice = {
  sales: null | {
    currencyCode?: string | null;
    quotations?: Array<{ status: string; count: number; value: string }>;
    openByOwner?: Array<{ owner: string; count: number; value: string }>;
    performance?: { won: number; lost: number; wonExpectedValue: string; lostExpectedValue: string; conversionRate: number | null };
    tasks?: { open: number; overdue: number };
    taskStatuses?: Array<{ status: string; count: number }>;
    taskCompletionRate?: number | null;
    followUps?: { upcoming: number; overdue: number; completed: number; completionRate: number | null };
    enquiryOwners?: Array<{ owner: string; owned: number; assigned: number; qualified: number }>;
    activityOwners?: Array<{ owner: string; count: number }>;
    activityTypes?: Array<{ label: string; count: number }>;
    visitsCompleted?: Array<{ assignee: string; count: number }>;
    overdueFollowUps?: Array<{ assignee: string; count: number }>;
    lostOwners?: Array<{ owner: string; count: number; value: string }>;
    forecast?: { owners?: Array<{ owner: string; count: number; expected_value: string; weighted_value: string }> };
  };
  service: null | {
    open?: number;
    overdue?: number;
    resolved?: number;
    responseAttainment?: number | null;
    resolutionAttainment?: number | null;
    averageResponseHours?: string;
    averageResolutionHours?: string;
    complaints?: Array<{ status: string; count: number }>;
    priorities?: Array<{ priority: string; count: number }>;
    assignees?: Array<{ assignee: string; count: number }>;
  };
  work?: null | {
    taskStatuses?: Array<{ status: string; count: number }>;
    taskCompletionRate?: number | null;
    followUps?: { upcoming: number; overdue: number; completed: number; completionRate: number | null };
    activityTypes?: Array<{ label: string; count: number }>;
  };
};

type ViewTab = 'executive' | 'pipeline' | 'quotations' | 'team' | 'ops';

const FUNNEL = [
  { key: 'fresh', label: 'New', note: 'Not contacted yet', color: '#0f766e' },
  { key: 'contacted', label: 'Contacted', note: 'Contacted or qualified', color: '#0369a1' },
  { key: 'converted', label: 'Converted', note: 'Became an opportunity', color: '#15803d' },
  { key: 'lost', label: 'Lost', note: 'Closed without conversion', color: '#b3261e' }
] as const;

const VIEW_TABS: Array<{ id: ViewTab; label: string }> = [
  { id: 'executive', label: 'Executive Overview' },
  { id: 'pipeline', label: 'Pipeline & Enquiries' },
  { id: 'quotations', label: 'Quotations & Approvals' },
  { id: 'team', label: 'Executive Performance' },
  { id: 'ops', label: 'Operational Insights' }
];

function monthName(period: string) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function shortMonth(period: string) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function moneyTrend(currency: string | null, current: string, previous: string) {
  const now = Number(current);
  const then = Number(previous);
  if (now === then) return { tone: 'flat' as const, text: then === 0 ? 'No sales booked last month either' : `Same as last month (${formatMoney(currency, previous)})`, pct: null as number | null };
  if (then === 0) return { tone: 'up' as const, text: `Up from ${formatMoney(currency, previous)} last month`, pct: null };
  const pct = Math.round(((now - then) / Math.abs(then)) * 1000) / 10;
  return { tone: now > then ? 'up' as const : 'down' as const, text: `${now > then ? 'Up' : 'Down'} ${Math.abs(pct)}% vs last month`, pct };
}

function countTrend(current: number, previous: number) {
  if (current === previous) return { tone: 'flat' as const, text: previous === 0 ? 'None last month either' : `Same as last month (${previous.toLocaleString('en-IN')})` };
  if (previous === 0) return { tone: 'up' as const, text: `${current.toLocaleString('en-IN')} this month. None last month.` };
  return { tone: current > previous ? 'up' as const : 'down' as const, text: `${current > previous ? 'Up from' : 'Down from'} ${previous.toLocaleString('en-IN')} last month` };
}

function axisMoney(currency: string | null, value: number) {
  const code = currency && /^[A-Z]{3}$/.test(currency) && currency !== 'AED' ? currency : CURRENCY_CONFIG.code;
  if (code !== CURRENCY_CONFIG.code) return formatMoney(code, value);
  const abs = Math.abs(value);
  if (abs >= 10000000) return `₹${(value / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
  if (abs >= 100000) return `₹${(value / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} L`;
  return formatMoney(CURRENCY_CONFIG.code, value);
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
  const size = 220;
  const stroke = 28;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const visible = slices.filter((slice) => slice.value > 0);

  return (
    <div className="bi-donut">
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
        <text x={size / 2} y={size / 2 - 6} textAnchor="middle" className="bi-donut-value">{centerValue}</text>
        <text x={size / 2} y={size / 2 + 16} textAnchor="middle" className="bi-donut-label">{centerLabel}</text>
      </svg>
      <ul className="bi-donut-legend">
        {slices.map((slice) => (
          <li key={slice.label}>
            <i style={{ background: slice.color }} />
            <span>{slice.label}</span>
            <strong>{slice.value.toLocaleString('en-IN')}</strong>
            <em>{total === 0 ? '0%' : `${Math.round((slice.value / total) * 100)}%`}</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HBarChart({
  rows,
  valueLabel
}: {
  rows: Array<{ label: string; value: number; display: string }>;
  valueLabel: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="bi-hbars" aria-label={valueLabel}>
      {rows.length === 0 ? <p className="muted">No data for this view.</p> : rows.map((row) => (
        <div className="bi-hbar" key={row.label}>
          <div className="bi-hbar-meta">
            <span title={row.label}>{row.label}</span>
            <strong>{row.display}</strong>
          </div>
          <div className="bi-hbar-track"><i style={{ width: `${Math.max(4, (row.value / max) * 100)}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function AreaTimeline({ months, currency }: { months: MonthSales[]; currency: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const height = 260;
  const pad = { l: 64, r: 16, t: 28, b: 40 };
  const values = months.map((month) => Number(month.value));
  const headcounts = months.map((month) => month.deals);
  const peakMoney = Math.max(1, ...values);
  const peakDeals = Math.max(1, ...headcounts);
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const x = (index: number) => pad.l + (innerW * index) / Math.max(months.length - 1, 1);
  const yMoney = (value: number) => pad.t + innerH * (1 - value / peakMoney);
  const yDeals = (value: number) => pad.t + innerH * (1 - value / peakDeals);
  const area = months.map((month, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${yMoney(Number(month.value))}`).join(' ');
  const areaClose = months.length
    ? `${area} L${x(months.length - 1)},${pad.t + innerH} L${x(0)},${pad.t + innerH} Z`
    : '';
  const lineDeals = months.map((month, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${yDeals(month.deals)}`).join(' ');
  const active = hover == null ? null : months[hover];

  return (
    <div className="bi-area">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Sales and wins timeline">
        <defs>
          <linearGradient id="biAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f766e" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#0f766e" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => {
          const y = pad.t + innerH * (1 - ratio);
          return <line key={ratio} x1={pad.l} x2={width - pad.r} y1={y} y2={y} className="bp-grid" />;
        })}
        {areaClose ? <path d={areaClose} fill="url(#biAreaFill)" /> : null}
        {area ? <path d={area} fill="none" stroke="#0f766e" strokeWidth="2.5" /> : null}
        {lineDeals ? <path d={lineDeals} fill="none" stroke="#0369a1" strokeWidth="2" strokeDasharray="4 3" /> : null}
        {months.map((month, index) => (
          <g key={month.period} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
            <circle cx={x(index)} cy={yMoney(Number(month.value))} r={hover === index ? 5 : 3.5} fill="#0f766e" />
            <text x={x(index)} y={height - 14} textAnchor="middle" className="bp-axis">{shortMonth(month.period)}</text>
          </g>
        ))}
        <text x={pad.l - 8} y={pad.t + 4} textAnchor="end" className="bp-axis">{axisMoney(currency, peakMoney)}</text>
        <text x={pad.l - 8} y={pad.t + innerH + 4} textAnchor="end" className="bp-axis">{axisMoney(currency, 0)}</text>
      </svg>
      <div className="bp-legend">
        <span><i className="up" /> Sales booked</span>
        <span><i style={{ background: '#0369a1' }} /> Priced wins</span>
      </div>
      {active ? (
        <p className="bp-tip" role="status">
          <strong>{monthName(active.period)}</strong>
          <span>{formatMoney(currency, active.value)} sales booked</span>
          <span>{active.deals.toLocaleString('en-IN')} priced {active.deals === 1 ? 'win' : 'wins'}</span>
        </p>
      ) : <p className="bp-tip quiet">Hover a month to compare sales booked and win count.</p>}
    </div>
  );
}

function SalesChart({ months, currency }: { months: MonthSales[]; currency: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 960;
  const height = 280;
  const pad = { l: 78, r: 18, t: 36, b: 46 };
  const values = months.map((month) => Number(month.value));
  const peak = Math.max(0, ...values);
  const max = peak === 0 ? 1 : peak;
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const slot = innerW / Math.max(months.length, 1);
  const y = (value: number) => pad.t + innerH * (1 - value / max);
  const ticks = peak === 0 ? [0] : [0, peak / 2, peak];
  const active = hover == null ? null : months[hover];
  return (
    <div className="bp-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly sales booked including zero months">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} className="bp-grid" />
            <text x={pad.l - 10} y={y(tick) + 4} textAnchor="end" className="bp-axis">{axisMoney(currency, tick)}</text>
          </g>
        ))}
        {months.map((month, index) => {
          const value = values[index];
          const previous = index === 0 ? 0 : values[index - 1];
          const barW = Math.min(42, slot - 18);
          const x = pad.l + slot * index + (slot - barW) / 2;
          const zero = value === 0;
          const barH = zero ? 14 : Math.max(y(0) - y(value), 4);
          const top = y(0) - barH;
          const tone = zero ? 'zero' : value >= previous ? 'up' : 'down';
          return (
            <g key={month.period} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
              <rect className={`bp-bar ${tone}`} x={x} y={top} width={barW} height={barH} rx="6" />
              <text x={x + barW / 2} y={top - 8} textAnchor="middle" className={zero ? 'bp-zero' : 'bp-bar-label'}>
                {zero ? formatMoney(currency, 0) : axisMoney(currency, value)}
              </text>
              <text x={pad.l + slot * index + slot / 2} y={height - 16} textAnchor="middle" className="bp-axis">{shortMonth(month.period)}</text>
            </g>
          );
        })}
      </svg>
      <div className="bp-legend">
        <span><i className="up" /> Higher than previous month</span>
        <span><i className="down" /> Lower than previous month</span>
        <span><i className="zero" /> No sales booked</span>
      </div>
      {active ? (
        <p className="bp-tip" role="status">
          <strong>{monthName(active.period)}</strong>
          <span>{formatMoney(currency, active.value)} sales booked</span>
          <span>{active.deals.toLocaleString('en-IN')} priced {active.deals === 1 ? 'win' : 'wins'}</span>
          <Link className="crm-more" to="/dashboard/opportunities?status=WON">View won opportunities</Link>
        </p>
      ) : <p className="bp-tip quiet">Hover a month to see the exact sales amount. Months with ₹0 stay on the chart.</p>}
    </div>
  );
}

function Kpi({
  icon, title, value, note, trend, tone, href, accent = 'default'
}: {
  icon: ReactNode; title: string; value: string | null; note: string; trend?: string; tone?: 'up' | 'down' | 'flat'; href: string; accent?: 'default' | 'warn' | 'info' | 'ok' | 'bad';
}) {
  return (
    <Link className={`crm-card bi-kpi bi-kpi-${accent}`} to={href}>
      <div className="bi-kpi-top">
        <div className="bi-kpi-icon">{icon}</div>
        <span className="lbl">{title}</span>
      </div>
      <span className="val">{value ?? '—'}</span>
      <span className="small muted">{note}</span>
      {trend ? <span className={`bi-trend ${tone ?? 'flat'}`}>{trend}</span> : null}
    </Link>
  );
}

export function AnalysisDashboard() {
  const [year, setYear] = useState<number | null>(null);
  const [salesExecutiveId, setSalesExecutiveId] = useState('');
  const [serviceExecutiveId, setServiceExecutiveId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [view, setView] = useState<ViewTab>('executive');
  const [showSlicers, setShowSlicers] = useState(true);
  const execOptions = useExecutiveOptions();

  const endpoint = useMemo(() => {
    const params = new URLSearchParams({ preset: 'financial_year' });
    if (year != null) params.set('year', String(year));
    if (salesExecutiveId) params.set('salesExecutiveId', salesExecutiveId);
    if (serviceExecutiveId) params.set('serviceExecutiveId', serviceExecutiveId);
    if (accountId) params.set('accountId', accountId);
    return `/dashboard/executive?${params.toString()}`;
  }, [year, salesExecutiveId, serviceExecutiveId, accountId]);
  const { data, loading, error, reload } = useFetch<Executive>(endpoint);
  const [summary, setSummary] = useState<SummarySlice | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  useEffect(() => {
    const business = data?.business;
    if (!business) return;
    let cancelled = false;
    setSummaryLoading(true);
    const params = new URLSearchParams({ from: business.financialYear.from, to: business.financialYear.to });
    if (salesExecutiveId) params.set('salesExecutiveId', salesExecutiveId);
    if (serviceExecutiveId) params.set('serviceExecutiveId', serviceExecutiveId);
    if (accountId) params.set('accountId', accountId);
    apiRequest(`/reports/summary?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setSummary(res.data as SummarySlice);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data?.business?.financialYear.from, data?.business?.financialYear.to, salesExecutiveId, serviceExecutiveId, accountId]);

  const salesExecList = data?.filters?.salesExecutives ?? execOptions.directory.salesExecutives;
  const serviceExecList = data?.filters?.serviceExecutives ?? execOptions.directory.serviceExecutives;
  const canFilterSales = data?.filters?.canFilterSales ?? execOptions.directory.canFilterSales;
  const canFilterService = data?.filters?.canFilterService ?? execOptions.directory.canFilterService;
  const selectedSalesExec = salesExecList.find((item) => item.id === salesExecutiveId) ?? null;
  const selectedServiceExec = serviceExecList.find((item) => item.id === serviceExecutiveId) ?? null;
  const hasActiveFilters = Boolean(salesExecutiveId || serviceExecutiveId || accountId || year != null);
  const resetFilters = () => {
    setYear(null);
    setSalesExecutiveId('');
    setServiceExecutiveId('');
    setAccountId('');
  };
  const refreshDashboard = () => {
    execOptions.reload();
    reload();
  };

  const business = data?.business;
  const currency = business?.currencyCode ?? data?.currencyCode ?? null;
  const salesTrend = business?.sales ? moneyTrend(currency, business.sales.current.value, business.sales.previous.value) : null;
  const enquiryTrend = business?.enquiries ? countTrend(business.enquiries.currentMonth, business.enquiries.previousMonth) : null;
  const quotes = summary?.sales?.quotations ?? [];
  const quoteValue = (status: string) => quotes.find((row) => row.status === status);
  const conversion = summary?.sales?.performance?.conversionRate;
  const openPipeline = business?.activeOpportunities;
  const activityTypeRows = (summary?.sales?.activityTypes ?? summary?.work?.activityTypes ?? []).map((row) => ({
    label: row.label,
    value: row.count,
    display: row.count.toLocaleString('en-IN')
  }));
  const serviceAssigneeRows = (summary?.service?.assignees ?? []).map((row) => ({
    label: row.assignee,
    value: row.count,
    display: row.count.toLocaleString('en-IN')
  }));
  const taskStatuses = summary?.sales?.taskStatuses ?? summary?.work?.taskStatuses ?? [];
  const taskCompletionRate = summary?.sales?.taskCompletionRate ?? summary?.work?.taskCompletionRate ?? null;
  const followUpStats = summary?.sales?.followUps ?? summary?.work?.followUps ?? null;
  const pendingQuotes = (quoteValue('SUBMITTED')?.count ?? business?.pendingApprovals ?? 0);
  const approvedQuotes = quoteValue('APPROVED')?.count ?? 0;
  const rejectedQuotes = quoteValue('REJECTED')?.count ?? 0;
  const acceptedQuotes = quoteValue('ACCEPTED')?.count ?? 0;
  const draftQuotes = quoteValue('DRAFT')?.count ?? 0;
  const ownerRows = (summary?.sales?.openByOwner ?? []).slice(0, 8).map((row) => ({
    label: row.owner,
    value: Number(row.value) || row.count,
    display: `${row.count} · ${formatMoney(currency, row.value)}`
  }));
  const stageRows = (business?.pipeline?.stages ?? []).map((stage) => ({
    label: stage.label,
    value: Number(stage.value) || stage.count,
    display: `${stage.count} · ${formatMoney(currency, stage.value)}`
  }));
  const enquirySlices = business?.enquiries
    ? FUNNEL.map((item) => ({ label: item.label, value: business.enquiries![item.key], color: item.color }))
    : [];
  const quoteSlices = [
    { label: 'Draft', value: draftQuotes, color: '#64748b' },
    { label: 'Submitted', value: pendingQuotes, color: '#d97706' },
    { label: 'Approved', value: approvedQuotes, color: '#0f766e' },
    { label: 'Accepted', value: acceptedQuotes, color: '#15803d' },
    { label: 'Rejected', value: rejectedQuotes, color: '#b3261e' }
  ];
  const winLossSlices = [
    { label: 'Won', value: summary?.sales?.performance?.won ?? 0, color: '#0f766e' },
    { label: 'Lost', value: summary?.sales?.performance?.lost ?? 0, color: '#b3261e' }
  ];
  const refreshed = data?.refreshedAt
    ? new Date(data.refreshedAt).toLocaleString('en-IN')
    : '—';
  const rowCount = (summary?.sales?.openByOwner?.reduce((sum, row) => sum + row.count, 0) ?? 0)
    + (business?.enquiries?.received ?? 0)
    + quotes.reduce((sum, row) => sum + row.count, 0);

  const printPage = () => window.print();
  const exportCsvHint = () => {
    const params = new URLSearchParams({ tab: 'reports' });
    window.location.assign(`/dashboard/reports?${params.toString()}`);
  };

  return (
    <div className="bp rh-analysis bi-dash">
      <div className="bi-dash-head">
        <div className="crm-row bi-dash-actions">
          <button className="btn btn-outline btn-sm" type="button" onClick={refreshDashboard} disabled={loading || summaryLoading}><RefreshCw size={14} /> Refresh</button>
          <button className="btn btn-outline btn-sm" type="button" onClick={exportCsvHint}><Download size={14} /> Export CSV</button>
          <button className="btn btn-outline btn-sm" type="button" onClick={printPage}><Printer size={14} /> Print</button>
          <Link className="btn btn-primary btn-sm rh-btn-dark" to="/dashboard/reports">Custom Report Builder</Link>
        </div>
      </div>

      <div className="bi-meta">
        <span>Last refreshed: <strong>{refreshed}</strong></span>
        <span>Data Source: <strong>Authoritative CRM Records</strong></span>
        <span>Rows Loaded: <strong>{rowCount.toLocaleString('en-IN')}</strong></span>
        {business ? <span>Period: <strong>{business.financialYear.label}</strong></span> : null}
        {(loading || summaryLoading) && data ? <span className="exec-refreshing" role="status">Updating metrics…</span> : null}
      </div>

      <div className="bi-slicer-toggle-row">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowSlicers((open) => !open)}>
          {showSlicers ? 'Hide Global Slicers' : 'Show Global Slicers'}
        </button>
      </div>

      {showSlicers ? (
        <section className="crm-card bi-slicers">
          <div className="bi-slicer-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div className="bi-slicer-label" style={{ marginBottom: 0 }}>Global slicers</div>
            {hasActiveFilters ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>
                <RotateCcw size={13} /> Reset Filters
              </button>
            ) : null}
          </div>
          <div className="rh-filters bi-slicer-grid">
            {business && business.financialYear.years.length > 0 ? (
              <label className="crm-field">
                <span>Financial year</span>
                <select aria-label="Financial year" value={business.financialYear.startYear} onChange={(event) => setYear(Number(event.target.value))}>
                  {business.financialYear.years.map((start) => <option key={start} value={start}>April {start} – March {start + 1}</option>)}
                </select>
              </label>
            ) : null}
            <AccountSelect label="Account" value={accountId} compact onChange={setAccountId} />
            <ExecutiveSelect
              kind="sales"
              value={salesExecutiveId}
              executives={salesExecList}
              status={execOptions.status}
              canFilter={canFilterSales}
              onChange={setSalesExecutiveId}
            />
            <ExecutiveSelect
              kind="service"
              value={serviceExecutiveId}
              executives={serviceExecList}
              status={execOptions.status}
              canFilter={canFilterService}
              onChange={setServiceExecutiveId}
            />
          </div>
          <div className="exec-active-bar" style={{ marginTop: 10 }}>
            <span>Active filters:</span>
            {business ? <span className="exec-chip">{business.financialYear.label}</span> : null}
            <span className="exec-chip">Sales: {selectedSalesExec ? selectedSalesExec.name : 'All Sales Executives'}</span>
            <span className="exec-chip">Service: {selectedServiceExec ? selectedServiceExec.name : 'All Service Executives'}</span>
            {accountId ? <span className="exec-chip">Account filtered</span> : null}
          </div>
        </section>
      ) : null}

      {error ? <div className="crm-card empty" role="alert"><p>Analysis figures could not be loaded.</p><button className="btn btn-outline" type="button" onClick={reload}>Try again</button></div> : null}
      {loading && !data ? <div className="bi-kpi-row" aria-busy="true">{Array.from({ length: 8 }, (_, index) => <div key={index} className="crm-card crm-skel bi-kpi" />)}</div> : null}

      {business ? (
        <>
          <section className="bi-kpi-row">
            <Kpi icon={<BadgeDollarSign size={18} />} title="Sales this month" value={business.sales ? formatMoney(currency, business.sales.current.value) : null} href="/dashboard/opportunities?status=WON" note={`Booked in ${monthName(business.currentMonth)}`} trend={salesTrend?.text} tone={salesTrend?.tone} />
            <Kpi icon={<TrendingUp size={18} />} title="Sales this year" value={business.sales ? formatMoney(currency, business.sales.yearTotal) : null} href="/dashboard/opportunities?status=WON" note={business.financialYear.label} />
            <Kpi icon={<Inbox size={18} />} title="New enquiries" value={business.enquiries ? business.enquiries.currentMonth.toLocaleString('en-IN') : null} href="/dashboard/enquiries" note={`Received in ${monthName(business.currentMonth)}`} trend={enquiryTrend?.text} tone={enquiryTrend?.tone} />
            <Kpi icon={<CheckCircle2 size={18} />} title="Won opportunities" value={summary?.sales?.performance ? summary.sales.performance.won.toLocaleString('en-IN') : null} href="/dashboard/opportunities?status=WON" note={summary?.sales?.performance ? formatMoney(currency, summary.sales.performance.wonExpectedValue) : 'In the selected year'} accent="ok" />
            <Kpi icon={<Target size={18} />} title="Open opportunities" value={openPipeline ? openPipeline.count.toLocaleString('en-IN') : null} href="/dashboard/opportunities?status=OPEN" note={openPipeline ? `${formatMoney(currency, openPipeline.value)} pipeline` : 'Open now'} accent="info" />
            <Kpi icon={<Hourglass size={18} />} title="Pending quotations" value={pendingQuotes.toLocaleString('en-IN')} href="/dashboard/quotations?status=SUBMITTED" note="Awaiting approval" accent="warn" />
            <Kpi icon={<ClipboardCheck size={18} />} title="Approved quotations" value={approvedQuotes.toLocaleString('en-IN')} href="/dashboard/quotations?status=APPROVED" note="Fully approved docs" accent="ok" />
            <Kpi icon={<AlertTriangle size={18} />} title="Rejected quotations" value={rejectedQuotes.toLocaleString('en-IN')} href="/dashboard/quotations?status=REJECTED" note="Rejected in workflow" accent="bad" />
          </section>

          {business.overdueFollowUps != null && business.overdueFollowUps > 0 ? (
            <Link className="bp-alert" to="/dashboard/tasks?overdue=true">
              <strong>{business.overdueFollowUps.toLocaleString('en-IN')} overdue follow-ups</strong>
              <span>Open enquiry and opportunity follow-ups that are past due.</span>
            </Link>
          ) : null}

          <div className="bi-view-tabs" role="tablist" aria-label="Analysis views">
            {VIEW_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                className={view === tab.id ? 'on' : ''}
                onClick={() => setView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="bi-crossfilter small muted">Click chart elements and open linked lists for record-level detail.</p>

          {view === 'executive' ? (
            <div className="bi-viz-grid">
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Sales by month</h3>
                  <span className="bi-badge">{business.sales?.months.length ?? 0} months</span>
                </div>
                <p className="small muted">Every month in the financial year, including zero months.</p>
                {!business.sales ? <p className="empty">Sales figures are outside your access.</p> : <SalesChart months={business.sales.months} currency={currency} />}
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Enquiry status distribution</h3>
                  <span className="bi-badge">{business.enquiries?.received.toLocaleString('en-IN') ?? 0} received</span>
                </div>
                <p className="small muted">Distribution of enquiries received this year.</p>
                {!business.enquiries ? <p className="empty">Enquiry figures are outside your access.</p> : (
                  <DonutChart
                    slices={enquirySlices}
                    centerLabel="Received"
                    centerValue={business.enquiries.received.toLocaleString('en-IN')}
                  />
                )}
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Sales & wins timeline</h3>
                  <span className="bi-badge">Trend</span>
                </div>
                <p className="small muted">Sales booked with priced win count overlay.</p>
                {!business.sales ? <p className="empty">Sales figures are outside your access.</p> : <AreaTimeline months={business.sales.months} currency={currency} />}
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Win / loss composition</h3>
                  <span className="bi-badge">{((summary?.sales?.performance?.won ?? 0) + (summary?.sales?.performance?.lost ?? 0)).toLocaleString('en-IN')} closed</span>
                </div>
                <p className="small muted">Closed opportunities in the selected year.</p>
                <DonutChart
                  slices={winLossSlices}
                  centerLabel="Closed"
                  centerValue={((summary?.sales?.performance?.won ?? 0) + (summary?.sales?.performance?.lost ?? 0)).toLocaleString('en-IN')}
                />
                {conversion != null ? <p className="small muted">Conversion rate {conversion}% (won ÷ closed).</p> : null}
              </article>
            </div>
          ) : null}

          {view === 'pipeline' ? (
            <div className="bi-viz-grid">
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Opportunity pipeline</h3>
                  <span className="bi-badge">{stageRows.length} stages</span>
                </div>
                {!business.pipeline ? <p className="empty">Pipeline figures are outside your access.</p> : (
                  <>
                    <HBarChart rows={stageRows} valueLabel="Pipeline by stage" />
                    <p className="small muted">Open pipeline {formatMoney(currency, business.pipeline.openValue)}. Won this year {formatMoney(currency, business.pipeline.wonValue)}.</p>
                  </>
                )}
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Enquiry funnel</h3>
                  <span className="bi-badge">{business.enquiries?.received.toLocaleString('en-IN') ?? 0} received</span>
                </div>
                {!business.enquiries ? <p className="empty">Enquiry figures are outside your access.</p> : (
                  <>
                    <p className="bp-funnel-total"><strong>{business.enquiries.received.toLocaleString('en-IN')}</strong> received this year<span>{business.enquiries.conversionPercent == null ? 'No conversions yet' : `${business.enquiries.conversionPercent}% converted`}</span></p>
                    <div className="bp-funnel">
                      {FUNNEL.map((item) => {
                        const count = business.enquiries![item.key];
                        const max = Math.max(1, business.enquiries!.fresh, business.enquiries!.contacted, business.enquiries!.converted, business.enquiries!.lost);
                        return (
                          <div className="bp-funnel-row" key={item.key}>
                            <div><strong>{item.label}</strong><span>{item.note}</span></div>
                            <div className="bp-track" aria-hidden="true"><i style={{ width: `${count === 0 ? 0 : Math.max(6, (count / max) * 100)}%`, background: item.color }} /></div>
                            <div className="bp-funnel-count"><strong>{count.toLocaleString('en-IN')}</strong></div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </article>
            </div>
          ) : null}

          {view === 'quotations' ? (
            <div className="bi-viz-grid">
              <article className="crm-card bi-viz">
                <div className="bi-card-head"><h3>Quotation status distribution</h3><Link className="crm-more" to="/dashboard/quotations">View</Link></div>
                {quotes.length === 0 ? <p className="muted">No quotation figures for this period, or quotations are outside your access.</p> : (
                  <DonutChart
                    slices={quoteSlices}
                    centerLabel="Quotes"
                    centerValue={quotes.reduce((sum, row) => sum + row.count, 0).toLocaleString('en-IN')}
                  />
                )}
                <p className="small muted">Quotation value is commercial document value. It is not counted as sales booked.</p>
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head"><h3>Quotation value by status</h3></div>
                <div className="crm-grid g3">
                  {['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ACCEPTED'].map((status) => {
                    const row = quoteValue(status);
                    return (
                      <div key={status} className="rh-mini">
                        <span className="lbl">{status.replace('_', ' ')}</span>
                        <strong>{row?.count ?? 0}</strong>
                        <span className="small muted">{formatMoney(currency, row?.value ?? 0)}</span>
                      </div>
                    );
                  })}
                </div>
              </article>
            </div>
          ) : null}

          {view === 'team' ? (
            <div className="bi-viz-grid bi-viz-grid-wide">
              <article className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Open pipeline by owner</h3>
                  <Link className="crm-more" to="/dashboard/team-performance">Executive scorecard</Link>
                </div>
                <HBarChart rows={ownerRows} valueLabel="Owner pipeline" />
              </article>
              <article className="crm-card bi-viz">
                <div className="bi-card-head"><h3>Executive snapshot</h3></div>
                {(summary?.sales?.openByOwner ?? []).length === 0 ? <p className="muted">No owner breakdown available for your access.</p> : (
                  <div className="tbl-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Owner</th>
                          <th>Open</th>
                          <th>Pipeline</th>
                          <th>Enquiries</th>
                          <th>Activities</th>
                          <th>Visits</th>
                          <th>Overdue FU</th>
                          <th>Lost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(summary?.sales?.openByOwner ?? []).slice(0, 12).map((row) => {
                          const enquiry = (summary?.sales?.enquiryOwners ?? []).find((item) => item.owner === row.owner);
                          const activity = (summary?.sales?.activityOwners ?? []).find((item) => item.owner === row.owner);
                          const visit = (summary?.sales?.visitsCompleted ?? []).find((item) => item.assignee === row.owner);
                          const overdue = (summary?.sales?.overdueFollowUps ?? []).find((item) => item.assignee === row.owner);
                          const lost = (summary?.sales?.lostOwners ?? []).find((item) => item.owner === row.owner);
                          return (
                            <tr key={row.owner}>
                              <td>{row.owner}</td>
                              <td>{row.count}</td>
                              <td>{formatMoney(currency, row.value)}</td>
                              <td>{enquiry?.owned ?? 0}</td>
                              <td>{activity?.count ?? 0}</td>
                              <td>{visit?.count ?? 0}</td>
                              <td>{overdue?.count ?? 0}</td>
                              <td>{lost?.count ?? 0}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="small muted" style={{ marginTop: 10 }}>
                  For ranked scores, conversion, and per-executive drill-down open the{' '}
                  <Link to="/dashboard/team-performance">Executive Performance</Link> workspace.
                </p>
              </article>
            </div>
          ) : null}

          {view === 'ops' ? (
            <div className="bi-viz-grid">
              <section className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Service & complaint analysis</h3>
                  <span className="bi-badge">{selectedServiceExec ? selectedServiceExec.name : 'All service'}</span>
                </div>
                <div className="crm-grid g3" style={{ marginBottom: 14 }}>
                  <div className="rh-mini"><span className="lbl"><Inbox size={14} /> Open complaints</span><strong>{summary?.service?.open ?? '—'}</strong></div>
                  <div className="rh-mini bi-kpi-warn"><span className="lbl"><AlertTriangle size={14} /> Overdue</span><strong>{summary?.service?.overdue ?? '—'}</strong></div>
                  <div className="rh-mini bi-kpi-ok"><span className="lbl"><CheckCircle2 size={14} /> Resolved</span><strong>{summary?.service?.resolved ?? '—'}</strong></div>
                  <div className="rh-mini"><span className="lbl">Response SLA</span><strong>{summary?.service?.responseAttainment != null ? `${summary.service.responseAttainment}%` : '—'}</strong></div>
                  <div className="rh-mini"><span className="lbl">Resolution SLA</span><strong>{summary?.service?.resolutionAttainment != null ? `${summary.service.resolutionAttainment}%` : '—'}</strong></div>
                  <div className="rh-mini"><span className="lbl">Avg resolution</span><strong>{summary?.service?.averageResolutionHours && Number(summary.service.resolved ?? 0) > 0 ? `${summary.service.averageResolutionHours}h` : '—'}</strong></div>
                </div>
                <HBarChart rows={serviceAssigneeRows} valueLabel="Complaints by service executive" />
              </section>

              <section className="crm-card bi-viz">
                <div className="bi-card-head">
                  <h3>Activity & task performance</h3>
                  <span className="bi-badge">{taskCompletionRate != null ? `${taskCompletionRate}% tasks done` : 'Tasks & activities'}</span>
                </div>
                <div className="crm-grid g3" style={{ marginBottom: 14 }}>
                  <div className="rh-mini bi-kpi-warn"><span className="lbl"><Hourglass size={14} /> Overdue tasks</span><strong>{summary?.sales?.tasks?.overdue ?? business.overdueFollowUps ?? 0}</strong></div>
                  <div className="rh-mini bi-kpi-info"><span className="lbl"><ClipboardCheck size={14} /> Pending approvals</span><strong>{business.pendingApprovals ?? 0}</strong></div>
                  <div className="rh-mini"><span className="lbl">Follow-up rate</span><strong>{followUpStats?.completionRate != null ? `${followUpStats.completionRate}%` : '—'}</strong></div>
                </div>
                {taskStatuses.length > 0 ? (
                  <p className="small muted" style={{ marginBottom: 10 }}>
                    Tasks: {taskStatuses.map((s) => `${s.status.replaceAll('_', ' ')} (${s.count})`).join(' · ')}
                  </p>
                ) : null}
                <HBarChart rows={activityTypeRows} valueLabel="Activities by type" />
              </section>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BadgeDollarSign, Building2, ClipboardCheck, FileText, Inbox, MapPin, Plus, RefreshCw, RotateCcw, Target, Trophy
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useFetch } from '../../hooks/useFetch';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { can } from '../../utils/permissions';
import { apiRequest } from '../../services/api';
import { OwnerSelect } from '../../components/forms/LinkedSelects';
import { recordPath } from '../crm/NotificationCenter';

type MonthSales = { period: string; value: string; deals: number; unpriced: number };
type Stage = { code: string; label: string; count: number; value: string };
type CurrencyAmount = { currencyCode: string; value: string };
type ActionItem = {
  id: string; kind: string; title: string; detail: string; at: string;
  entityType: string; entityId: string; accountId: string | null;
  accountName?: string | null; assigneeName?: string | null; status?: string;
};
type ActivityItem = {
  id: string; subject: string; occurredAt: string; typeLabel: string; actorName: string;
  accountName: string; contactName: string | null; opportunityTitle: string | null;
  accountId: string; contactId: string | null; opportunityId: string | null;
};
type EnquiryFunnel = {
  received: number; fresh: number; contacted: number; qualified: number; converted: number; lost: number;
  conversionPercent: number | null; currentMonth: number; previousMonth: number;
};
type TrendCard = {
  value: number;
  periodCount?: number;
  previousCount?: number | null;
  changePercent?: number | null;
  pendingApprovals?: number;
};
type SalesCard = {
  value: string;
  previousValue: string;
  changePercent: number | null;
  currentMonthValue: string;
  previousMonthValue: string;
  monthChangePercent: number | null;
};
type Business = {
  moneyReceived: null;
  currencyCode: string | null;
  financialYear: { startYear: number; from: string; to: string; label: string; years: number[] };
  currentMonth: string;
  previousMonth: string;
  sales: {
    months: MonthSales[];
    availableMonths?: string[];
    currencyCode: string | null;
    otherCurrencies: CurrencyAmount[];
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
  cards?: {
    accounts: TrendCard | null;
    sales: SalesCard | null;
    enquiries: { value: number; currentMonth: number; previousMonth: number; changePercent: number | null } | null;
    won: TrendCard | null;
    quotations: TrendCard | null;
  };
  highlights?: Array<{ tone: 'up' | 'down' | 'flat' | 'warn'; text: string }>;
  insight: {
    mode: 'current_month' | 'closed_year';
    currentValue: string;
    previousValue: string;
    yearTotal: string;
    zeroMonths: number;
    trailingZeroMonths: number;
    unpricedWins: number;
    otherCurrencies: CurrencyAmount[];
  } | null;
};

type FilterMeta = {
  canFilterTeam: boolean;
  canFilterEmployee: boolean;
  teams: Array<{ id: string; name: string }>;
  employees: Array<{ id: string; name: string; teamId?: string | null; teamName?: string | null }>;
  applied: { teamId: string | null; employeeId: string | null };
};

type Executive = {
  refreshedAt: string;
  currencyCode: string | null;
  range: { timezone: string };
  filters?: FilterMeta;
  actions: ActionItem[];
  activities: ActivityItem[] | null;
  business: Business;
};

type MonthlySalesTrendResponse = {
  currencyCode: string | null;
  timezone: string;
  month: string;
  label: string;
  from: string;
  to: string;
  previousMonth: string;
  previousLabel: string;
  selected: MonthSales;
  previous: MonthSales;
  otherCurrencies: CurrencyAmount[];
  comparison: {
    previousPeriod: string;
    previousValue: string;
    deltaAmount: string;
    changePercent: number | null;
    direction: 'up' | 'down' | 'flat';
    message: string;
  };
  availableMonths: string[];
};

const CALENDAR_MONTHS = [
  { num: '01', label: 'January' },
  { num: '02', label: 'February' },
  { num: '03', label: 'March' },
  { num: '04', label: 'April' },
  { num: '05', label: 'May' },
  { num: '06', label: 'June' },
  { num: '07', label: 'July' },
  { num: '08', label: 'August' },
  { num: '09', label: 'September' },
  { num: '10', label: 'October' },
  { num: '11', label: 'November' },
  { num: '12', label: 'December' }
] as const;

const STAGE_COLORS: Record<string, string> = {
  QUALIFICATION: '#0f4c5c',
  NEEDS_ANALYSIS: '#0369a1',
  PROPOSAL: '#0f766e',
  NEGOTIATION: '#d97706',
  WON: '#15803d',
  LOST: '#94a3b8'
};

const FUNNEL = [
  { key: 'fresh', label: 'Enquiries received (new)', note: 'Not contacted yet', color: '#0f4c5c' },
  { key: 'contacted', label: 'Enquiries contacted', note: 'Contacted or qualified', color: '#0369a1' },
  { key: 'qualified', label: 'Enquiries qualified', note: 'Qualified and ready', color: '#0f766e' },
  { key: 'converted', label: 'Enquiries converted', note: 'Turned into an opportunity', color: '#15803d' },
  { key: 'lost', label: 'Lost enquiries', note: 'Closed without conversion', color: '#b3261e' }
] as const;

function monthName(period: string) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function shortMonth(period: string) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function when(value: string | null | undefined, timeZone: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
  } catch {
    return date.toLocaleString('en-IN');
  }
}

function percentLabel(change: number | null | undefined) {
  if (change == null) return null;
  const prefix = change > 0 ? '+' : '';
  return `${prefix}${change}%`;
}

function countTrend(current: number, previous: number) {
  if (current === previous) {
    return { tone: 'flat' as const, text: previous === 0 ? 'None in the previous period either' : `Same as previous (${previous.toLocaleString('en-IN')})` };
  }
  if (previous === 0) return { tone: 'up' as const, text: `${current.toLocaleString('en-IN')} this period. None previously.` };
  return {
    tone: current > previous ? 'up' as const : 'down' as const,
    text: `${current > previous ? 'Up from' : 'Down from'} ${previous.toLocaleString('en-IN')} previously`
  };
}

function moneyTrend(currency: string | null, current: string, previous: string) {
  const now = Number(current);
  const then = Number(previous);
  if (now === then) {
    return { tone: 'flat' as const, text: then === 0 ? 'No sales booked previously either' : `Same as previous (${formatMoney(currency, previous)})` };
  }
  if (then === 0) return { tone: 'up' as const, text: `Up from ${formatMoney(currency, previous)} previously` };
  return {
    tone: now > then ? 'up' as const : 'down' as const,
    text: `${now > then ? 'Up from' : 'Down from'} ${formatMoney(currency, previous)} previously`
  };
}

function axisMoney(currency: string | null, value: number) {
  const code = currency && /^[A-Z]{3}$/.test(currency) && currency !== 'AED' ? currency : CURRENCY_CONFIG.code;
  if (code !== CURRENCY_CONFIG.code) return formatMoney(code, value);
  const abs = Math.abs(value);
  if (abs >= 10000000) return `₹${(value / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} Cr`;
  if (abs >= 100000) return `₹${(value / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} L`;
  return formatMoney(CURRENCY_CONFIG.code, value);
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

function lastDay(period: string) {
  const [year, month] = period.split('-').map(Number);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${period}-${String(day).padStart(2, '0')}`;
}

function SalesChart({
  months,
  currency,
  yearFrom,
  yearTo,
  previousBaseline,
  singleMonth = false
}: {
  months: MonthSales[];
  currency: string | null;
  yearFrom: string;
  yearTo: string;
  previousBaseline?: number | null;
  singleMonth?: boolean;
}) {
  const navigate = useNavigate();
  const [hover, setHover] = useState<number | null>(null);
  const width = 960;
  const height = 340;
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
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={singleMonth && months[0] ? `Sales booked for ${monthName(months[0].period)}` : 'Monthly sales booked from April to March'}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tick)} y2={y(tick)} className="bp-grid" />
            <text x={pad.l - 10} y={y(tick) + 4} textAnchor="end" className="bp-axis">{axisMoney(currency, tick)}</text>
          </g>
        ))}
        {months.map((month, index) => {
          const value = values[index];
          const previous = singleMonth && previousBaseline != null
            ? previousBaseline
            : index === 0 ? 0 : values[index - 1];
          const barW = singleMonth ? Math.min(84, slot - 18) : Math.min(42, slot - 18);
          const x = pad.l + slot * index + (slot - barW) / 2;
          const zero = value === 0;
          const barH = zero ? 14 : Math.max(y(0) - y(value), 4);
          const top = y(0) - barH;
          const tone = zero ? 'zero' : value >= previous ? 'up' : 'down';
          const monthStart = `${month.period}-01`;
          const monthEnd = lastDay(month.period);
          const href = `/dashboard/opportunities?status=WON&closeFrom=${monthStart}&closeTo=${monthEnd}`;
          return (
            <g
              key={month.period}
              style={{ cursor: 'pointer' }}
              onClick={() => navigate(href)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') navigate(href); }}
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              role="link"
              aria-label={`${monthName(month.period)} sales ${formatMoney(currency, value)}`}
            >
              <rect x={pad.l + slot * index} y={pad.t} width={slot} height={innerH} fill="transparent" />
              <rect className={`bp-bar ${tone}`} x={x} y={top} width={barW} height={barH} rx="6" />
              <text x={x + barW / 2} y={top - 8} textAnchor="middle" className={zero ? 'bp-zero' : 'bp-bar-label'}>
                {zero || singleMonth ? formatMoney(currency, value) : axisMoney(currency, value)}
              </text>
              <text x={pad.l + slot * index + slot / 2} y={height - 16} textAnchor="middle" className="bp-axis">
                {singleMonth ? monthName(month.period) : shortMonth(month.period)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="bp-legend">
        <span><i className="up" /> Higher than the previous month</span>
        <span><i className="down" /> Lower than the previous month</span>
        <span><i className="zero" /> No sales booked</span>
      </div>
      {singleMonth && months[0] && Number(months[0].value) === 0 ? (
        <p className="bp-month-empty-note" role="status">No sales were booked in this month.</p>
      ) : null}
      {active ? (
        <p className="bp-tip" role="status">
          <strong>{monthName(active.period)}</strong>
          <span>{formatMoney(currency, active.value)} sales booked</span>
          <span>{active.deals.toLocaleString('en-IN')} priced {active.deals === 1 ? 'win' : 'wins'}</span>
          <Link className="bp-tip-link" to={`/dashboard/opportunities?status=WON&closeFrom=${active.period}-01&closeTo=${lastDay(active.period)}`}>View deals</Link>
        </p>
      ) : <p className="bp-tip quiet">Hover {singleMonth ? 'the bar' : 'a month'} to see the exact sales amount. Click {singleMonth ? 'the bar' : 'a bar'} to open won deals.</p>}
      <p className="small muted">Period covered: {yearFrom} to {yearTo}. Amounts are Indian Rupees.</p>
      <table className="bi-sr">
        <caption>Sales booked by month</caption>
        <thead><tr><th>Month</th><th>Sales booked</th><th>Priced wins</th></tr></thead>
        <tbody>
          {months.map((month) => (
            <tr key={month.period}><td>{monthName(month.period)}</td><td>{formatMoney(currency, month.value)}</td><td>{month.deals}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DonutPipeline({ stages, currency, openValue }: { stages: Stage[]; currency: string | null; openValue: string }) {
  const open = stages.filter((stage) => stage.code !== 'WON' && stage.code !== 'LOST');
  const total = open.reduce((sum, stage) => sum + stage.count, 0);
  const size = 220;
  const stroke = 28;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const visible = open.filter((stage) => stage.count > 0);
  return (
    <div className="bi-donut bp-donut">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Open sales pipeline by stage">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--gray-light, #e2e8f0)" strokeWidth={stroke} />
        {total === 0 ? null : visible.map((stage) => {
          const length = (stage.count / total) * circumference;
          const dash = `${length} ${circumference - length}`;
          const el = (
            <circle
              key={stage.code}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={STAGE_COLORS[stage.code] ?? '#0f4c5c'}
              strokeWidth={stroke}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += length;
          return el;
        })}
        <text x={size / 2} y={size / 2 - 6} textAnchor="middle" className="bi-donut-value">{total.toLocaleString('en-IN')}</text>
        <text x={size / 2} y={size / 2 + 16} textAnchor="middle" className="bi-donut-label">Open</text>
      </svg>
      <ul className="bi-donut-legend">
        {stages.map((stage) => (
          <li key={stage.code}>
            <i style={{ background: STAGE_COLORS[stage.code] ?? '#64748b' }} />
            <span>{stage.label}</span>
            <strong>{stage.count.toLocaleString('en-IN')}</strong>
            <em>{formatMoney(currency, stage.value)}</em>
          </li>
        ))}
      </ul>
      <p className="bp-pipe-total">
        Open pipeline <strong>{formatMoney(currency, openValue)}</strong>
        <span>Lost and cancelled deals are excluded from open pipeline value.</span>
      </p>
    </div>
  );
}

function FunnelChart({ funnel }: { funnel: EnquiryFunnel }) {
  const max = Math.max(1, funnel.fresh, funnel.contacted, funnel.qualified, funnel.converted, funnel.lost);
  const share = (count: number) => funnel.received === 0 ? '0% of enquiries received' : `${Math.round((count / funnel.received) * 1000) / 10}% of enquiries received`;
  return (
    <div className="bp-funnel">
      <p className="bp-funnel-total">
        <strong>{funnel.received.toLocaleString('en-IN')}</strong> received this year
        <span>{funnel.conversionPercent == null ? 'No conversions yet' : `${funnel.conversionPercent}% converted into opportunities`}</span>
      </p>
      {FUNNEL.map((item) => {
        const count = funnel[item.key];
        return (
          <div className="bp-funnel-row" key={item.key}>
            <div>
              <strong>{item.label}</strong>
              <span>{item.note}</span>
            </div>
            <div className="bp-track" aria-hidden="true"><i style={{ width: `${count === 0 ? 0 : Math.max(6, (count / max) * 100)}%`, background: item.color }} /></div>
            <div className="bp-funnel-count">
              <strong>{count.toLocaleString('en-IN')}</strong>
              <span>{share(count)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Kpi({
  icon, title, value, href, note, trend, tone, accent
}: {
  icon: ReactNode; title: string; value: string | null; href: string; note: string; trend?: string; tone?: 'up' | 'down' | 'flat'; accent?: string;
}) {
  if (value == null) {
    return (
      <article className={`crm-card kpi bp-kpi ${accent ?? ''}`}>
        <span className="bp-kpi-icon">{icon}</span>
        <span className="lbl">{title}</span>
        <span className="val">—</span>
        <span className="small muted">Outside your access or unavailable</span>
      </article>
    );
  }
  return (
    <Link className={`crm-card kpi bp-kpi ${accent ?? ''}`} to={href}>
      <span className="bp-kpi-icon">{icon}</span>
      <span className="lbl">{title}</span>
      <span className="val">{value}</span>
      <span className="small muted">{note}</span>
      {trend ? <span className={`bp-trend ${tone ?? 'flat'}`}>{trend}</span> : null}
    </Link>
  );
}

function customRangeValid(from: string, to: string) {
  return Boolean(from && to && from <= to);
}

function orderedRange(from: string, to: string): { from: string; to: string } {
  if (!from || !to) return { from, to };
  return from <= to ? { from, to } : { from: to, to: from };
}

export function BusinessDashboard() {
  const { user } = useAuth();
  const [year, setYear] = useState<number | null>(null);
  const [preset, setPreset] = useState('financial_year');
  const [teamId, setTeamId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const orderedCustom = orderedRange(customFrom, customTo);
  const customOk = customRangeValid(orderedCustom.from, orderedCustom.to);

  useEffect(() => {
    if (customFrom && customTo && customFrom > customTo) {
      setCustomFrom(customTo);
      setCustomTo(customFrom);
    }
  }, [customFrom, customTo]);

  const endpoint = useMemo(() => {
    const params = new URLSearchParams();
    // Never send an inverted custom range — that yields HTTP 400 and blanks the dashboard.
    const effectivePreset = preset === 'custom' && !customOk ? 'financial_year' : preset;
    params.set('preset', effectivePreset);
    if (effectivePreset === 'financial_year' && year != null) params.set('year', String(year));
    if (effectivePreset === 'custom' && customOk) {
      params.set('from', orderedCustom.from);
      params.set('to', orderedCustom.to);
    }
    if (teamId) params.set('teamId', teamId);
    if (employeeId) params.set('employeeId', employeeId);
    return `/dashboard/executive?${params.toString()}`;
  }, [preset, year, teamId, employeeId, orderedCustom.from, orderedCustom.to, customOk]);

  const { data, loading, error, reload } = useFetch<Executive>(endpoint);
  const business = data?.business;

  const [selectedTrendMonth, setSelectedTrendMonth] = useState<string>('');
  const [pickerYear, setPickerYear] = useState<string>('');
  const [trendData, setTrendData] = useState<MonthlySalesTrendResponse | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState('');
  const trendSeqRef = useRef(0);

  const loadSalesTrend = useCallback((month: string) => {
    if (!month) {
      trendSeqRef.current += 1;
      setTrendData(null);
      setTrendLoading(false);
      setTrendError('');
      return;
    }
    const seq = ++trendSeqRef.current;
    setTrendLoading(true);
    setTrendError('');
    const params = new URLSearchParams({ month });
    if (teamId) params.set('teamId', teamId);
    if (employeeId) params.set('employeeId', employeeId);
    apiRequest(`/dashboard/sales-trend?${params.toString()}`)
      .then((res) => {
        if (seq !== trendSeqRef.current) return;
        setTrendData(res.data as MonthlySalesTrendResponse);
      })
      .catch((err: unknown) => {
        if (seq !== trendSeqRef.current) return;
        setTrendData(null);
        setTrendError(err instanceof Error ? err.message : 'Selected month sales data could not be loaded.');
      })
      .finally(() => {
        if (seq === trendSeqRef.current) setTrendLoading(false);
      });
  }, [teamId, employeeId]);

  useEffect(() => {
    if (!selectedTrendMonth) return;
    loadSalesTrend(selectedTrendMonth);
  }, [selectedTrendMonth, loadSalesTrend]);

  const availablePeriods = useMemo(() => {
    const fromTrend = trendData?.availableMonths ?? [];
    const fromBusiness = business?.sales?.availableMonths ?? business?.sales?.months.map((m) => m.period) ?? [];
    return [...new Set([...fromBusiness, ...fromTrend])].sort();
  }, [business?.sales?.availableMonths, business?.sales?.months, trendData?.availableMonths]);

  const availableYears = useMemo(
    () => [...new Set(availablePeriods.map((period) => period.slice(0, 4)))].sort((a, b) => Number(b) - Number(a)),
    [availablePeriods]
  );

  const availableMonthsInYear = useMemo(() => {
    const activeYear = pickerYear || (selectedTrendMonth ? selectedTrendMonth.slice(0, 4) : '');
    if (!activeYear) return CALENDAR_MONTHS;
    const nums = new Set(availablePeriods.filter((p) => p.startsWith(`${activeYear}-`)).map((p) => p.slice(5, 7)));
    return CALENDAR_MONTHS.filter((m) => nums.size === 0 || nums.has(m.num));
  }, [availablePeriods, pickerYear, selectedTrendMonth]);

  function selectCalendarYear(nextYear: string) {
    setPickerYear(nextYear);
    if (!nextYear) {
      setSelectedTrendMonth('');
      setTrendData(null);
      setTrendError('');
      return;
    }
    if (selectedTrendMonth) {
      const monthPart = selectedTrendMonth.slice(5, 7);
      const candidate = `${nextYear}-${monthPart}`;
      if (availablePeriods.includes(candidate)) {
        setSelectedTrendMonth(candidate);
      } else {
        const firstForYear = availablePeriods.find((p) => p.startsWith(`${nextYear}-`)) ?? '';
        setSelectedTrendMonth(firstForYear);
      }
    }
  }

  function selectCalendarMonth(monthNum: string) {
    if (!monthNum) {
      setSelectedTrendMonth('');
      setTrendData(null);
      setTrendError('');
      return;
    }
    const fyStart = business?.financialYear.startYear ?? new Date().getFullYear();
    const defaultYearForFy = Number(monthNum) >= 4 ? String(fyStart) : String(fyStart + 1);
    const resolvedYear = pickerYear
      || (selectedTrendMonth ? selectedTrendMonth.slice(0, 4) : '')
      || (availableYears.includes(defaultYearForFy) ? defaultYearForFy : availableYears[0] ?? String(fyStart));
    setPickerYear(resolvedYear);
    setSelectedTrendMonth(`${resolvedYear}-${monthNum}`);
  }

  function resetSalesTrendMonth() {
    setSelectedTrendMonth('');
    setPickerYear('');
    setTrendData(null);
    setTrendError('');
  }

  function chooseYear(next: number) {
    setYear(next);
    setPreset('financial_year');
    resetSalesTrendMonth();
  }

  function choosePreset(next: string) {
    setPreset(next);
    if (next === 'custom' && data?.business?.financialYear) {
      const bounds = data.business.financialYear;
      setCustomFrom(customFrom || bounds.from);
      setCustomTo(customTo || bounds.to);
    }
  }
  const currency = business?.currencyCode ?? data?.currencyCode ?? null;
  const showSkeleton = loading && !data;
  const filters = data?.filters;
  const cards = business?.cards;
  const enquiryHref = business ? `/dashboard/enquiries?receivedFrom=${business.financialYear.from}&receivedTo=${business.financialYear.to}` : '/dashboard/enquiries';
  const salesTrend = cards?.sales
    ? moneyTrend(currency, cards.sales.value, cards.sales.previousValue)
    : business?.sales
      ? moneyTrend(currency, business.sales.current.value, business.sales.previous.value)
      : null;
  const enquiryTrend = cards?.enquiries
    ? countTrend(cards.enquiries.currentMonth, cards.enquiries.previousMonth)
    : business?.enquiries
      ? countTrend(business.enquiries.currentMonth, business.enquiries.previousMonth)
      : null;
  const accountsTrend = cards?.accounts
    ? countTrend(cards.accounts.periodCount ?? 0, cards.accounts.previousCount ?? 0)
    : null;
  const wonTrend = cards?.won
    ? countTrend(cards.won.value, cards.won.previousCount ?? 0)
    : null;
  const quoteTrend = cards?.quotations
    ? countTrend(cards.quotations.value, cards.quotations.previousCount ?? 0)
    : null;

  const employees = useMemo(() => {
    const rows = filters?.employees ?? [];
    if (!teamId) return rows;
    return rows.filter((row) => row.teamId === teamId);
  }, [filters?.employees, teamId]);

  const quickActions = [
    { label: 'Create Enquiry', to: '/dashboard/enquiries/new', show: can(user, 'enquiries.write'), icon: Inbox },
    { label: 'Create Opportunity', to: '/dashboard/opportunities/new', show: can(user, 'opportunities.write'), icon: Target },
    { label: 'Create Quotation', to: '/dashboard/quotations/new', show: can(user, 'quotations.write'), icon: FileText },
    { label: 'Schedule Visit', to: '/dashboard/visits/plan', show: can(user, 'visits.write'), icon: MapPin },
    { label: 'Add Follow-up', to: '/dashboard/tasks/new', show: can(user, 'tasks.write'), icon: ClipboardCheck },
    { label: 'View Reports', to: '/dashboard/reports', show: can(user, 'reports.read'), icon: Trophy }
  ].filter((action) => action.show);

  return (
    <div className="bp">
      <p className="crumbs">Overview</p>
      <div className="crm-head">
        <div>
          <h1>Business Performance</h1>
          <p>A snapshot of your CRM performance for the selected period.</p>
        </div>
        <div className="bp-tools">
          <button className="btn btn-outline btn-sm" type="button" onClick={reload}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      <section className="crm-card bp-filters">
        <div className="bp-filter-grid">
          {filters?.canFilterTeam ? (
            <label className="bp-year">
              Team
              <select aria-label="Team filter" value={teamId} onChange={(event) => { setTeamId(event.target.value); setEmployeeId(''); }}>
                <option value="">All teams</option>
                {(filters.teams ?? []).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </label>
          ) : null}
          {filters?.canFilterEmployee ? (
            <div className="bp-filter-owner">
              <OwnerSelect
                label="Employee"
                value={employeeId}
                owners={employees}
                compact
                placeholder="All employees"
                emptyOptionLabel="All employees"
                onChange={setEmployeeId}
              />
            </div>
          ) : null}
          {business ? (
            <label className="bp-year">
              Financial year
              <select
                aria-label="Financial year"
                value={year ?? business.financialYear.startYear}
                onChange={(event) => chooseYear(Number(event.target.value))}
              >
                {business.financialYear.years.map((start) => (
                  <option key={start} value={start}>April {start} – March {start + 1}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="bp-year">
            Period
            <select aria-label="Date period" value={preset} onChange={(event) => choosePreset(event.target.value)}>
              <option value="financial_year">Whole financial year</option>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
              <option value="custom">Custom range</option>
            </select>
          </label>
          {preset === 'custom' ? (
            <>
              <label className="bp-year">
                From
                <input
                  type="date"
                  value={orderedCustom.from}
                  max={orderedCustom.to || undefined}
                  onChange={(event) => {
                    const next = event.target.value;
                    const ordered = orderedRange(next, customTo || next);
                    setCustomFrom(ordered.from);
                    setCustomTo(ordered.to);
                  }}
                />
              </label>
              <label className="bp-year">
                To
                <input
                  type="date"
                  value={orderedCustom.to}
                  min={orderedCustom.from || undefined}
                  onChange={(event) => {
                    const next = event.target.value;
                    const ordered = orderedRange(customFrom || next, next);
                    setCustomFrom(ordered.from);
                    setCustomTo(ordered.to);
                  }}
                />
              </label>
            </>
          ) : null}
        </div>
        {business ? (
          <p className="small muted">
            {preset === 'custom' && customOk
              ? `${orderedCustom.from} to ${orderedCustom.to}. Figures refresh from records you are allowed to see.`
              : `${business.financialYear.label}. Use the year picker to switch between the last three financial years.`}
          </p>
        ) : null}
      </section>

      {error && (
        <div className="crm-card empty" role="alert">
          <p>Dashboard figures could not be loaded.</p>
          <button className="btn btn-outline" type="button" onClick={reload}>Try again</button>
        </div>
      )}
      {showSkeleton && (
        <div className="bp-kpis bp-kpis-5" aria-busy="true" aria-label="Loading dashboard">
          {Array.from({ length: 5 }, (_, index) => <div key={index} className="crm-card crm-skel" />)}
        </div>
      )}

      {business && (
        <>
          <section className="bp-kpis bp-kpis-5">
            <Kpi
              icon={<Building2 size={18} />}
              title="Total Accounts"
              value={cards?.accounts ? cards.accounts.value.toLocaleString('en-IN') : null}
              href="/dashboard/accounts"
              note={cards?.accounts ? `${(cards.accounts.periodCount ?? 0).toLocaleString('en-IN')} added this year` : 'Authorized account records'}
              trend={accountsTrend ? `${accountsTrend.text}${percentLabel(cards?.accounts?.changePercent) ? ` · ${percentLabel(cards?.accounts?.changePercent)}` : ''}` : undefined}
              tone={accountsTrend?.tone}
            />
            <Kpi
              icon={<BadgeDollarSign size={18} />}
              title="Total Sales"
              value={cards?.sales
                ? formatMoney(currency, preset === 'financial_year' || preset === 'custom' ? cards.sales.value : cards.sales.currentMonthValue)
                : business.sales
                  ? formatMoney(currency, business.sales.yearTotal)
                  : null}
              href="/dashboard/opportunities?status=WON"
              note={preset === 'financial_year' || preset === 'custom' ? 'Realized sales booked this financial year' : `Realized sales booked in ${monthName(business.currentMonth)}`}
              trend={
                cards?.sales && !(preset === 'financial_year' || preset === 'custom')
                  ? moneyTrend(currency, cards.sales.currentMonthValue, cards.sales.previousMonthValue).text
                  : salesTrend?.text
              }
              tone={
                cards?.sales && !(preset === 'financial_year' || preset === 'custom')
                  ? moneyTrend(currency, cards.sales.currentMonthValue, cards.sales.previousMonthValue).tone
                  : salesTrend?.tone
              }
              accent="bp-kpi-sales"
            />
            <Kpi
              icon={<Inbox size={18} />}
              title="New Enquiries"
              value={
                cards?.enquiries
                  ? (preset === 'financial_year' || preset === 'custom' ? cards.enquiries.value : cards.enquiries.currentMonth).toLocaleString('en-IN')
                  : business.enquiries
                    ? business.enquiries.received.toLocaleString('en-IN')
                    : null
              }
              href={enquiryHref}
              note={business.enquiries ? `${business.enquiries.currentMonth.toLocaleString('en-IN')} in ${monthName(business.currentMonth)}` : 'Received in selected year'}
              trend={enquiryTrend?.text}
              tone={enquiryTrend?.tone}
            />
            <Kpi
              icon={<Target size={18} />}
              title="Won Opportunities"
              value={cards?.won ? cards.won.value.toLocaleString('en-IN') : null}
              href="/dashboard/opportunities?status=WON"
              note="Successfully closed as won this year"
              trend={wonTrend?.text}
              tone={wonTrend?.tone}
            />
            <Kpi
              icon={<ClipboardCheck size={18} />}
              title="Quotations"
              value={cards?.quotations ? cards.quotations.value.toLocaleString('en-IN') : business.pendingApprovals == null ? null : business.pendingApprovals.toLocaleString('en-IN')}
              href="/dashboard/quotations"
              note={cards?.quotations?.pendingApprovals != null ? `${cards.quotations.pendingApprovals.toLocaleString('en-IN')} awaiting approval` : 'Created this year'}
              trend={quoteTrend?.text}
              tone={quoteTrend?.tone}
            />
          </section>

          {business.overdueFollowUps != null && business.overdueFollowUps > 0 ? (
            <Link className="bp-alert" to="/dashboard/tasks?overdue=true">
              <strong>{business.overdueFollowUps.toLocaleString('en-IN')} follow-ups need attention</strong>
              <span>Open enquiry and opportunity follow-ups that are past due.</span>
            </Link>
          ) : business.overdueFollowUps === 0 ? (
            <div className="bp-alert bp-alert-ok">No overdue follow-ups right now.</div>
          ) : null}

          <section className="crm-card bp-hero">
            <div className="bp-hero-head">
              <div>
                <h2>Monthly sales trend</h2>
                <p>
                  {selectedTrendMonth
                    ? `Selected month: ${monthName(selectedTrendMonth)}${trendData ? ` · Compared with ${trendData.previousLabel}.` : '.'}`
                    : 'April to March. Every month is shown, including months with no sales booked.'}
                </p>
              </div>
              {business.sales ? (
                <div className="bp-hero-right">
                  <div className="bp-month-picker" role="group" aria-label="Monthly sales trend month and year selector">
                    <label className="bp-month-field">
                      <span>Month</span>
                      <select
                        aria-label="Select sales trend month"
                        value={selectedTrendMonth ? selectedTrendMonth.slice(5, 7) : ''}
                        onChange={(event) => selectCalendarMonth(event.target.value)}
                      >
                        <option value="">All (Full FY)</option>
                        {availableMonthsInYear.map((m) => (
                          <option key={m.num} value={m.num}>{m.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="bp-month-field">
                      <span>Year</span>
                      <select
                        aria-label="Select sales trend year"
                        value={pickerYear || (selectedTrendMonth ? selectedTrendMonth.slice(0, 4) : '')}
                        onChange={(event) => selectCalendarYear(event.target.value)}
                      >
                        <option value="">FY view</option>
                        {availableYears.map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </label>
                    {selectedTrendMonth ? (
                      <button type="button" className="btn btn-outline btn-sm" onClick={resetSalesTrendMonth}>
                        <RotateCcw size={13} /> Reset
                      </button>
                    ) : null}
                  </div>
                  <div className="bp-year-total">
                    <span>This year (FY)</span>
                    <strong>{formatMoney(currency, business.sales.yearTotal)}</strong>
                  </div>
                </div>
              ) : null}
            </div>

            {selectedTrendMonth && trendData ? (
              <div className="bp-month-summary" role="region" aria-label="Selected month sales summary">
                <div className="bp-month-summary-main">
                  <span className="small muted">{trendData.label}</span>
                  <strong>{formatMoney(currency, trendData.selected.value)}</strong>
                  <span className="small muted">
                    ({trendData.selected.deals.toLocaleString('en-IN')} priced {trendData.selected.deals === 1 ? 'win' : 'wins'})
                  </span>
                </div>
                <span className={`bp-trend ${trendData.comparison.direction}`}>
                  {trendData.comparison.message}
                </span>
              </div>
            ) : null}

            {!business.sales ? (
              <p className="empty">Sales figures are outside your access.</p>
            ) : selectedTrendMonth ? (
              trendLoading ? (
                <div className="crm-skel" style={{ minHeight: 260, marginTop: 12 }} aria-busy="true" aria-label={`Loading sales for ${monthName(selectedTrendMonth)}`} />
              ) : trendError ? (
                <div className="empty" role="alert" style={{ marginTop: 12 }}>
                  <p>{trendError}</p>
                  <div className="crm-row" style={{ justifyContent: 'center' }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => loadSalesTrend(selectedTrendMonth)}>Try again</button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={resetSalesTrendMonth}>Back to Full FY</button>
                  </div>
                </div>
              ) : trendData ? (
                <SalesChart
                  months={[trendData.selected]}
                  currency={trendData.currencyCode ?? currency}
                  yearFrom={trendData.from}
                  yearTo={trendData.to}
                  previousBaseline={Number(trendData.previous.value)}
                  singleMonth
                />
              ) : null
            ) : (
              <SalesChart months={business.sales.months} currency={currency} yearFrom={business.financialYear.from} yearTo={business.financialYear.to} />
            )}

            {selectedTrendMonth && trendData && trendData.otherCurrencies.length > 0 ? (
              <p className="small muted">Not included above for {trendData.label}: {trendData.otherCurrencies.map((row) => `${formatMoney(row.currencyCode, row.value)}`).join(', ')}.</p>
            ) : !selectedTrendMonth && business.sales && business.sales.otherCurrencies.length > 0 ? (
              <p className="small muted">Not included above: {business.sales.otherCurrencies.map((row) => `${formatMoney(row.currencyCode, row.value)}`).join(', ')}. Those amounts stay in the currency they were saved in.</p>
            ) : null}
          </section>

          <section className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Sales pipeline</h3><Link className="crm-more" to="/dashboard/opportunities">View opportunities</Link></div>
              <p className="small muted">Open stages are potential sales. Won and lost are deals closed this financial year. Won sales stay separate from open pipeline value.</p>
              {!business.pipeline ? <p className="empty">Pipeline figures are outside your access.</p> : (
                <DonutPipeline stages={business.pipeline.stages} currency={currency} openValue={business.pipeline.openValue} />
              )}
              {business.pipeline ? (
                <p className="bp-pipe-total">Won this year <strong>{formatMoney(currency, business.pipeline.wonValue)}</strong></p>
              ) : null}
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Enquiries and conversion</h3><Link className="crm-more" to="/dashboard/enquiries">View enquiries</Link></div>
              <p className="small muted">Enquiries received this financial year by current status. Converted means an opportunity was created — not a won sale.</p>
              {!business.enquiries ? <p className="empty">Enquiry figures are outside your access.</p> : <FunnelChart funnel={business.enquiries} />}
            </article>
          </section>

          <section className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Key highlights</h3></div>
              {(business.highlights ?? []).length === 0 ? <p className="empty">No highlights for this period yet.</p> : (
                <ul className="bp-highlights">
                  {(business.highlights ?? []).map((item) => (
                    <li key={item.text} className={item.tone}>{item.text}</li>
                  ))}
                </ul>
              )}
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Needs attention</h3><Link className="crm-more" to="/dashboard/tasks?overdue=true">View all</Link></div>
              {data.actions.length === 0 ? <p className="empty">Nothing in these queues needs attention.</p> : (
                <ul className="bp-feed">
                  {data.actions.map((item) => (
                    <li key={item.id}>
                      <Link to={actionHref(item)}>
                        <span className="bp-kind">{item.kind}</span>
                        <strong>{item.title}</strong>
                        <span className="muted">{[item.accountName || item.detail, item.assigneeName, item.status].filter(Boolean).join(' · ')}</span>
                        <time dateTime={item.at}>{when(item.at, data.range.timezone)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>

          <section className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Recent activity</h3><Link className="crm-more" to="/dashboard/activities">View all</Link></div>
              {data.activities == null ? <p className="empty">Activity history is outside your access.</p> : data.activities.length === 0 ? <p className="empty">No activities in this financial year.</p> : (
                <ul className="bp-feed">
                  {data.activities.map((item) => (
                    <li key={item.id}>
                      <Link to={activityHref(item)}>
                        <strong>{item.subject}</strong>
                        <span>{item.typeLabel} · {item.actorName}</span>
                        <span className="muted">{[item.accountName, item.opportunityTitle].filter(Boolean).join(' · ')}</span>
                        <time dateTime={item.occurredAt}>{when(item.occurredAt, data.range.timezone)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Quick actions</h3></div>
              {quickActions.length === 0 ? <p className="empty">No create actions are available for your role.</p> : (
                <div className="bp-quick">
                  {quickActions.map((action) => (
                    <Link key={action.to} className="btn btn-outline" to={action.to}>
                      <action.icon size={16} /> {action.label}
                    </Link>
                  ))}
                  <Link className="btn btn-primary" to="/dashboard/enquiries/new"><Plus size={16} /> New record</Link>
                </div>
              )}
              {can(user, 'reports.read') ? (
                <p className="small muted" style={{ marginTop: 12 }}>
                  Managers can also open <Link to="/dashboard/team-performance">Executive performance</Link> for coaching detail.
                </p>
              ) : null}
            </article>
          </section>

          {data ? <p className="small muted">Updated {when(data.refreshedAt, data.range.timezone)}.</p> : null}
        </>
      )}
    </div>
  );
}

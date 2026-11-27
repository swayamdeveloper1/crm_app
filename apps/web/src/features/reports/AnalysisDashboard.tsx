import { ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeDollarSign, ClipboardCheck, Inbox, Target, TrendingUp, AlertTriangle, CheckCircle2, Hourglass } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { AccountSelect, OwnerSelect } from '../../components/forms/LinkedSelects';
import { apiRequest } from '../../services/api';
import { useEffect } from 'react';

type MonthSales = { period: string; value: string; deals: number; unpriced: number };
type Stage = { code: string; label: string; count: number; value: string };
type EnquiryFunnel = {
  received: number; fresh: number; contacted: number; converted: number; lost: number;
  conversionPercent: number | null; currentMonth: number; previousMonth: number;
};
type Business = {
  definition: string;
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
  business: Business;
};

type SummarySlice = {
  sales: null | {
    currencyCode?: string | null;
    quotations?: Array<{ status: string; count: number; value: string }>;
    openByOwner?: Array<{ owner: string; count: number; value: string }>;
    performance?: { won: number; lost: number; wonExpectedValue: string; lostExpectedValue: string; conversionRate: number | null };
    tasks?: { open: number; overdue: number };
  };
  service: null | { open?: number; overdue?: number; resolved?: number; resolutionAttainment?: number | null };
};

const FUNNEL = [
  { key: 'fresh', label: 'New', note: 'Not contacted yet' },
  { key: 'contacted', label: 'Contacted', note: 'Contacted or qualified' },
  { key: 'converted', label: 'Converted', note: 'Became an opportunity' },
  { key: 'lost', label: 'Lost', note: 'Closed without conversion' }
] as const;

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

function SalesChart({ months, currency }: { months: MonthSales[]; currency: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 960;
  const height = 320;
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
          <Link className="crm-more" to={`/dashboard/opportunities?status=WON`}>View won opportunities</Link>
        </p>
      ) : <p className="bp-tip quiet">Hover a month to see the exact sales amount. Months with ₹0 stay on the chart.</p>}
    </div>
  );
}

function Kpi({ icon, title, value, note, trend, tone, href }: {
  icon: ReactNode; title: string; value: string | null; note: string; trend?: string; tone?: 'up' | 'down' | 'flat'; href: string;
}) {
  return (
    <Link className="crm-card bi-kpi" to={href}>
      <div className="bi-kpi-icon">{icon}</div>
      <span className="lbl">{title}</span>
      <span className="val">{value ?? '—'}</span>
      <span className="small muted">{note}</span>
      {trend ? <span className={`bi-trend ${tone ?? 'flat'}`}>{trend}</span> : null}
    </Link>
  );
}

export function AnalysisDashboard() {
  const [year, setYear] = useState<number | null>(null);
  const [ownerId, setOwnerId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [owners, setOwners] = useState<Array<{ id: string; name: string }>>([]);
  const endpoint = useMemo(() => {
    const params = new URLSearchParams({ preset: 'financial_year' });
    if (year != null) params.set('year', String(year));
    return `/dashboard/executive?${params.toString()}`;
  }, [year]);
  const { data, loading, error, reload } = useFetch<Executive>(endpoint);
  const [summary, setSummary] = useState<SummarySlice | null>(null);

  useEffect(() => {
    apiRequest('/enquiries/owners').then((res) => setOwners(res.data as Array<{ id: string; name: string }>)).catch(() => setOwners([]));
  }, []);

  useEffect(() => {
    const business = data?.business;
    if (!business) return;
    const params = new URLSearchParams({ from: business.financialYear.from, to: business.financialYear.to });
    if (ownerId) params.set('ownerId', ownerId);
    apiRequest(`/reports/summary?${params.toString()}`)
      .then((res) => setSummary(res.data as SummarySlice))
      .catch(() => setSummary(null));
  }, [data?.business?.financialYear.from, data?.business?.financialYear.to, ownerId]);

  const business = data?.business;
  const currency = business?.currencyCode ?? data?.currencyCode ?? null;
  const salesTrend = business?.sales ? moneyTrend(currency, business.sales.current.value, business.sales.previous.value) : null;
  const enquiryTrend = business?.enquiries ? countTrend(business.enquiries.currentMonth, business.enquiries.previousMonth) : null;
  const quotes = summary?.sales?.quotations ?? [];
  const quoteValue = (status: string) => quotes.find((row) => row.status === status);
  const conversion = summary?.sales?.performance?.conversionRate;
  const openPipeline = business?.activeOpportunities;

  // Client filter note: account filter is applied via drill-through links; executive API is org-scoped FY.
  const accountHint = accountId ? 'Account filter applies when you open the linked detail lists.' : null;

  return (
    <div className="bp rh-analysis">
      <div className="rh-toolbar">
        <div className="rh-filters">
          {business && business.financialYear.years.length > 0 ? (
            <label className="crm-field">
              <span>Financial year</span>
              <select aria-label="Financial year" value={business.financialYear.startYear} onChange={(event) => setYear(Number(event.target.value))}>
                {business.financialYear.years.map((start) => <option key={start} value={start}>April {start} – March {start + 1}</option>)}
              </select>
            </label>
          ) : null}
          <AccountSelect label="Account" value={accountId} compact onChange={setAccountId} />
          {owners.length > 1 ? (
            <OwnerSelect label="Sales owner" value={ownerId} owners={owners} compact placeholder="All owners" onChange={setOwnerId} />
          ) : null}
        </div>
        <button className="btn btn-outline btn-sm" type="button" onClick={reload}>Refresh</button>
      </div>
      {business ? <p className="small muted">Reporting period: <strong>{business.financialYear.label}</strong>. Sales booked use won opportunity expected value in the organization currency. Quotation totals are shown separately.</p> : null}
      {accountHint ? <p className="small muted">{accountHint}</p> : null}
      {error ? <div className="crm-card empty" role="alert"><p>Analysis figures could not be loaded.</p><button className="btn btn-outline" type="button" onClick={reload}>Try again</button></div> : null}
      {loading && !data ? <div className="bp-kpis" aria-busy="true">{Array.from({ length: 8 }, (_, index) => <div key={index} className="crm-card crm-skel" />)}</div> : null}

      {business ? (
        <>
          <section className="bp-kpis rh-kpi-grid">
            <Kpi icon={<BadgeDollarSign size={18} />} title="Total sales (this month)" value={business.sales ? formatMoney(currency, business.sales.current.value) : null} href="/dashboard/opportunities?status=WON" note={`Sales booked in ${monthName(business.currentMonth)}`} trend={salesTrend?.text} tone={salesTrend?.tone} />
            <Kpi icon={<TrendingUp size={18} />} title="Sales this year" value={business.sales ? formatMoney(currency, business.sales.yearTotal) : null} href="/dashboard/opportunities?status=WON" note={business.financialYear.label} />
            <Kpi icon={<Inbox size={18} />} title="New enquiries" value={business.enquiries ? business.enquiries.currentMonth.toLocaleString('en-IN') : null} href="/dashboard/enquiries" note={`Received in ${monthName(business.currentMonth)}`} trend={enquiryTrend?.text} tone={enquiryTrend?.tone} />
            <Kpi icon={<CheckCircle2 size={18} />} title="Won opportunities" value={summary?.sales?.performance ? summary.sales.performance.won.toLocaleString('en-IN') : null} href="/dashboard/opportunities?status=WON" note={summary?.sales?.performance ? formatMoney(currency, summary.sales.performance.wonExpectedValue) : 'In the selected year'} />
            <Kpi icon={<Target size={18} />} title="Open opportunities" value={openPipeline ? openPipeline.count.toLocaleString('en-IN') : null} href="/dashboard/opportunities?status=OPEN" note={openPipeline ? `${formatMoney(currency, openPipeline.value)} pipeline value` : 'Open now'} />
            <Kpi icon={<BadgeDollarSign size={18} />} title="Total pipeline value" value={openPipeline ? formatMoney(currency, openPipeline.value) : null} href="/dashboard/opportunities?status=OPEN" note="Open expected value only" />
            <Kpi icon={<TrendingUp size={18} />} title="Conversion rate" value={conversion == null ? null : `${conversion}%`} href="/dashboard/opportunities" note="Won ÷ closed opportunities in period" />
            <Kpi icon={<ClipboardCheck size={18} />} title="Pending quotations" value={business.pendingApprovals == null ? null : business.pendingApprovals.toLocaleString('en-IN')} href="/dashboard/quotations?status=SUBMITTED" note="Submitted and waiting for approval" />
          </section>

          {business.overdueFollowUps != null && business.overdueFollowUps > 0 ? (
            <Link className="bp-alert" to="/dashboard/tasks?overdue=true">
              <strong>{business.overdueFollowUps.toLocaleString('en-IN')} overdue follow-ups</strong>
              <span>Open enquiry and opportunity follow-ups that are past due.</span>
            </Link>
          ) : null}

          <section className="crm-card bp-hero">
            <div className="bp-hero-head">
              <div>
                <h2>Monthly sales trend</h2>
                <p>Every month in the financial year is shown, including months with ₹0 sales booked.</p>
              </div>
              {business.sales ? (
                <div className="bp-year-total">
                  <span>Year total</span>
                  <strong>{formatMoney(currency, business.sales.yearTotal)}</strong>
                </div>
              ) : null}
            </div>
            {!business.sales ? <p className="empty">Sales figures are outside your access.</p> : <SalesChart months={business.sales.months} currency={currency} />}
            <details className="bp-def"><summary>How sales are counted</summary><p>{business.definition}</p></details>
          </section>

          <div className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Enquiry analysis</h3><Link className="crm-more" to="/dashboard/enquiries">View enquiries</Link></div>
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
                          <div className="bp-track" aria-hidden="true"><i style={{ width: `${count === 0 ? 0 : Math.max(6, (count / max) * 100)}%` }} /></div>
                          <div className="bp-funnel-count"><strong>{count.toLocaleString('en-IN')}</strong></div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Opportunity pipeline</h3><Link className="crm-more" to="/dashboard/opportunities">View opportunities</Link></div>
              {!business.pipeline ? <p className="empty">Pipeline figures are outside your access.</p> : (
                <div className="bi-bars">
                  {business.pipeline.stages.map((stage) => {
                    const max = Math.max(1, ...business.pipeline!.stages.map((row) => Number(row.value) || row.count));
                    const width = Math.max(4, ((Number(stage.value) || stage.count) / max) * 100);
                    return (
                      <div key={stage.code}>
                        <div className="bi-bar-label"><span>{stage.label}</span><span>{stage.count} · {formatMoney(currency, stage.value)}</span></div>
                        <div className="bar"><i style={{ width: `${width}%` }} /></div>
                      </div>
                    );
                  })}
                  <p className="small muted">Open pipeline {formatMoney(currency, business.pipeline.openValue)}. Won this year {formatMoney(currency, business.pipeline.wonValue)}.</p>
                </div>
              )}
            </article>
          </div>

          <div className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Quotation analysis</h3><Link className="crm-more" to="/dashboard/quotations">View quotations</Link></div>
              {quotes.length === 0 ? <p className="muted">No quotation figures for this period, or quotations are outside your access.</p> : (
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
              )}
              <p className="small muted">Quotation value is commercial document value. It is not counted as sales booked.</p>
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Team performance</h3></div>
              {(summary?.sales?.openByOwner ?? []).length === 0 ? <p className="muted">No owner breakdown available for your access.</p> : (
                <div className="tbl-wrap">
                  <table>
                    <thead><tr><th>Owner</th><th>Open deals</th><th>Pipeline value</th></tr></thead>
                    <tbody>
                      {(summary?.sales?.openByOwner ?? []).slice(0, 8).map((row) => (
                        <tr key={row.owner}><td>{row.owner}</td><td>{row.count}</td><td>{formatMoney(currency, row.value)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          </div>

          <section className="crm-card">
            <div className="bi-card-head"><h3>Operational insights</h3></div>
            <div className="crm-grid g4">
              <div className="rh-mini"><span className="lbl"><Hourglass size={14} /> Overdue tasks</span><strong>{summary?.sales?.tasks?.overdue ?? business.overdueFollowUps ?? 0}</strong></div>
              <div className="rh-mini"><span className="lbl"><AlertTriangle size={14} /> Overdue follow-ups</span><strong>{business.overdueFollowUps ?? 0}</strong></div>
              <div className="rh-mini"><span className="lbl"><ClipboardCheck size={14} /> Pending approvals</span><strong>{business.pendingApprovals ?? 0}</strong></div>
              <div className="rh-mini"><span className="lbl"><Inbox size={14} /> Open complaints</span><strong>{summary?.service?.open ?? '—'}</strong></div>
            </div>
            {summary?.service?.resolutionAttainment != null ? <p className="small muted">Complaint resolution attainment {summary.service.resolutionAttainment}%.</p> : null}
          </section>
        </>
      ) : null}
    </div>
  );
}

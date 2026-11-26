import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeDollarSign, ClipboardCheck, Inbox, Target } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch';
import { CURRENCY_CONFIG, formatMoney } from '../../lib/money';
import { recordPath } from '../crm/NotificationCenter';

type MonthSales = { period: string; value: string; deals: number; unpriced: number };
type Stage = { code: string; label: string; count: number; value: string };
type CurrencyAmount = { currencyCode: string; value: string };
type ActionItem = {
  id: string; kind: string; title: string; detail: string; at: string;
  entityType: string; entityId: string; accountId: string | null;
};
type ActivityItem = {
  id: string; subject: string; occurredAt: string; typeLabel: string; actorName: string;
  accountName: string; contactName: string | null; opportunityTitle: string | null;
  accountId: string; contactId: string | null; opportunityId: string | null;
};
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

type Executive = {
  refreshedAt: string;
  currencyCode: string | null;
  range: { timezone: string };
  actions: ActionItem[];
  activities: ActivityItem[] | null;
  business: Business;
};

const FUNNEL = [
  { key: 'fresh', label: 'New enquiries', note: 'Not contacted yet' },
  { key: 'contacted', label: 'Enquiries contacted', note: 'Contacted or qualified' },
  { key: 'converted', label: 'Enquiries converted', note: 'Turned into an opportunity' },
  { key: 'lost', label: 'Lost enquiries', note: 'Closed without conversion' }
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

function countTrend(current: number, previous: number) {
  if (current === previous) {
    return { tone: 'flat' as const, text: previous === 0 ? 'None last month either' : `Same as last month (${previous.toLocaleString('en-IN')})` };
  }
  if (previous === 0) return { tone: 'up' as const, text: `${current.toLocaleString('en-IN')} this month. None last month.` };
  return {
    tone: current > previous ? 'up' as const : 'down' as const,
    text: `${current > previous ? 'Up from' : 'Down from'} ${previous.toLocaleString('en-IN')} last month`
  };
}

function moneyTrend(currency: string | null, current: string, previous: string) {
  const now = Number(current);
  const then = Number(previous);
  if (now === then) {
    return { tone: 'flat' as const, text: then === 0 ? 'No sales booked last month either' : `Same as last month (${formatMoney(currency, previous)})` };
  }
  if (then === 0) return { tone: 'up' as const, text: `Up from ${formatMoney(currency, previous)} last month` };
  return {
    tone: now > then ? 'up' as const : 'down' as const,
    text: `${now > then ? 'Up from' : 'Down from'} ${formatMoney(currency, previous)} last month`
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

function insightText(business: Business) {
  const insight = business.insight;
  if (!insight) return null;
  const currency = business.currencyCode;
  const other = insight.otherCurrencies.length
    ? ` Amounts in ${insight.otherCurrencies.map((row) => row.currencyCode).join(', ')} are kept separate.`
    : '';
  const unpriced = insight.unpricedWins > 0
    ? ` ${insight.unpricedWins.toLocaleString('en-IN')} won ${insight.unpricedWins === 1 ? 'deal has' : 'deals have'} no amount and ${insight.unpricedWins === 1 ? 'is' : 'are'} left out.`
    : '';
  if (insight.mode === 'closed_year') {
    if (Number(insight.yearTotal) === 0 && insight.otherCurrencies.length === 0) return `No sales booked in this financial year.${unpriced}`;
    return `This financial year booked ${formatMoney(currency, insight.yearTotal)}. ${insight.zeroMonths.toLocaleString('en-IN')} of 12 months had no sales booked.${other}${unpriced}`;
  }
  const now = Number(insight.currentValue);
  const then = Number(insight.previousValue);
  if (now === 0 && insight.trailingZeroMonths >= 3) {
    return `No sales booked for the last ${insight.trailingZeroMonths.toLocaleString('en-IN')} months. More focus is needed on enquiries and follow-ups.${other}${unpriced}`;
  }
  if (now > then) return `Sales booked increased from ${formatMoney(currency, insight.previousValue)} last month to ${formatMoney(currency, insight.currentValue)} this month.${other}${unpriced}`;
  if (now < then) return `Sales booked decreased from ${formatMoney(currency, insight.previousValue)} last month to ${formatMoney(currency, insight.currentValue)} this month.${other}${unpriced}`;
  if (now === 0) return `No sales booked this month or last month.${other}${unpriced}`;
  return `Sales booked this month match last month at ${formatMoney(currency, insight.currentValue)}.${other}${unpriced}`;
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

function SalesChart({ months, currency }: { months: MonthSales[]; currency: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 960;
  const height = 380;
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
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Monthly sales booked from April to March">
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
            <g key={month.period} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} tabIndex={0}>
              <rect x={pad.l + slot * index} y={pad.t} width={slot} height={innerH} fill="transparent" />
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
        <span><i className="up" /> Higher than the previous month</span>
        <span><i className="down" /> Lower than the previous month</span>
        <span><i className="zero" /> No sales booked</span>
      </div>
      {active ? (
        <p className="bp-tip" role="status">
          <strong>{monthName(active.period)}</strong>
          <span>{formatMoney(currency, active.value)} sales booked</span>
          <span>{active.deals.toLocaleString('en-IN')} priced {active.deals === 1 ? 'win' : 'wins'}</span>
        </p>
      ) : <p className="bp-tip quiet">Hover a month to see the exact sales amount.</p>}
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

function FunnelChart({ funnel }: { funnel: EnquiryFunnel }) {
  const max = Math.max(1, funnel.fresh, funnel.contacted, funnel.converted, funnel.lost);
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
            <div className="bp-track" aria-hidden="true"><i style={{ width: `${count === 0 ? 0 : Math.max(6, (count / max) * 100)}%` }} /></div>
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

export function AdminDashboard() {
  const [year, setYear] = useState<number | null>(null);
  const endpoint = year == null ? '/dashboard/executive?preset=financial_year' : `/dashboard/executive?preset=financial_year&year=${year}`;
  const { data, loading, error, reload } = useFetch<Executive>(endpoint);
  const business = data?.business;
  const currency = business?.currencyCode ?? data?.currencyCode ?? null;
  const showSkeleton = loading && !data;
  const currentEnd = business ? lastDay(business.currentMonth) : '';
  const enquiryHref = business ? `/dashboard/enquiries?receivedFrom=${business.currentMonth}-01&receivedTo=${currentEnd}` : '/dashboard/enquiries';
  const salesTrend = business?.sales ? moneyTrend(currency, business.sales.current.value, business.sales.previous.value) : null;
  const enquiryTrend = business?.enquiries ? countTrend(business.enquiries.currentMonth, business.enquiries.previousMonth) : null;

  return (
    <div className="bp">
      <p className="crumbs">Overview</p>
      <div className="crm-head">
        <div>
          <h1>Business performance</h1>
          <p>{business ? `${business.financialYear.label}. Figures refresh from your CRM records.` : 'Indian financial year, April to March.'}</p>
        </div>
        <div className="bp-tools">
          {business && business.financialYear.years.length > 1 ? (
            <label className="bp-year">
              Financial year
              <select aria-label="Financial year" value={business.financialYear.startYear} onChange={(event) => setYear(Number(event.target.value))}>
                {business.financialYear.years.map((start) => <option key={start} value={start}>April {start} – March {start + 1}</option>)}
              </select>
            </label>
          ) : null}
          <button className="btn btn-outline btn-sm" type="button" onClick={reload}>Refresh</button>
        </div>
      </div>
      {error && (
        <div className="crm-card empty" role="alert">
          <p>Dashboard figures could not be loaded.</p>
          <button className="btn btn-outline" type="button" onClick={reload}>Try again</button>
        </div>
      )}
      {showSkeleton && (
        <div className="bp-kpis" aria-busy="true" aria-label="Loading dashboard">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="crm-card crm-skel" />)}
        </div>
      )}
      {business && (
        <>
          <section className="bp-kpis">
            <Kpi icon={<BadgeDollarSign size={18} />} title="Total sales" value={business.sales ? formatMoney(currency, business.sales.current.value) : null} href="/dashboard/opportunities?status=WON" note={`Sales booked in ${monthName(business.currentMonth)}`} trend={salesTrend?.text} tone={salesTrend?.tone} />
            <Kpi icon={<Inbox size={18} />} title="New enquiries" value={business.enquiries ? business.enquiries.currentMonth.toLocaleString('en-IN') : null} href={enquiryHref} note={`Received in ${monthName(business.currentMonth)}`} trend={enquiryTrend?.text} tone={enquiryTrend?.tone} />
            <Kpi icon={<Target size={18} />} title="Potential sales" value={business.activeOpportunities ? business.activeOpportunities.count.toLocaleString('en-IN') : null} href="/dashboard/opportunities?status=OPEN" note={business.activeOpportunities ? `${formatMoney(currency, business.activeOpportunities.value)} still open` : 'Open opportunities right now'} />
            <Kpi icon={<ClipboardCheck size={18} />} title="Items waiting for approval" value={business.pendingApprovals == null ? null : business.pendingApprovals.toLocaleString('en-IN')} href="/dashboard/quotations?status=SUBMITTED" note="Quotations submitted and not yet decided" />
          </section>
          {business.overdueFollowUps != null && business.overdueFollowUps > 0 ? (
            <Link className="bp-alert" to="/dashboard/tasks?overdue=true">
              <strong>{business.overdueFollowUps.toLocaleString('en-IN')} follow-ups need attention</strong>
              <span>Open enquiry and opportunity follow-ups that are past due.</span>
            </Link>
          ) : null}
          <section className="crm-card bp-hero">
            <div className="bp-hero-head">
              <div>
                <h2>Monthly sales</h2>
                <p>April to March. Every month is shown, including months with no sales booked.</p>
              </div>
              {business.sales ? (
                <div className="bp-year-total">
                  <span>This year</span>
                  <strong>{formatMoney(currency, business.sales.yearTotal)}</strong>
                </div>
              ) : null}
            </div>
            {!business.sales ? <p className="empty">Sales figures are outside your access.</p> : <SalesChart months={business.sales.months} currency={currency} />}
            {business.sales && business.sales.otherCurrencies.length > 0 ? (
              <p className="small muted">Not included above: {business.sales.otherCurrencies.map((row) => `${formatMoney(row.currencyCode, row.value)}`).join(', ')}. Those amounts stay in the currency they were saved in.</p>
            ) : null}
            {insightText(business) ? <p className="bp-insight">{insightText(business)}</p> : null}
            {!currency ? <p className="small muted">Organization currency is not set, so these amounts are shown in INR. Saved amounts are not converted.</p> : null}
            <details className="bp-def">
              <summary>How sales are counted</summary>
              <p>{business.definition}</p>
            </details>
          </section>
          <section className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Enquiries and conversion</h3><Link className="crm-more" to="/dashboard/enquiries">View enquiries</Link></div>
              <p className="small muted">Enquiries received this financial year, grouped by their current status. Converted means an opportunity was created. It is not a won sale.</p>
              {!business.enquiries ? <p className="empty">Enquiry figures are outside your access.</p> : <FunnelChart funnel={business.enquiries} />}
            </article>
            <article className="crm-card">
              <div className="bi-card-head"><h3>Sales pipeline</h3><Link className="crm-more" to="/dashboard/opportunities">View opportunities</Link></div>
              <p className="small muted">Open stages are potential sales. Won and lost are deals closed this financial year. Values are opportunity amounts, not quotations or payments.</p>
              {!business.pipeline ? <p className="empty">Pipeline figures are outside your access.</p> : (
                <div className="bp-pipe">
                  {business.pipeline.stages.map((stage) => (
                    <Link key={stage.code} className={stage.code === 'WON' ? 'won' : stage.code === 'LOST' ? 'lost' : ''} to={stage.code === 'WON' || stage.code === 'LOST' ? `/dashboard/opportunities?status=${stage.code}` : `/dashboard/opportunities?status=OPEN&stage=${stage.code}`}>
                      <span>{stage.label}</span>
                      <strong>{stage.count.toLocaleString('en-IN')}</strong>
                      <em>{formatMoney(currency, stage.value)}</em>
                    </Link>
                  ))}
                </div>
              )}
              {business.pipeline ? <p className="bp-pipe-total">Won this year <strong>{formatMoney(currency, business.pipeline.wonValue)}</strong><span>Open potential sales {formatMoney(currency, business.pipeline.openValue)}</span></p> : null}
            </article>
          </section>
          <section className="bp-split">
            <article className="crm-card">
              <div className="bi-card-head"><h3>Needs attention</h3><Link className="crm-more" to="/dashboard/tasks?overdue=true">View all</Link></div>
              {data.actions.length === 0 ? <p className="empty">Nothing in these queues needs attention.</p> : (
                <ul className="bp-feed">
                  {data.actions.map((item) => (
                    <li key={item.id}>
                      <Link to={actionHref(item)}>
                        <span className="bp-kind">{item.kind}</span>
                        <strong>{item.title}</strong>
                        <span className="muted">{item.detail}</span>
                        <time dateTime={item.at}>{when(item.at, data.range.timezone)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </article>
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
          </section>
          {data ? <p className="small muted">Updated {when(data.refreshedAt, data.range.timezone)}.</p> : null}
        </>
      )}
    </div>
  );
}

function lastDay(period: string) {
  const [year, month] = period.split('-').map(Number);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${period}-${String(day).padStart(2, '0')}`;
}

function Kpi({ icon, title, value, href, note, trend, tone }: { icon: ReactNode; title: string; value: string | null; href: string; note: string; trend?: string; tone?: 'up' | 'down' | 'flat' }) {
  if (value == null) return null;
  return (
    <Link className="crm-card kpi bp-kpi" to={href}>
      <span className="bp-kpi-icon">{icon}</span>
      <span className="lbl">{title}</span>
      <span className="val">{value}</span>
      <span className="small muted">{note}</span>
      {trend ? <span className={`bp-trend ${tone ?? 'flat'}`}>{trend}</span> : null}
    </Link>
  );
}

import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Trophy } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch';
import { formatMoney } from '../../lib/money';

type PreviewData = {
  currencyCode: string | null;
  insights: {
    topPerformer: { name: string; performanceScore: number; wonValue: string } | null;
    averageScore: number;
    attentionCount: number;
    activeClosers: number;
  };
  totals: {
    wonValue: string;
    won: number;
    conversionRate: number | null;
    overdueFollowUps: number;
    deltas: { wonValue: number | null };
  };
  leaderboard: Array<{
    rank: number;
    userId: string;
    name: string;
    performanceScore: number;
    wonValue: string;
    contributionShare: number;
  }>;
  needsAttention: Array<{
    userId: string;
    name: string;
    reason: 'overdue_followups' | 'low_conversion' | null;
    overdueFollowUps: number;
    conversionRate: number | null;
  }>;
};

function initials(name: string) {
  return name.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'SE';
}

export function TeamPerformancePreview() {
  const { data, loading, error } = useFetch<PreviewData>('/dashboard/team-performance?preset=this_month');

  if (loading && !data) {
    return <div className="crm-card crm-skel tp-preview" style={{ minHeight: 220 }} aria-busy="true" />;
  }

  if (error || !data) {
    return (
      <section className="crm-card tp-preview">
        <div className="bi-card-head">
          <h3>Executive performance</h3>
          <Link className="crm-more" to="/dashboard/team-performance">Open scorecard</Link>
        </div>
        <p className="muted">Performance snapshot is unavailable right now.</p>
      </section>
    );
  }

  const currency = data.currencyCode;
  const delta = data.totals.deltas.wonValue;

  return (
    <section className="crm-card tp-preview">
      <div className="bi-card-head">
        <h3><Trophy size={16} /> Sales executive performance</h3>
        <Link className="crm-more" to="/dashboard/team-performance">Full scorecard <ArrowRight size={14} /></Link>
      </div>

      <div className="tp-preview-kpis">
        <div>
          <span className="lbl">Booked this month</span>
          <strong>{formatMoney(currency, data.totals.wonValue)}</strong>
          <em>
            {data.totals.won} wins
            {delta == null ? '' : ` · ${delta > 0 ? '+' : ''}${delta}% vs prior`}
          </em>
        </div>
        <div>
          <span className="lbl">Team conversion</span>
          <strong>{data.totals.conversionRate == null ? '—' : `${data.totals.conversionRate}%`}</strong>
          <em>Avg score {data.insights.averageScore}</em>
        </div>
        <div>
          <span className="lbl">Coaching queue</span>
          <strong className={data.insights.attentionCount > 0 ? 'warn' : ''}>{data.insights.attentionCount}</strong>
          <em>{data.totals.overdueFollowUps} overdue follow-ups</em>
        </div>
      </div>

      <div className="tp-preview-split">
        <div>
          <h4>Top performers</h4>
          {data.leaderboard.length === 0 ? <p className="muted">No ranked executives yet.</p> : (
            <ul className="tp-preview-list">
              {data.leaderboard.slice(0, 3).map((row) => (
                <li key={row.userId}>
                  <span className={`tp-rank r${row.rank}`}>{row.rank}</span>
                  <span className="tp-avatar sm">{initials(row.name)}</span>
                  <span className="tp-preview-meta">
                    <strong>{row.name}</strong>
                    <em>Score {row.performanceScore} · {row.contributionShare}% share</em>
                  </span>
                  <strong className="tp-preview-value">{formatMoney(currency, row.wonValue)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>Needs attention</h4>
          {data.needsAttention.length === 0 ? (
            <p className="tp-preview-ok">Team follow-ups look healthy.</p>
          ) : (
            <ul className="tp-preview-list warn">
              {data.needsAttention.slice(0, 3).map((row) => (
                <li key={row.userId}>
                  <AlertTriangle size={14} />
                  <span className="tp-preview-meta">
                    <strong>{row.name}</strong>
                    <em>
                      {row.reason === 'overdue_followups'
                        ? `${row.overdueFollowUps} overdue follow-ups`
                        : `${row.conversionRate ?? 0}% conversion`}
                    </em>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnalysisDashboard } from './AnalysisDashboard';
import { ReportBuilder } from './ReportBuilder';
import { ClassicSummary } from './ClassicSummary';

type Tab = 'reports' | 'analysis' | 'classic';

export function ReportsHub() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const initial: Tab = requested === 'analysis' || requested === 'classic' ? requested : 'reports';
  const [tab, setTab] = useState<Tab>(initial);

  useEffect(() => {
    const next = params.get('tab');
    if (next === 'analysis' || next === 'classic' || next === 'reports') setTab(next === 'reports' ? 'reports' : next);
  }, [params]);

  const select = (next: Tab) => {
    setTab(next);
    const copy = new URLSearchParams(params);
    if (next === 'reports') copy.delete('tab');
    else copy.set('tab', next);
    setParams(copy, { replace: true });
  };

  return (
    <div className="rh">
      <p className="crumbs">Insights</p>
      <div className="crm-head">
        <div>
          <h1>Reports & Analytics</h1>
          <p>Build detailed reports or review the executive analysis dashboard. Both use the records you are allowed to see.</p>
        </div>
      </div>
      <div className="rh-tabs" role="tablist" aria-label="Reports sections">
        <button type="button" role="tab" aria-selected={tab === 'reports'} className={tab === 'reports' ? 'on' : ''} onClick={() => select('reports')}>Reports</button>
        <button type="button" role="tab" aria-selected={tab === 'analysis'} className={tab === 'analysis' ? 'on' : ''} onClick={() => select('analysis')}>Analysis Dashboard</button>
        <button type="button" role="tab" aria-selected={tab === 'classic'} className={tab === 'classic' ? 'on' : ''} onClick={() => select('classic')}>Classic summary</button>
      </div>
      {tab === 'reports' ? <ReportBuilder /> : null}
      {tab === 'analysis' ? <AnalysisDashboard /> : null}
      {tab === 'classic' ? <ClassicSummary /> : null}
    </div>
  );
}

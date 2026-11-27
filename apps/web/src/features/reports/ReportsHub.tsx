import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, FileSpreadsheet, LayoutDashboard } from 'lucide-react';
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
      <div className="crm-head rh-head">
        <div>
          <h1>{tab === 'analysis' ? 'Analysis Dashboard' : tab === 'classic' ? 'Classic summary' : 'Reports'}</h1>
          <p>
            {tab === 'analysis'
              ? 'Sales booked, pipeline, quotations, and operational insights in a Power BI–style view.'
              : tab === 'classic'
                ? 'Legacy period summary for quick totals.'
                : 'Compare and export live CRM reports. Choose a report type, apply filters, then review totals and detail rows.'}
          </p>
        </div>
        <div className="crm-row rh-head-actions">
          {tab !== 'analysis' ? (
            <button type="button" className="btn btn-primary" onClick={() => select('analysis')}>
              <BarChart3 size={15} /> Analysis Dashboard
            </button>
          ) : null}
          {tab !== 'reports' ? (
            <button type="button" className="btn btn-outline" onClick={() => select('reports')}>
              <FileSpreadsheet size={15} /> Custom Report Builder
            </button>
          ) : null}
          {tab !== 'classic' ? (
            <button type="button" className="btn btn-outline" onClick={() => select('classic')}>
              <LayoutDashboard size={15} /> Classic summary
            </button>
          ) : null}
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

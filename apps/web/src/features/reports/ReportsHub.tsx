import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { AnalysisDashboard } from './AnalysisDashboard';
import { ReportBuilder } from './ReportBuilder';

type Tab = 'reports' | 'analysis';

export function ReportsHub() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const initial: Tab = requested === 'analysis' ? 'analysis' : 'reports';
  const [tab, setTab] = useState<Tab>(initial);
  const [exportSignal, setExportSignal] = useState(0);

  useEffect(() => {
    const next = params.get('tab');
    if (next === 'analysis') setTab('analysis');
    else setTab('reports');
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
          <h1>{tab === 'analysis' ? 'CRM Analysis Dashboard' : 'Reports'}</h1>
          <p>
            {tab === 'analysis'
              ? 'Sales booked, pipeline, quotations, and operational insights in a Power BI–style view.'
              : 'Compare CRM records across accounts, sales, and service. Choose a report type, apply filters, then review totals and detail.'}
          </p>
        </div>
        <div className="crm-row rh-head-actions">
          {tab === 'reports' ? (
            <>
              <button type="button" className="btn btn-primary rh-btn-dark" onClick={() => select('analysis')}>
                <BarChart3 size={15} /> Analysis Dashboard
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setExportSignal((n) => n + 1)}>
                <Download size={15} /> Export CSV
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-outline" onClick={() => select('reports')}>
              <FileSpreadsheet size={15} /> Custom Report Builder
            </button>
          )}
        </div>
      </div>

      <div className="rh-tabs" role="tablist" aria-label="Reports sections">
        <button type="button" role="tab" aria-selected={tab === 'reports'} className={tab === 'reports' ? 'on' : ''} onClick={() => select('reports')}>
          Reports
        </button>
        <button type="button" role="tab" aria-selected={tab === 'analysis'} className={tab === 'analysis' ? 'on' : ''} onClick={() => select('analysis')}>
          Analysis Dashboard
        </button>
      </div>

      {tab === 'reports' ? <ReportBuilder exportSignal={exportSignal} /> : null}
      {tab === 'analysis' ? <AnalysisDashboard /> : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { DataTable } from '../../components/crm/DataTable';
import { EmptyState, ErrorState, LoadingState } from '../../components/crm/ListingState';
import { formatWhen } from '../../lib/formatWhen';
import { ListPager } from '../pipeline/ListPager';

type AuditRow = {
  id: string;
  action: string;
  entity_type: string;
  created_at: string;
};

export function AuditLogPage() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest(`/audit?page=${page}&pageSize=25`)
      .then((res) => {
        if (cancelled) return;
        const items = res.data as AuditRow[];
        setRows(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch(() => { if (!cancelled) setError('Audit history could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page, attempt]);

  return (
    <>
      <p className="crumbs">Administration</p>
      <div className="crm-head">
        <div>
          <h1>Audit logs</h1>
          <p>Events stored by the API, newest first. These records are kept and cannot be edited or deleted.</p>
        </div>
      </div>
      {loading && !rows ? <LoadingState /> : null}
      {error ? <ErrorState message={error} onRetry={() => setAttempt((current) => current + 1)} /> : null}
      {!loading && !error && rows && rows.length === 0 ? <EmptyState title="No audit events yet" /> : null}
      {!error && rows && rows.length > 0 ? (
        <DataTable caption="Audit logs">
          <thead><tr><th>When</th><th>Action</th><th>Record</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatWhen(row.created_at)}</td>
                <td className="b">{row.action}</td>
                <td>{row.entity_type}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

import { useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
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
          <p>Events stored by the API, newest first. Passwords and tokens are not shown.</p>
        </div>
      </div>
      {loading && !rows ? <div className="crm-card crm-skel" aria-busy="true" /> : null}
      {error ? (
        <div className="crm-card empty" role="alert">
          <p>{error}</p>
          <button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button>
        </div>
      ) : null}
      {!loading && !error && rows && rows.length === 0 ? (
        <div className="crm-card empty"><p>No audit events yet.</p></div>
      ) : null}
      {!error && rows && rows.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>When</th><th>Action</th><th>Record</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{new Date(row.created_at).toLocaleString()}</td>
                  <td className="b">{row.action}</td>
                  <td>{row.entity_type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </>
  );
}

export function ListPager({ page, totalPages, total, loading, onPage }: { page: number; totalPages: number; total: number; loading: boolean; onPage: (page: number) => void }) {
  return (
    <div className="crm-row" style={{ marginTop: 12 }}>
      <button className="btn btn-outline btn-sm" type="button" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="small">Page {totalPages === 0 ? 0 : page} of {totalPages} · {total} matching</span>
      <button className="btn btn-outline btn-sm" type="button" disabled={loading || totalPages === 0 || page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

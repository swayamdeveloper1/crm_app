import { FormEvent, useEffect, useState } from 'react';
import { apiBinary, apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ListPager } from '../pipeline/ListPager';

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

const WRITE: Record<string, string> = {
  ACCOUNT: 'accounts.write',
  CONTACT: 'contacts.write',
  PROJECT: 'projects.write',
  OPPORTUNITY: 'opportunities.write',
  QUOTATION: 'quotations.write',
  COMPLAINT: 'complaints.write'
};

type DocumentRow = {
  id: string;
  documentNo: string;
  originalFilename: string;
  fileExtension: string;
  fileSize: number;
  uploaderName: string;
  createdAt: string;
  storageStatus: string;
};

export function DocumentsPanel({ parentType, parentId }: { parentType: string; parentId: string }) {
  const { user } = useAuth();
  const canWrite = can(user, WRITE[parentType] ?? '');
  const [rows, setRows] = useState<DocumentRow[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setError('');
    setLoading(true);
    apiRequest(`/documents?parentType=${parentType}&parentId=${parentId}&page=${page}&pageSize=25`)
      .then((res) => {
        const items = res.data as DocumentRow[];
        setRows(items);
        setPages({ totalPages: res.pagination?.totalPages ?? 0, total: res.pagination?.total ?? items.length });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Documents could not be loaded'))
      .finally(() => setLoading(false));
  }, [parentType, parentId, attempt, page]);

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('file');
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) {
      setNotice('Choose a file.');
      return;
    }
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const mime = MIME[extension];
    if (!mime) {
      setNotice('Use a PDF, JPG, PNG, DOCX, or XLSX file.');
      return;
    }
    if (file.type && file.type !== mime) {
      setNotice('The file type does not match its extension.');
      return;
    }
    if (file.size === 0) {
      setNotice('The file is empty.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setNotice('The file is larger than 20 MB.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const saved = await apiBinary('/documents', await file.arrayBuffer(), {
        'X-Parent-Type': parentType,
        'X-Parent-Id': parentId,
        'X-Document-Filename': encodeURIComponent(file.name),
        'X-Document-Mime': mime
      });
      setNotice(saved.message);
      event.currentTarget.reset();
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'The file could not be recorded');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/documents/${id}`, { method: 'DELETE' });
      setNotice('Document metadata removed. No file was stored.');
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'The document could not be removed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <h3>Documents</h3>
      <p className="small muted">Development mock upload only. File content is not permanently stored. R2 integration will enable actual private document storage.</p>
      <p className="small muted">PDF, JPG, PNG, DOCX, and XLSX up to 20 MB. There is no download for a mock file.</p>
      {canWrite ? (
        <form className="crm-row" onSubmit={upload}>
          <label className="crm-field">File<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
          <button className="btn btn-outline" type="submit" disabled={busy}>Record mock upload</button>
        </form>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {!rows && !error ? <p className="muted">Loading documents.</p> : null}
      {rows && rows.length === 0 ? <p className="muted">No documents yet.</p> : null}
      {rows && rows.length > 0 ? (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>File</th><th>Type</th><th>Size</th><th>Uploaded by</th><th>Uploaded</th><th>Status</th>{canWrite ? <th></th> : null}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.originalFilename}</td>
                  <td>{row.fileExtension.toUpperCase()}</td>
                  <td>{Math.ceil(row.fileSize / 1024)} KB</td>
                  <td>{row.uploaderName}</td>
                  <td>{new Date(row.createdAt).toLocaleString()}</td>
                  <td>{row.storageStatus === 'MOCK_NOT_PERSISTED' ? 'Not stored' : row.storageStatus}</td>
                  {canWrite ? <td><button className="btn btn-outline" type="button" disabled={busy} onClick={() => remove(row.id)}>Remove</button></td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
    </section>
  );
}

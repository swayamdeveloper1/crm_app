import { useEffect, useState } from 'react';
import { apiBinary, apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { ConfirmDialog } from '../../components/crm/ConfirmDialog';
import { DataTable } from '../../components/crm/DataTable';
import { Notice } from '../../components/crm/ListingState';
import { RowActions } from '../../components/crm/RowActions';
import { ListPager } from '../pipeline/ListPager';
import { SafeFilePicker } from './SafeFilePicker';
import { mimeForFile, UploadKind } from './safeUpload';

const WRITE: Record<string, string> = {
  ACCOUNT: 'accounts.write',
  CONTACT: 'contacts.write',
  PROJECT: 'projects.write',
  OPPORTUNITY: 'opportunities.write',
  QUOTATION: 'quotations.write',
  COMPLAINT: 'complaints.write',
  PRODUCT: 'products.write'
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

export function DocumentsPanel({
  parentType,
  parentId,
  kind = 'documents'
}: {
  parentType: string;
  parentId: string;
  kind?: UploadKind;
}) {
  const { user } = useAuth();
  const canWrite = can(user, WRITE[parentType] ?? '');
  const [rows, setRows] = useState<DocumentRow[] | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<'ok' | 'bad'>('ok');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState({ totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<DocumentRow | null>(null);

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

  const uploadSelected = async () => {
    if (!pendingFiles.length) {
      setNoticeTone('bad');
      setNotice(kind === 'media' ? 'Choose an image or PDF.' : 'Choose a file.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      for (const file of pendingFiles) {
        const mime = mimeForFile(file);
        await apiBinary('/documents', await file.arrayBuffer(), {
          'X-Parent-Type': parentType,
          'X-Parent-Id': parentId,
          'X-Document-Filename': encodeURIComponent(file.name),
          'X-Document-Mime': mime
        });
      }
      setNoticeTone('ok');
      setNotice(pendingFiles.length === 1 ? 'Upload recorded.' : `${pendingFiles.length} uploads recorded.`);
      setPendingFiles([]);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The file could not be recorded');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await apiRequest(`/documents/${pending.id}`, { method: 'DELETE' });
      setNoticeTone('ok');
      setNotice(`${pending.originalFilename} was removed from this record. The audit entry stays.`);
      setPending(null);
      setAttempt((current) => current + 1);
    } catch (err: unknown) {
      setNoticeTone('bad');
      setNotice(err instanceof Error ? err.message : 'The document could not be removed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="crm-card" style={{ marginTop: 16 }}>
      <h3>{kind === 'media' ? 'Images & PDFs' : 'Documents'}</h3>
      <p className="small muted">Development mock upload only. File content is not permanently stored. R2 integration will enable actual private document storage.</p>
      {canWrite ? (
        <div className="form-stack" style={{ marginBottom: 12 }}>
          <SafeFilePicker
            kind={kind}
            files={pendingFiles}
            disabled={busy}
            onChange={setPendingFiles}
            onError={(message) => { setNoticeTone('bad'); setNotice(message); }}
          />
          <div className="crm-row">
            <button className="btn btn-outline" type="button" disabled={busy || pendingFiles.length === 0} onClick={uploadSelected}>
              {busy ? 'Uploading…' : 'Upload selected'}
            </button>
          </div>
        </div>
      ) : null}
      {notice ? <Notice tone={noticeTone}>{notice}</Notice> : null}
      {error ? <p role="alert">{error}</p> : null}
      {!rows && !error ? <p className="muted">Loading documents.</p> : null}
      {rows && rows.length === 0 ? <p className="muted">No documents yet.</p> : null}
      {rows && rows.length > 0 ? (
        <DataTable caption="Documents">
            <thead><tr><th>File</th><th>Type</th><th>Size</th><th>Uploaded by</th><th>Uploaded</th><th>Status</th>{canWrite ? <th className="col-actions">Actions</th> : null}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><span className="clip" title={row.originalFilename}>{row.originalFilename}</span></td>
                  <td>{row.fileExtension.toUpperCase()}</td>
                  <td>{Math.ceil(row.fileSize / 1024)} KB</td>
                  <td>{row.uploaderName}</td>
                  <td>{new Date(row.createdAt).toLocaleString()}</td>
                  <td>{row.storageStatus === 'MOCK_NOT_PERSISTED' ? 'Not stored' : row.storageStatus}</td>
                  {canWrite ? <td className="col-actions"><RowActions onDelete={() => setPending(row)} deleteTitle="Remove document" /></td> : null}
                </tr>
              ))}
            </tbody>
        </DataTable>
      ) : null}
      <ListPager page={page} totalPages={pages.totalPages} total={pages.total} loading={loading} onPage={setPage} />
      {pending ? (
        <ConfirmDialog title={`Remove ${pending.originalFilename}?`} confirmLabel="Remove document" busy={busy} onConfirm={remove} onCancel={() => { if (!busy) setPending(null); }}>
          <p>This hides the document on this record. The parent account, quotation, complaint, or product is not changed, and the audit entry stays.</p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

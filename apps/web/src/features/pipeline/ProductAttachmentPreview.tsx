import { useEffect, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, FileText, ImageOff, X, ZoomIn, ZoomOut } from 'lucide-react';
import { apiFile } from '../../services/api';
import { formatFileSize, isImageFile } from '../documents/safeUpload';
import type { ProductAttachmentItem } from './ProductAttachmentField';

const MAX_VISIBLE = 3;

function useAttachmentBlob(item: ProductAttachmentItem | null, enabled: boolean) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!item || !enabled) {
      setUrl('');
      setLoading(false);
      setError('');
      return undefined;
    }
    if (!item.downloadable) {
      setUrl('');
      setLoading(false);
      setError('This file has no stored content available for preview.');
      return undefined;
    }
    let active = true;
    let objectUrl = '';
    setLoading(true);
    setError('');
    apiFile(`/documents/${item.id}/download?inline=1`)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load attachment');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item, enabled, retryCount]);

  return { url, loading, error, retry: () => setRetryCount((n) => n + 1) };
}

async function triggerDownload(item: ProductAttachmentItem, onError: (message: string) => void) {
  try {
    const blob = await apiFile(`/documents/${item.id}/download`);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = item.originalFilename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err: unknown) {
    onError(err instanceof Error ? err.message : 'Unable to download attachment');
  }
}

function TableImageThumb({ item, onOpen }: { item: ProductAttachmentItem; onOpen: () => void }) {
  const { url, loading, error } = useAttachmentBlob(item, item.downloadable);
  return (
    <button
      type="button"
      className="prod-table-thumb-btn"
      title={`Preview ${item.originalFilename}`}
      aria-label={`Preview ${item.originalFilename}`}
      onClick={onOpen}
    >
      {url ? (
        <img className="prod-table-thumb" src={url} alt={item.originalFilename} />
      ) : loading ? (
        <span className="prod-table-thumb crm-skel" aria-hidden />
      ) : (
        <span className="prod-table-thumb prod-table-thumb-fallback" title={error || item.originalFilename}>
          <ImageOff size={14} aria-hidden />
        </span>
      )}
    </button>
  );
}

export function ProductAttachmentsCell({
  attachments,
  onPreview,
  onShowAll
}: {
  attachments: ProductAttachmentItem[];
  onPreview: (item: ProductAttachmentItem) => void;
  onShowAll: () => void;
}) {
  if (attachments.length === 0) return <span className="muted">—</span>;

  const visible = attachments.slice(0, MAX_VISIBLE);
  const extra = attachments.length - visible.length;

  return (
    <div className="prod-cell-atts">
      {visible.map((item) => (
        isImageFile(item.fileExtension, item.mimeType) ? (
          <TableImageThumb key={item.id} item={item} onOpen={() => onPreview(item)} />
        ) : (
          <button
            key={item.id}
            type="button"
            className="prod-table-pdf"
            title={`Preview ${item.originalFilename}`}
            onClick={() => onPreview(item)}
          >
            <FileText size={13} className="prod-pdf-svg" aria-hidden />
            <span className="clip">{item.originalFilename}</span>
          </button>
        )
      ))}
      {extra > 0 ? (
        <button
          type="button"
          className="prod-more-btn"
          title={`View all ${attachments.length} attachments`}
          onClick={onShowAll}
        >
          +{extra} more
        </button>
      ) : null}
    </div>
  );
}

function ModalThumb({ item }: { item: ProductAttachmentItem }) {
  const isImage = isImageFile(item.fileExtension, item.mimeType);
  const { url, loading } = useAttachmentBlob(item, isImage && item.downloadable);

  if (isImage && url) return <img className="prod-att-thumb" src={url} alt={item.originalFilename} />;
  if (isImage && loading) return <span className="prod-att-thumb crm-skel" aria-hidden />;
  if (isImage) return <span className="prod-att-thumb prod-table-thumb-fallback"><ImageOff size={15} aria-hidden /></span>;
  return <span className="prod-att-pdf-icon" aria-hidden><FileText size={16} /></span>;
}

export function ProductAttachmentModal({
  productTitle,
  attachments,
  initialItem,
  onClose
}: {
  productTitle: string;
  attachments: ProductAttachmentItem[];
  initialItem?: ProductAttachmentItem;
  onClose: () => void;
}) {
  const [active, setActive] = useState<ProductAttachmentItem | null>(initialItem ?? null);
  const [zoom, setZoom] = useState(1);
  const [downloadError, setDownloadError] = useState('');
  const { url, loading, error, retry } = useAttachmentBlob(active, Boolean(active));

  useEffect(() => {
    setZoom(1);
    setDownloadError('');
  }, [active?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeIsImage = active ? isImageFile(active.fileExtension, active.mimeType) : false;

  return (
    <div className="crm-dialog-back" role="presentation" onClick={onClose}>
      <div
        className="crm-dialog prod-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prod-preview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="prod-preview-head">
          <div className="prod-preview-title-wrap">
            {active && attachments.length > 1 ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setActive(null)}
              >
                <ArrowLeft size={14} /> All ({attachments.length})
              </button>
            ) : null}
            <div>
              <h2 id="prod-preview-title" className="clip" title={active ? active.originalFilename : productTitle}>
                {active ? active.originalFilename : `Attachments — ${productTitle}`}
              </h2>
              {active ? (
                <p className="small muted">{active.fileExtension.toUpperCase()} · {formatFileSize(active.fileSize)}</p>
              ) : (
                <p className="small muted">{attachments.length} attachments</p>
              )}
            </div>
          </div>
          <button type="button" className="crm-icon" aria-label="Close preview" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {downloadError ? <p className="prod-upload-error" role="alert">{downloadError}</p> : null}

        {active ? (
          <>
            <div className="prod-preview-toolbar">
              {activeIsImage ? (
                <>
                  <button type="button" className="btn btn-outline btn-sm" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}>
                    <ZoomOut size={14} /> Zoom out
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}>
                    <ZoomIn size={14} /> Zoom in
                  </button>
                  {zoom !== 1 ? (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setZoom(1)}>Reset ({Math.round(zoom * 100)}%)</button>
                  ) : null}
                </>
              ) : null}
              {url ? (
                <a className="btn btn-outline btn-sm" href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={14} /> Open
                </a>
              ) : null}
              {active.downloadable ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => triggerDownload(active, setDownloadError)}>
                  <Download size={14} /> Download
                </button>
              ) : null}
            </div>

            <div className="prod-preview-stage">
              {loading ? <div className="crm-skel prod-preview-skel" aria-busy="true" /> : null}
              {!loading && error ? (
                <div className="prod-preview-error">
                  <p>{error}</p>
                  {active.downloadable ? (
                    <button type="button" className="btn btn-outline btn-sm" onClick={retry}>Try again</button>
                  ) : null}
                </div>
              ) : null}
              {!loading && !error && url && activeIsImage ? (
                <div className="prod-preview-img-wrap">
                  <img
                    className="prod-preview-img"
                    src={url}
                    alt={active.originalFilename}
                    style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                  />
                </div>
              ) : null}
              {!loading && !error && url && !activeIsImage ? (
                <iframe className="prod-preview-pdf" src={url} title={active.originalFilename} />
              ) : null}
            </div>
          </>
        ) : (
          <ul className="prod-modal-list">
            {attachments.map((item) => (
              <li key={item.id} className="prod-modal-item">
                <ModalThumb item={item} />
                <div className="prod-modal-meta">
                  <strong className="clip" title={item.originalFilename}>{item.originalFilename}</strong>
                  <span className="small muted">{item.fileExtension.toUpperCase()} · {formatFileSize(item.fileSize)}</span>
                </div>
                <div className="crm-row">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setActive(item)}>
                    Preview
                  </button>
                  {item.downloadable ? (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => triggerDownload(item, setDownloadError)}>
                      <Download size={14} /> Download
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

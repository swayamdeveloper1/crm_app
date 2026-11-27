import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, RefreshCw, Upload, X } from 'lucide-react';
import { acceptAttr, formatFileSize, isImageFile, validateUploadFile } from '../documents/safeUpload';
import { apiFile } from '../../services/api';

export type ProductAttachmentItem = {
  id: string;
  documentNo: string;
  originalFilename: string;
  fileExtension: string;
  mimeType: string;
  fileSize: number;
  downloadable: boolean;
  url: string | null;
};

type Props = {
  existing: ProductAttachmentItem[];
  loadingExisting?: boolean;
  pendingFiles: File[];
  disabled?: boolean;
  onAddFiles: (files: File[]) => void;
  onRemovePending: (index: number) => void;
  onReplacePending: (index: number, file: File) => void;
  onRemoveExisting: (id: string) => void;
  onReplaceExisting: (id: string, file: File) => void;
};

function normalizeSelectedFile(file: File): File {
  const hasExtension = /\.[a-z0-9]+$/i.test(file.name);
  if (hasExtension) return file;
  const subtype = file.type.split('/')[1]?.toLowerCase();
  const extension = subtype === 'png' ? 'png'
    : subtype === 'webp' ? 'webp'
      : subtype === 'jpeg' || subtype === 'jpg' ? 'jpg'
        : subtype === 'pdf' ? 'pdf'
          : '';
  if (!extension) return file;
  return new File([file], `upload-${Date.now()}.${extension}`, { type: file.type });
}

function PendingThumb({ file }: { file: File }) {
  const isImage = isImageFile(file.name.split('.').pop() ?? '', file.type);
  const url = useMemo(() => (isImage ? URL.createObjectURL(file) : ''), [file, isImage]);
  useEffect(() => {
    if (!url) return undefined;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  if (isImage && url) {
    return <img className="prod-att-thumb" src={url} alt={file.name} />;
  }
  return <span className="prod-att-pdf-icon" aria-hidden><FileText size={16} /></span>;
}

function ExistingThumb({ item }: { item: ProductAttachmentItem }) {
  const isImage = isImageFile(item.fileExtension, item.mimeType);
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!isImage || !item.downloadable) return undefined;
    let active = true;
    let objectUrl = '';
    apiFile(`/documents/${item.id}/download?inline=1`)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setUrl('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, item.downloadable, isImage]);

  if (isImage && url) {
    return <img className="prod-att-thumb" src={url} alt={item.originalFilename} />;
  }
  if (isImage) {
    return <span className="prod-att-thumb crm-skel" aria-hidden />;
  }
  return <span className="prod-att-pdf-icon" aria-hidden><FileText size={16} /></span>;
}

export function ProductAttachmentField({
  existing,
  loadingExisting,
  pendingFiles,
  disabled,
  onAddFiles,
  onRemovePending,
  onReplacePending,
  onRemoveExisting,
  onReplaceExisting
}: Props) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replaceTarget, setReplaceTarget] = useState<{ kind: 'existing'; id: string } | { kind: 'pending'; index: number } | null>(null);
  const [error, setError] = useState('');

  const totalCount = existing.length + pendingFiles.length;

  const handleSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (!list?.length) return;
    const valid: File[] = [];
    const errors: string[] = [];
    for (const raw of Array.from(list)) {
      const file = normalizeSelectedFile(raw);
      const message = validateUploadFile(file, 'media');
      if (message) errors.push(`${file.name}: ${message}`);
      else valid.push(file);
    }
    setError(errors[0] ?? '');
    if (valid.length) onAddFiles(valid);
    event.target.value = '';
  };

  const handleReplace = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.files?.[0];
    const target = replaceTarget;
    setReplaceTarget(null);
    event.target.value = '';
    if (!raw || !target) return;
    const file = normalizeSelectedFile(raw);
    const message = validateUploadFile(file, 'media');
    if (message) {
      setError(`${file.name}: ${message}`);
      return;
    }
    setError('');
    if (target.kind === 'existing') onReplaceExisting(target.id, file);
    else onReplacePending(target.index, file);
  };

  const triggerReplace = (target: { kind: 'existing'; id: string } | { kind: 'pending'; index: number }) => {
    setReplaceTarget(target);
    replaceRef.current?.click();
  };

  return (
    <div className="crm-field prod-upload-field" style={{ gridColumn: '1 / -1' }}>
      <span>Attachments</span>
      <div className="prod-upload-control">
        <button
          type="button"
          className="prod-upload-trigger"
          disabled={disabled}
          onClick={() => pickerRef.current?.click()}
        >
          <Upload size={15} aria-hidden />
          <span className="prod-upload-placeholder">
            {totalCount === 0
              ? 'Upload images or PDFs'
              : `${totalCount} ${totalCount === 1 ? 'file' : 'files'} attached`}
          </span>
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={disabled}
          onClick={() => pickerRef.current?.click()}
        >
          Choose files
        </button>
      </div>
      <input
        ref={pickerRef}
        type="file"
        accept={acceptAttr('media')}
        multiple
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={handleSelect}
        aria-label="Upload product images or PDFs"
      />
      <input
        ref={replaceRef}
        type="file"
        accept={acceptAttr('media')}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={handleReplace}
        aria-label="Replace product attachment"
      />
      <span className="small muted">Supported formats: JPG, JPEG, PNG, WEBP, PDF | Maximum 20 MB per file.</span>
      {error ? <span className="prod-upload-error" role="alert">{error}</span> : null}
      {loadingExisting ? <span className="small muted">Loading existing attachments…</span> : null}
      {totalCount > 0 ? (
        <ul className="prod-att-list">
          {existing.map((item) => (
            <li key={item.id} className="prod-att-chip">
              <ExistingThumb item={item} />
              <span className="prod-att-meta">
                <strong className="clip" title={item.originalFilename}>{item.originalFilename}</strong>
                <span className="small muted">{item.fileExtension.toUpperCase()} · {formatFileSize(item.fileSize)}</span>
              </span>
              <button
                type="button"
                className="prod-att-btn"
                disabled={disabled}
                title={`Replace ${item.originalFilename}`}
                aria-label={`Replace ${item.originalFilename}`}
                onClick={() => triggerReplace({ kind: 'existing', id: item.id })}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                className="prod-att-btn danger"
                disabled={disabled}
                title={`Remove ${item.originalFilename}`}
                aria-label={`Remove ${item.originalFilename}`}
                onClick={() => onRemoveExisting(item.id)}
              >
                <X size={14} />
              </button>
            </li>
          ))}
          {pendingFiles.map((file, index) => (
            <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`} className="prod-att-chip is-pending">
              <PendingThumb file={file} />
              <span className="prod-att-meta">
                <strong className="clip" title={file.name}>{file.name}</strong>
                <span className="small muted">{(file.name.split('.').pop() ?? 'FILE').toUpperCase()} · {formatFileSize(file.size)} · New</span>
              </span>
              <button
                type="button"
                className="prod-att-btn"
                disabled={disabled}
                title={`Replace ${file.name}`}
                aria-label={`Replace ${file.name}`}
                onClick={() => triggerReplace({ kind: 'pending', index })}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                className="prod-att-btn danger"
                disabled={disabled}
                title={`Remove ${file.name}`}
                aria-label={`Remove ${file.name}`}
                onClick={() => onRemovePending(index)}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

import { ChangeEvent, useRef } from 'react';
import { Camera, FolderOpen, X } from 'lucide-react';
import { acceptAttr, UploadKind, validateUploadFile } from './safeUpload';

type Props = {
  kind?: UploadKind;
  files: File[];
  disabled?: boolean;
  multiple?: boolean;
  onChange: (files: File[]) => void;
  onError?: (message: string) => void;
  hint?: string;
};

function sameFile(a: File, b: File) {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

export function SafeFilePicker({
  kind = 'media',
  files,
  disabled,
  multiple = true,
  onChange,
  onError,
  hint
}: Props) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  const normalizeCameraFile = (file: File) => {
    const hasExtension = /\.[a-z0-9]+$/i.test(file.name);
    if (hasExtension) return file;
    const subtype = file.type.split('/')[1]?.toLowerCase();
    const extension = subtype === 'png' ? 'png' : subtype === 'jpeg' || subtype === 'jpg' ? 'jpg' : '';
    if (!extension) return file;
    return new File([file], `photo-${Date.now()}.${extension}`, { type: file.type || (extension === 'png' ? 'image/png' : 'image/jpeg') });
  };

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const next = [...files];
    for (const raw of Array.from(list)) {
      const file = normalizeCameraFile(raw);
      const error = validateUploadFile(file, kind);
      if (error) {
        onError?.(error);
        continue;
      }
      if (next.some((existing) => sameFile(existing, file))) continue;
      next.push(file);
    }
    onChange(multiple ? next : next.slice(-1));
    if (cameraRef.current) cameraRef.current.value = '';
    if (filesRef.current) filesRef.current.value = '';
  };

  const onCamera = (event: ChangeEvent<HTMLInputElement>) => addFiles(event.target.files);
  const onFiles = (event: ChangeEvent<HTMLInputElement>) => addFiles(event.target.files);

  return (
    <div className="safe-upload">
      <div className="crm-row safe-upload-actions">
        <button className="btn btn-outline" type="button" disabled={disabled} onClick={() => cameraRef.current?.click()}>
          <Camera size={16} aria-hidden /> Camera
        </button>
        <button className="btn btn-outline" type="button" disabled={disabled} onClick={() => filesRef.current?.click()}>
          <FolderOpen size={16} aria-hidden /> Files
        </button>
      </div>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={onCamera}
        aria-label="Take a photo"
      />
      <input
        ref={filesRef}
        type="file"
        accept={acceptAttr(kind)}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={onFiles}
        aria-label="Choose image or PDF files"
      />
      <p className="small muted">
        {hint ?? (kind === 'media'
          ? 'Images (JPG, PNG) or PDF up to 20 MB. On a phone, use Camera or Files.'
          : 'PDF, JPG, PNG, DOCX, or XLSX up to 20 MB. On a phone, use Camera or Files.')}
      </p>
      {files.length > 0 ? (
        <ul className="safe-upload-list">
          {files.map((file) => (
            <li key={`${file.name}-${file.size}-${file.lastModified}`}>
              <span className="clip" title={file.name}>{file.name}</span>
              <span className="muted">{Math.ceil(file.size / 1024)} KB</span>
              <button
                type="button"
                className="crm-icon"
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                onClick={() => onChange(files.filter((item) => !sameFile(item, file)))}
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

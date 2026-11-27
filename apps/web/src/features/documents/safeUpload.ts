export const DOCUMENT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

export const MEDIA_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'] as const;
export const ALL_DOCUMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'docx', 'xlsx'] as const;
export const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export type UploadKind = 'media' | 'documents';

export function extensionsFor(kind: UploadKind): readonly string[] {
  return kind === 'media' ? MEDIA_EXTENSIONS : ALL_DOCUMENT_EXTENSIONS;
}

export function acceptAttr(kind: UploadKind): string {
  return kind === 'media'
    ? 'image/*,application/pdf,.jpg,.jpeg,.png,.webp,.pdf'
    : '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,image/*,application/pdf';
}

export function isImageFile(extension: string, mimeType?: string | null): boolean {
  const ext = extension.trim().toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) return true;
  return Boolean(mimeType && mimeType.toLowerCase().startsWith('image/'));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

export function validateUploadFile(file: File, kind: UploadKind = 'documents'): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const allowed = extensionsFor(kind);
  if (!allowed.includes(extension)) {
    return kind === 'media'
      ? 'Unsupported format. Use JPG, JPEG, PNG, WEBP, or PDF.'
      : 'Unsupported format. Use PDF, JPG, JPEG, PNG, WEBP, DOCX, or XLSX.';
  }
  const mime = DOCUMENT_MIME[extension];
  if (!mime) return 'Use an allowed file type.';
  // Empty type is common on some phones; the API still checks magic bytes.
  if (file.type) {
    const normalized = file.type === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    const imageOk = mime.startsWith('image/') && normalized.startsWith('image/') && (
      (extension === 'png' && normalized === 'image/png')
      || (extension === 'webp' && normalized === 'image/webp')
      || ((extension === 'jpg' || extension === 'jpeg') && normalized === 'image/jpeg')
    );
    if (normalized !== mime && !imageOk) return 'The file type does not match its extension.';
  }
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'File exceeds the 20 MB maximum size limit.';
  if (file.name.length > 200) return 'Enter a file name of at most 200 characters.';
  if (file.name.includes('\0') || file.name.includes('/') || file.name.includes('\\') || file.name.includes('..')) {
    return 'The file name is not allowed.';
  }
  return null;
}

export function mimeForFile(file: File): string {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return DOCUMENT_MIME[extension] ?? file.type;
}

export const DOCUMENT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

export const MEDIA_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png'] as const;
export const ALL_DOCUMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx'] as const;

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export type UploadKind = 'media' | 'documents';

export function extensionsFor(kind: UploadKind): readonly string[] {
  return kind === 'media' ? MEDIA_EXTENSIONS : ALL_DOCUMENT_EXTENSIONS;
}

export function acceptAttr(kind: UploadKind): string {
  return kind === 'media'
    ? 'image/*,.pdf,application/pdf,.jpg,.jpeg,.png'
    : '.pdf,.jpg,.jpeg,.png,.docx,.xlsx,image/*,application/pdf';
}

export function validateUploadFile(file: File, kind: UploadKind = 'documents'): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const allowed = extensionsFor(kind);
  if (!allowed.includes(extension)) {
    return kind === 'media'
      ? 'Use a PDF, JPG, or PNG file.'
      : 'Use a PDF, JPG, PNG, DOCX, or XLSX file.';
  }
  const mime = DOCUMENT_MIME[extension];
  if (!mime) return 'Use an allowed file type.';
  // Empty type is common on some phones; the API still checks magic bytes.
  if (file.type) {
    const normalized = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    const imageOk = mime.startsWith('image/') && normalized.startsWith('image/') && (
      (extension === 'png' && normalized === 'image/png')
      || ((extension === 'jpg' || extension === 'jpeg') && normalized === 'image/jpeg')
    );
    if (normalized !== mime && !imageOk) return 'The file type does not match its extension.';
  }
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'The file is larger than 20 MB.';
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

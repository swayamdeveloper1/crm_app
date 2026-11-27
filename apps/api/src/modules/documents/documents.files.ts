export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

export type CheckedFile = {
  originalFilename: string;
  normalizedFilename: string;
  extension: string;
  mimeType: string;
  size: number;
};

export function checkDocumentFile(filename: string, declaredMime: string, bytes: Buffer): CheckedFile {
  const original = filename.trim();
  if (!original || original.length > 200) throw new Error('Enter a file name of at most 200 characters');
  if (original.includes('\0') || original.includes('/') || original.includes('\\') || original.includes('..')) {
    throw new Error('The file name is not allowed');
  }
  const extension = original.split('.').pop()?.toLowerCase() ?? '';
  const mimeType = TYPES[extension];
  if (!mimeType) throw new Error('Use a PDF, JPG, JPEG, PNG, WEBP, DOCX, or XLSX file');
  const rawMime = declaredMime.trim().toLowerCase();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (normalizedMime !== mimeType) throw new Error('The file type does not match its extension');
  if (bytes.length === 0) throw new Error('The file is empty');
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('The file is larger than 20 MB');
  if (!signatureMatches(extension, bytes)) throw new Error('The file content does not match its type');
  return {
    originalFilename: original,
    normalizedFilename: normalizeFilename(original),
    extension,
    mimeType,
    size: bytes.length
  };
}

function normalizeFilename(filename: string): string {
  const cleaned = filename.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (cleaned || 'document').slice(0, 200);
}

function signatureMatches(extension: string, bytes: Buffer): boolean {
  if (extension === 'pdf') return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  if (extension === 'jpg' || extension === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (extension === 'png') return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (extension === 'webp') {
    return bytes.length >= 12
      && bytes.subarray(0, 4).toString('latin1') === 'RIFF'
      && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return false;
  const text = bytes.toString('latin1');
  return extension === 'docx' ? text.includes('word/') : text.includes('xl/');
}

import { AppError } from './appError';

export type MultipartFile = {
  fieldName: string;
  filename: string;
  contentType: string;
  bytes: Buffer;
};

export type ParsedMultipart = {
  fields: Record<string, string>;
  files: MultipartFile[];
};

function extractBoundary(contentType: string | undefined): string {
  if (!contentType) throw new AppError('Missing Content-Type header', 400);
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = match?.[1] || match?.[2];
  if (!boundary) throw new AppError('Invalid multipart upload boundary', 400);
  return boundary;
}

function decodeDispositionParam(header: string, name: string): string | null {
  const utf8Match = header.match(new RegExp(`${name}\\*=UTF-8''([^;\\r\\n]+)`, 'i'));
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = header.match(new RegExp(`${name}="([^"]*)"`, 'i'));
  return plainMatch ? plainMatch[1] : null;
}

export function parseMultipart(contentType: string | undefined, body: Buffer): ParsedMultipart {
  const boundary = extractBoundary(contentType);
  const delimiter = Buffer.from(`--${boundary}`);
  const headerBreak = Buffer.from('\r\n\r\n');
  const fields: Record<string, string> = {};
  const files: MultipartFile[] = [];

  let offset = body.indexOf(delimiter);
  if (offset === -1) throw new AppError('Invalid multipart payload', 400);

  while (offset !== -1) {
    offset += delimiter.length;
    if (body.subarray(offset, offset + 2).equals(Buffer.from('--'))) break;
    if (body.subarray(offset, offset + 2).equals(Buffer.from('\r\n'))) offset += 2;

    const nextBoundary = body.indexOf(delimiter, offset);
    if (nextBoundary === -1) break;

    const part = body.subarray(offset, nextBoundary - 2);
    const headerEnd = part.indexOf(headerBreak);
    if (headerEnd === -1) {
      offset = nextBoundary;
      continue;
    }

    const rawHeaders = part.subarray(0, headerEnd).toString('utf8');
    const content = part.subarray(headerEnd + 4);
    const lines = rawHeaders.split('\r\n');
    let disposition = '';
    let partType = 'application/octet-stream';
    for (const line of lines) {
      const colon = line.indexOf(':');
      if (colon === -1) continue;
      const key = line.slice(0, colon).trim().toLowerCase();
      const val = line.slice(colon + 1).trim();
      if (key === 'content-disposition') disposition = val;
      if (key === 'content-type') partType = val.split(';')[0].trim().toLowerCase() || partType;
    }

    const fieldName = decodeDispositionParam(disposition, 'name');
    const filename = decodeDispositionParam(disposition, 'filename');
    if (fieldName) {
      if (filename !== null) {
        files.push({
          fieldName,
          filename,
          contentType: partType,
          bytes: content
        });
      } else {
        fields[fieldName] = content.toString('utf8');
      }
    }
    offset = nextBoundary;
  }

  return { fields, files };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMultipart } from '../src/utils/multipart';

test('parseMultipart parses text fields and binary files cleanly', () => {
  const boundary = '----SwayamTestBoundary1234';
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="code"\r\n\r\nSP-540\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nSolar Panel\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="panel.png"\r\nContent-Type: image/png\r\n\r\n`),
    pngBytes,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);

  const parsed = parseMultipart(`multipart/form-data; boundary=${boundary}`, payload);
  assert.equal(parsed.fields.code, 'SP-540');
  assert.equal(parsed.fields.name, 'Solar Panel');
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0].filename, 'panel.png');
  assert.equal(parsed.files[0].contentType, 'image/png');
  assert.equal(Buffer.compare(parsed.files[0].bytes, pngBytes), 0);
});

test('parseMultipart rejects missing or invalid boundary', () => {
  assert.throws(() => parseMultipart('application/json', Buffer.from('{}')), /boundary/);
  assert.throws(() => parseMultipart('multipart/form-data; boundary=abc', Buffer.from('not-multipart')), /multipart/);
});

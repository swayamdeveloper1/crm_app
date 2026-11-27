import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDocumentFile, MAX_DOCUMENT_BYTES } from '../src/modules/documents/documents.files';

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);

test('checkDocumentFile accepts JPG, JPEG, PNG, WEBP, and PDF with valid magic bytes', () => {
  assert.equal(checkDocumentFile('photo.jpg', 'image/jpg', jpeg).mimeType, 'image/jpeg');
  assert.equal(checkDocumentFile('photo.jpeg', 'image/jpeg', jpeg).extension, 'jpeg');
  assert.equal(checkDocumentFile('diagram.png', 'image/png', png).extension, 'png');
  assert.equal(checkDocumentFile('hero.webp', 'image/webp', webp).extension, 'webp');
  assert.equal(checkDocumentFile('datasheet.pdf', 'application/pdf', pdf).extension, 'pdf');
});

test('checkDocumentFile rejects unsupported formats, spoofed magic bytes, oversized files, and traversal names', () => {
  assert.throws(() => checkDocumentFile('bad.exe', 'application/octet-stream', pdf), /PDF, JPG, JPEG, PNG, WEBP/);
  assert.throws(() => checkDocumentFile('fake.webp', 'image/webp', png), /content does not match/);
  assert.throws(() => checkDocumentFile('fake.pdf', 'application/pdf', jpeg), /content does not match/);
  assert.throws(() => checkDocumentFile('../secret.pdf', 'application/pdf', pdf), /not allowed/);
  assert.throws(() => checkDocumentFile('empty.pdf', 'application/pdf', Buffer.alloc(0)), /empty/);
  const oversized = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(MAX_DOCUMENT_BYTES)]);
  assert.throws(() => checkDocumentFile('huge.pdf', 'application/pdf', oversized), /20 MB/);
});

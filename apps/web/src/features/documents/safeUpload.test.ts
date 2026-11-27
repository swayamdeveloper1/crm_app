import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptAttr, formatFileSize, isImageFile, mimeForFile, validateUploadFile } from './safeUpload.ts';

test('accepts JPG, JPEG, PNG, WEBP, and PDF for media uploads', () => {
  const pdf = new File(['%PDF-1.4'], 'spec.pdf', { type: 'application/pdf' });
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' });
  const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpeg', { type: 'image/jpeg' });
  const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'diagram.png', { type: 'image/png' });
  const webp = new File([new Uint8Array([0x52, 0x49, 0x46, 0x46])], 'hero.webp', { type: 'image/webp' });
  assert.equal(validateUploadFile(pdf, 'media'), null);
  assert.equal(validateUploadFile(jpg, 'media'), null);
  assert.equal(validateUploadFile(jpeg, 'media'), null);
  assert.equal(validateUploadFile(png, 'media'), null);
  assert.equal(validateUploadFile(webp, 'media'), null);
});

test('rejects disallowed types for media uploads', () => {
  const docx = new File(['PK'], 'notes.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  assert.match(String(validateUploadFile(docx, 'media')), /JPG, JPEG, PNG, WEBP, or PDF/i);
});

test('rejects oversized and empty files', () => {
  const big = new File([new Uint8Array(21 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' });
  const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
  assert.match(String(validateUploadFile(big, 'media')), /20 MB/i);
  assert.match(String(validateUploadFile(empty, 'media')), /empty/i);
});

test('maps mime, detects images, formats sizes, and keeps mobile+desktop accept string', () => {
  const jpg = new File(['x'], 'cam.jpg', { type: 'image/jpg' });
  const webp = new File(['x'], 'img.webp', { type: 'image/webp' });
  assert.equal(mimeForFile(jpg), 'image/jpeg');
  assert.equal(mimeForFile(webp), 'image/webp');
  assert.equal(isImageFile('webp', 'image/webp'), true);
  assert.equal(isImageFile('pdf', 'application/pdf'), false);
  assert.equal(formatFileSize(1500), '2 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.0 MB');
  assert.match(acceptAttr('media'), /image\/\*/);
  assert.match(acceptAttr('media'), /\.webp/);
  assert.match(acceptAttr('media'), /\.pdf/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptAttr, mimeForFile, validateUploadFile } from './safeUpload.ts';

test('accepts image and pdf for media uploads', () => {
  const pdf = new File(['%PDF-1.4'], 'spec.pdf', { type: 'application/pdf' });
  const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' });
  assert.equal(validateUploadFile(pdf, 'media'), null);
  assert.equal(validateUploadFile(jpg, 'media'), null);
});

test('rejects disallowed types for media uploads', () => {
  const docx = new File(['PK'], 'notes.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  assert.match(String(validateUploadFile(docx, 'media')), /PDF, JPG, or PNG/i);
});

test('rejects oversized files', () => {
  const big = new File([new Uint8Array(21 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' });
  assert.match(String(validateUploadFile(big, 'media')), /20 MB/i);
});

test('maps mime from extension for the API', () => {
  const file = new File(['x'], 'cam.jpg', { type: 'image/jpg' });
  assert.equal(mimeForFile(file), 'image/jpeg');
  assert.match(acceptAttr('media'), /image\/\*/);
});

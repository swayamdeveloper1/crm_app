import { NextFunction, Request, Response } from 'express';
import express from 'express';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { parseMultipart } from '../../utils/multipart';
import { pageWindow } from '../../utils/pagination';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { MAX_DOCUMENT_BYTES } from './documents.files';
import { deleteDocument, downloadDocument, getDocument, listDocuments, uploadDocument } from './documents.service';

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function header(req: Request, name: string) {
  const value = req.headers[name];
  return typeof value === 'string' ? value : '';
}

function decodeFilename(value: string) {
  try { return decodeURIComponent(value); }
  catch { throw new AppError('Enter a file name', 400); }
}

export function documentBody(req: Request, res: Response, next: NextFunction) {
  const isMultipart = Boolean(req.is('multipart/form-data'));
  const limit = isMultipart ? MAX_DOCUMENT_BYTES + 1024 * 1024 : MAX_DOCUMENT_BYTES;
  const type = isMultipart ? 'multipart/form-data' : 'application/octet-stream';
  express.raw({ type, limit })(req, res, (error: unknown) => {
    if (error) {
      next(new AppError('The file is larger than 20 MB', 413));
      return;
    }
    next();
  });
}

export async function index(req: Request, res: Response, next: NextFunction) {
  try {
    const { page, pageSize } = pageWindow(req.query as Record<string, string | undefined>);
    const result = await listDocuments(req.user?.permissions ?? [], actor(req), String(req.query.parentType ?? ''), String(req.query.parentId ?? ''), page, pageSize);
    const totalPages = result.total === 0 ? 0 : Math.ceil(result.total / result.pageSize);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages }, 'Documents retrieved');
  } catch (error) { next(error); }
}

export async function show(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getDocument(req.params.id, req.user?.permissions ?? [], actor(req)), 'Document retrieved'); }
  catch (error) { next(error); }
}

export async function upload(req: Request, res: Response, next: NextFunction) {
  try {
    if (!Buffer.isBuffer(req.body)) {
      throw new AppError('Send the file as multipart/form-data or application/octet-stream', 400);
    }
    if (req.is('multipart/form-data')) {
      const parsed = parseMultipart(req.headers['content-type'], req.body);
      const parentType = parsed.fields.parentType ?? '';
      const parentId = parsed.fields.parentId ?? '';
      const file = parsed.files[0];
      if (!file) throw new AppError('Choose a file to upload', 400);
      const saved = await uploadDocument(
        req.user?.permissions ?? [],
        actor(req),
        parentType,
        parentId,
        file.filename,
        file.contentType,
        file.bytes,
        req
      );
      const message = saved.downloadable
        ? 'Attachment uploaded.'
        : 'Development mock upload recorded. File content is not stored.';
      sendSuccess(res, saved, message, CREATED);
      return;
    }

    const saved = await uploadDocument(
      req.user?.permissions ?? [],
      actor(req),
      header(req, 'x-parent-type'),
      header(req, 'x-parent-id'),
      decodeFilename(header(req, 'x-document-filename')),
      header(req, 'x-document-mime'),
      req.body,
      req
    );
    const message = saved.downloadable
      ? 'Attachment uploaded.'
      : 'Development mock upload recorded. File content is not stored.';
    sendSuccess(res, saved, message, CREATED);
  } catch (error) { next(error); }
}

export async function remove(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await deleteDocument(req.params.id, req.user?.permissions ?? [], actor(req), req), 'Document removed'); }
  catch (error) { next(error); }
}

export async function download(req: Request, res: Response, next: NextFunction) {
  try {
    const file = await downloadDocument(req.params.id, req.user?.permissions ?? [], actor(req));
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    const fallbackName = file.filename.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.bytes.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `${disposition}; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    res.send(file.bytes);
  } catch (error) { next(error); }
}

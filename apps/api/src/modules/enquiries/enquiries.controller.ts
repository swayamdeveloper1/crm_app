import { NextFunction, Request, Response } from 'express';
import { ENQUIRY_PRIORITIES, ENQUIRY_STATUSES, EnquiryStatus, validateEnquiryPayload, validateEnquiryStatus } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { pageMeta } from '../../utils/pagination';
import { sendPaginated, sendSuccess } from '../../utils/response';
import {
  changeStatus, createEnquiry, DuplicateEnquiriesError, editEnquiry, getCategories, getCloseReasons, getEnquiries, getEnquiry,
  getCurrency, getOwnerChoices, getSources, previewDuplicates
} from './enquiries.service';

const SORTS = new Set(['enquiryNo', 'title', 'status', 'priority', 'receivedDate', 'nextFollowUpAt', 'createdAt']);
const STATUSES = new Set<string>(ENQUIRY_STATUSES);
const PRIORITIES = new Set<string>(ENQUIRY_PRIORITIES);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function payload(req: Request) {
  const parsed = validateEnquiryPayload(req.body);
  if (!parsed.isValid || !parsed.value) throw new AppError(Object.values(parsed.errors)[0] ?? 'Validation failed', 400);
  return parsed.value;
}

function duplicateResponse(error: DuplicateEnquiriesError, res: Response): void {
  res.status(409).json({ success: false, message: error.message, data: { matches: error.matches } });
}

function uuidQuery(value: unknown): string | undefined {
  return typeof value === 'string' && UUID_RE.test(value) ? value : undefined;
}

export async function index(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
    const sort = SORTS.has(String(req.query.sort)) ? String(req.query.sort) : 'createdAt';
    const direction = req.query.direction === 'asc' ? 'asc' : 'desc';
    const receivedFrom = typeof req.query.receivedFrom === 'string' && DATE_RE.test(req.query.receivedFrom) ? req.query.receivedFrom : undefined;
    const receivedTo = typeof req.query.receivedTo === 'string' && DATE_RE.test(req.query.receivedTo) ? req.query.receivedTo : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
    const result = await getEnquiries({
      scope: req.access!.scope,
      actor: actor(req),
      q: q || undefined,
      accountId: uuidQuery(req.query.accountId),
      contactId: uuidQuery(req.query.contactId),
      projectId: uuidQuery(req.query.projectId),
      status: STATUSES.has(String(req.query.status)) ? String(req.query.status) : undefined,
      sourceId: uuidQuery(req.query.sourceId),
      categoryId: uuidQuery(req.query.categoryId),
      priority: PRIORITIES.has(String(req.query.priority)) ? String(req.query.priority) : undefined,
      ownerId: uuidQuery(req.query.ownerId),
      receivedFrom,
      receivedTo,
      page,
      pageSize,
      sort,
      direction
    });
    sendPaginated(res, result.items, pageMeta(result.total, result.page, result.pageSize), 'Enquiries retrieved');
  } catch (error) {
    next(error);
  }
}

export async function duplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateEnquiryPayload(req.body);
    if (!parsed.isValid || !parsed.value) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    const except = typeof req.body?.exceptEnquiryId === 'string' && UUID_RE.test(req.body.exceptEnquiryId) ? req.body.exceptEnquiryId : undefined;
    sendSuccess(res, await previewDuplicates(parsed.value, req.access!.scope, actor(req), except), 'Duplicate check completed');
  } catch (error) {
    next(error);
  }
}

export async function owners(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getOwnerChoices(req.access!.scope, actor(req)), 'Owners retrieved');
  } catch (error) { next(error); }
}

export async function sources(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await getSources(), 'Sources retrieved'); } catch (error) { next(error); }
}

export async function categories(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await getCategories(), 'Categories retrieved'); } catch (error) { next(error); }
}

export async function currency(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, { currencyCode: await getCurrency() }, 'Currency retrieved'); } catch (error) { next(error); }
}

export async function closeReasons(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await getCloseReasons(), 'Close reasons retrieved'); } catch (error) { next(error); }
}

export async function show(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await getEnquiry(req.params.id, req.access!.scope, actor(req)), 'Enquiry retrieved'); } catch (error) { next(error); }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await createEnquiry(payload(req), req.access!.scope, actor(req), req), 'Enquiry created', CREATED); }
  catch (error) {
    if (error instanceof DuplicateEnquiriesError) duplicateResponse(error, res);
    else next(error);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { sendSuccess(res, await editEnquiry(req.params.id, payload(req), req.access!.scope, actor(req), req), 'Enquiry updated'); }
  catch (error) {
    if (error instanceof DuplicateEnquiriesError) duplicateResponse(error, res);
    else next(error);
  }
}

export async function status(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateEnquiryStatus(req.body);
    if (!parsed.isValid || !parsed.status) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    sendSuccess(res, await changeStatus(req.params.id, parsed.status as EnquiryStatus, parsed.closeReasonId ?? null, req.access!.scope, actor(req), req), 'Status updated');
  } catch (error) {
    next(error);
  }
}

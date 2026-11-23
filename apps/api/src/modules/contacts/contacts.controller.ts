import { NextFunction, Request, Response } from 'express';
import { BUYING_ROLES, validateContactPayload } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { pageMeta } from '../../utils/pagination';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { DuplicateContactsError, createContact, editContact, getContact, getContacts, previewDuplicates, retireContact } from './contacts.service';

const SORTS = new Set(['fullName', 'accountName', 'buyingRole', 'createdAt', 'updatedAt']);
const ROLES = new Set<string>(BUYING_ROLES);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function payload(req: Request) {
  const parsed = validateContactPayload(req.body);
  if (!parsed.isValid || !parsed.value) throw new AppError('Validation failed', 400);
  return parsed.value;
}

export async function index(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
    const sort = SORTS.has(String(req.query.sort)) ? String(req.query.sort) : 'createdAt';
    const direction = req.query.direction === 'asc' ? 'asc' : 'desc';
    const buyingRole = ROLES.has(String(req.query.buyingRole)) ? String(req.query.buyingRole) : undefined;
    const isActive = req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined;
    const accountId = typeof req.query.accountId === 'string' && UUID_RE.test(req.query.accountId) ? req.query.accountId : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
    const result = await getContacts({
      scope: req.access!.scope,
      actor: actor(req),
      q: q || undefined,
      accountId,
      buyingRole,
      isActive,
      page,
      pageSize,
      sort,
      direction
    });
    sendPaginated(res, result.items, pageMeta(result.total, result.page, result.pageSize), 'Contacts retrieved');
  } catch (error) {
    next(error);
  }
}

export async function duplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateContactPayload(req.body);
    if (!parsed.isValid || !parsed.value) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    const except = typeof req.body?.exceptContactId === 'string' && UUID_RE.test(req.body.exceptContactId) ? req.body.exceptContactId : undefined;
    sendSuccess(res, await previewDuplicates(parsed.value, req.access!.scope, actor(req), except), 'Duplicate check completed');
  } catch (error) {
    next(error);
  }
}

export async function show(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getContact(req.params.id, req.access!.scope, actor(req)), 'Contact retrieved');
  } catch (error) {
    next(error);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const created = await createContact(payload(req), req.access!.scope, actor(req), req);
    sendSuccess(res, created, 'Contact created', CREATED);
  } catch (error) {
    if (error instanceof DuplicateContactsError) {
      res.status(409).json({ success: false, message: error.message, data: { matches: error.matches } });
      return;
    }
    next(error);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const updated = await editContact(req.params.id, payload(req), req.access!.scope, actor(req), req);
    sendSuccess(res, updated, 'Contact updated');
  } catch (error) {
    if (error instanceof DuplicateContactsError) {
      res.status(409).json({ success: false, message: error.message, data: { matches: error.matches } });
      return;
    }
    next(error);
  }
}

export async function deactivate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await retireContact(req.params.id, req.access!.scope, actor(req), req), 'Contact deactivated');
  } catch (error) {
    next(error);
  }
}

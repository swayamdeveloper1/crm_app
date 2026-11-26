import { NextFunction, Request, Response } from 'express';
import { AccountStatus, validateAccountPayload, validateAccountStatus } from '@packages/validation';
import { PermissionScope } from '../../constants/access';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { bestScope } from '../access/accessControl';
import { pageMeta } from '../../utils/pagination';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { accountSummary, accountTimeline } from './accountTimeline.service';
import { DuplicateAccountsError, changeStatus, createAccount, editAccount, getAccount, getAccounts, getOwnerChoices, listClassifications, previewDuplicates, retireAccount } from './accounts.service';

const SORTS = new Set(['accountCode', 'displayName', 'city', 'lifecycleStatus', 'createdAt', 'updatedAt']);
const STATUSES = new Set(['PROSPECT', 'QUALIFIED', 'CUSTOMER', 'INACTIVE']);

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function readScope(req: Request): PermissionScope {
  return bestScope(req.user?.permissions ?? [], 'accounts.read') ?? 'NONE';
}

function payload(req: Request) {
  const parsed = validateAccountPayload(req.body);
  if (!parsed.isValid || !parsed.value) throw new AppError('Validation failed', 400);
  return parsed.value;
}

export async function index(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
    const sort = SORTS.has(String(req.query.sort)) ? String(req.query.sort) : 'createdAt';
    const direction = req.query.direction === 'asc' ? 'asc' : 'desc';
    const lifecycleStatus = STATUSES.has(String(req.query.lifecycleStatus)) ? String(req.query.lifecycleStatus) : undefined;
    const isActive = req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined;
    const ownerId = typeof req.query.ownerId === 'string' && /^[0-9a-f-]{36}$/i.test(req.query.ownerId) ? req.query.ownerId : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
    const result = await getAccounts({
      scope: req.access!.scope,
      actor: actor(req),
      q: q || undefined,
      lifecycleStatus,
      isActive,
      ownerId,
      page,
      pageSize,
      sort,
      direction
    });
    sendPaginated(res, result.items, pageMeta(result.total, result.page, result.pageSize), 'Accounts retrieved');
  } catch (error) {
    next(error);
  }
}

export async function duplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateAccountPayload(req.body);
    if (!parsed.isValid || !parsed.value) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    sendSuccess(res, await previewDuplicates(parsed.value, req.access!.scope, actor(req)), 'Duplicate check completed');
  } catch (error) {
    next(error);
  }
}

export async function classifications(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await listClassifications(), 'Classifications retrieved');
  } catch (error) {
    next(error);
  }
}

export async function owners(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getOwnerChoices(req.access!.scope, actor(req)), 'Owners retrieved');
  } catch (error) {
    next(error);
  }
}

export async function summary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await accountSummary(req.params.id, req.access!.scope, actor(req), req.user?.permissions ?? []), 'Account summary retrieved');
  } catch (error) {
    next(error);
  }
}

export async function timeline(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await accountTimeline(req.params.id, req.access!.scope, actor(req), req.user?.permissions ?? [], req.query as Record<string, string | undefined>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Account timeline retrieved');
  } catch (error) {
    next(error);
  }
}

export async function show(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getAccount(req.params.id, req.access!.scope, actor(req)), 'Account retrieved');
  } catch (error) {
    next(error);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const contactScope = bestScope(req.user?.permissions ?? [], 'contacts.write');
    const created = await createAccount(payload(req), req.access!.scope, readScope(req), actor(req), req, contactScope !== null && contactScope !== 'NONE');
    sendSuccess(res, created, 'Account created', CREATED);
  } catch (error) {
    if (error instanceof DuplicateAccountsError) {
      res.status(409).json({ success: false, message: error.message, data: { matches: error.matches } });
      return;
    }
    next(error);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const updated = await editAccount(req.params.id, payload(req), req.access!.scope, actor(req), req);
    sendSuccess(res, updated, 'Account updated');
  } catch (error) {
    if (error instanceof DuplicateAccountsError) {
      res.status(409).json({ success: false, message: error.message, data: { matches: error.matches } });
      return;
    }
    next(error);
  }
}

export async function status(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateAccountStatus(req.body);
    if (!parsed.isValid || !parsed.status) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    sendSuccess(res, await changeStatus(req.params.id, parsed.status as AccountStatus, req.access!.scope, actor(req), req), 'Status updated');
  } catch (error) {
    next(error);
  }
}

export async function deactivate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await retireAccount(req.params.id, req.access!.scope, actor(req), req), 'Account deactivated');
  } catch (error) {
    next(error);
  }
}

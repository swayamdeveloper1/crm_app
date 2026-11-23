import { NextFunction, Request, Response } from 'express';
import { PROJECT_STATUSES, ProjectStatus, validateProjectPayload, validateProjectStatus } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { pageMeta } from '../../utils/pagination';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { changeStatus, createProject, editProject, getOwnerChoices, getProject, getProjects, previewDuplicates, retireProject } from './projects.service';

const SORTS = new Set(['projectCode', 'name', 'status', 'createdAt', 'updatedAt']);
const STATUSES = new Set<string>(PROJECT_STATUSES);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function payload(req: Request) {
  const parsed = validateProjectPayload(req.body);
  if (!parsed.isValid || !parsed.value) throw new AppError('Validation failed', 400);
  return parsed.value;
}

export async function index(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1);
    const pageSize = Math.min(Math.max(parseInt(String(req.query.pageSize ?? '20'), 10) || 20, 1), 100);
    const sort = SORTS.has(String(req.query.sort)) ? String(req.query.sort) : 'createdAt';
    const direction = req.query.direction === 'asc' ? 'asc' : 'desc';
    const status = STATUSES.has(String(req.query.status)) ? String(req.query.status) : undefined;
    const isActive = req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined;
    const accountId = typeof req.query.accountId === 'string' && UUID_RE.test(req.query.accountId) ? req.query.accountId : undefined;
    const ownerId = typeof req.query.ownerId === 'string' && UUID_RE.test(req.query.ownerId) ? req.query.ownerId : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
    const result = await getProjects({
      scope: req.access!.scope,
      actor: actor(req),
      q: q || undefined,
      accountId,
      status,
      ownerId,
      isActive,
      page,
      pageSize,
      sort,
      direction
    });
    sendPaginated(res, result.items, pageMeta(result.total, result.page, result.pageSize), 'Projects retrieved');
  } catch (error) {
    next(error);
  }
}

export async function duplicates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateProjectPayload(req.body);
    if (!parsed.isValid || !parsed.value) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    const except = typeof req.body?.exceptProjectId === 'string' && UUID_RE.test(req.body.exceptProjectId) ? req.body.exceptProjectId : undefined;
    sendSuccess(res, await previewDuplicates(parsed.value, req.access!.scope, actor(req), except), 'Duplicate check completed');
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

export async function show(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await getProject(req.params.id, req.access!.scope, actor(req)), 'Project retrieved');
  } catch (error) {
    next(error);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await createProject(payload(req), req.access!.scope, actor(req), req), 'Project created', CREATED);
  } catch (error) {
    next(error);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await editProject(req.params.id, payload(req), req.access!.scope, actor(req), req), 'Project updated');
  } catch (error) {
    next(error);
  }
}

export async function status(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = validateProjectStatus(req.body);
    if (!parsed.isValid || !parsed.status) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: parsed.errors });
      return;
    }
    sendSuccess(res, await changeStatus(req.params.id, parsed.status as ProjectStatus, req.access!.scope, actor(req), req), 'Status updated');
  } catch (error) {
    next(error);
  }
}

export async function deactivate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    sendSuccess(res, await retireProject(req.params.id, req.access!.scope, actor(req), req), 'Project deactivated');
  } catch (error) {
    next(error);
  }
}

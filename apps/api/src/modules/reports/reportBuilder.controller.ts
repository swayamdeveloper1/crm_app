import { NextFunction, Request, Response } from 'express';
import { CREATED } from '../../constants/httpStatus';
import { sendSuccess } from '../../utils/response';
import {
  deleteSavedReport,
  exportCsv,
  getCatalog,
  listSavedReports,
  runReport,
  saveReport,
  type BuilderFilters,
  type RunInput
} from './reportBuilder.service';

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function filtersFrom(body: Record<string, unknown> | undefined): BuilderFilters {
  const source = body ?? {};
  return {
    from: typeof source.from === 'string' ? source.from : null,
    to: typeof source.to === 'string' ? source.to : null,
    status: typeof source.status === 'string' ? source.status : null,
    accountId: typeof source.accountId === 'string' ? source.accountId : null,
    ownerId: typeof source.ownerId === 'string' ? source.ownerId : null,
    salesExecutiveId: typeof source.salesExecutiveId === 'string' ? source.salesExecutiveId : null,
    serviceExecutiveId: typeof source.serviceExecutiveId === 'string' ? source.serviceExecutiveId : null,
    text: typeof source.text === 'string' ? source.text : null
  };
}

function runInput(req: Request): RunInput {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const columns = Array.isArray(body.columns) ? body.columns.map(String) : undefined;
  return {
    templateId: String(body.templateId ?? req.query.templateId ?? ''),
    columns,
    filters: filtersFrom((body.filters as Record<string, unknown> | undefined) ?? body),
    groupBy: typeof body.groupBy === 'string' ? body.groupBy : null,
    sortField: typeof body.sortField === 'string' ? body.sortField : null,
    sortDirection: body.sortDirection === 'asc' || body.sortDirection === 'desc' ? body.sortDirection : undefined,
    page: Number(body.page ?? req.query.page ?? 1),
    pageSize: Number(body.pageSize ?? req.query.pageSize ?? 25)
  };
}

export async function catalog(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, getCatalog(req.user?.permissions ?? []), 'Report catalog retrieved');
  } catch (error) {
    next(error);
  }
}

export async function run(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, await runReport(actor(req), req.user?.permissions ?? [], runInput(req)), 'Report generated');
  } catch (error) {
    next(error);
  }
}

export async function exportReport(req: Request, res: Response, next: NextFunction) {
  try {
    const file = await exportCsv(actor(req), req.user?.permissions ?? [], runInput(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.status(200).send(file.content);
  } catch (error) {
    next(error);
  }
}

export async function savedIndex(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, await listSavedReports(actor(req)), 'Saved reports retrieved');
  } catch (error) {
    next(error);
  }
}

export async function savedCreate(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, await saveReport(actor(req), req.body ?? {}), 'Report configuration saved', CREATED);
  } catch (error) {
    next(error);
  }
}

export async function savedUpdate(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, await saveReport(actor(req), { ...(req.body ?? {}), id: req.params.id }), 'Report configuration updated');
  } catch (error) {
    next(error);
  }
}

export async function savedRemove(req: Request, res: Response, next: NextFunction) {
  try {
    sendSuccess(res, await deleteSavedReport(actor(req), req.params.id), 'Saved report deleted');
  } catch (error) {
    next(error);
  }
}

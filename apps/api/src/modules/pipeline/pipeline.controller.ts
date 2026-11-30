import { NextFunction, Request, Response } from 'express';
import express from 'express';
import { validateActivityPayload, validateComplaintPayload, validateMasterUpdate, validateOpportunityPayload, validateProductPayload, validateQuotationPayload, validateTaskPayload } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { parseMultipart } from '../../utils/multipart';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { bestScope } from '../access/accessControl';
import {
  changeComplaintStatus, changeStage, changeTaskStatus, complaintAccountLinks, complaintAccountLookup, complaintAssignees, convertEnquiry, createActivity, createComplaint, createMaster, createOpportunity, reassignComplaint,
  createProduct, createProductWithAttachments, createQuotation, createTask, decideQuotation, discountPolicy, getComplaint, getOpportunity, getQuotation, getTask,
  listActivities, listComplaints, listOpportunities, listProducts, listQuotations, listTasks, notificationTemplates, quotationDocument, referenceLists, updateProduct,
  respondQuotation, reviseQuotation, salesReport, saveDiscountPolicy, saveNotificationTemplate, sendQuotation, serviceReport, submitQuotation, taskActivityReport, updateDraftQuotation, updateMaster, updateOpportunity, updateTask
} from './pipeline.service';
import { listNotifications, markAllRead, markNotificationRead, notificationSummary } from './notifications.repository';
import { subscribe } from './notificationHub';

function actor(req: Request) { return { id: req.user!.id, teamId: req.user!.teamId }; }
function value(result: { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> }) {
  if (!result.isValid || !result.value) throw new AppError('Validation failed', 400);
  return result.value;
}

export async function opportunities(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listOpportunities(req.access!.scope, actor(req), req.query as Record<string, string>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Opportunities retrieved');
  } catch (error) { next(error); }
}
export async function opportunity(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getOpportunity(req.params.id, req.access!.scope, actor(req)), 'Opportunity retrieved'); } catch (error) { next(error); }
}
export async function createOpportunityHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createOpportunity(value(validateOpportunityPayload(req.body)), req.access!.scope, actor(req), req), 'Opportunity created', CREATED); } catch (error) { next(error); }
}
export async function convertHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await convertEnquiry(req.params.enquiryId, req.access!.scope, actor(req), req), 'Enquiry converted', CREATED); } catch (error) { next(error); }
}
export async function updateOpportunityHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await updateOpportunity(req.params.id, value(validateOpportunityPayload(req.body)), req.access!.scope, actor(req), req), 'Opportunity updated'); } catch (error) { next(error); }
}
export async function stageHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const permissions = req.user?.permissions ?? [];
    sendSuccess(res, await changeStage(req.params.id, String(req.body?.stageCode ?? ''), {
      lossReasonId: req.body?.lossReasonId ?? null,
      wonExceptionReason: req.body?.wonExceptionReason ?? null,
      closureNote: req.body?.closureNote ?? null,
      competitorName: req.body?.competitorName ?? null,
      projectId: req.body?.projectId ?? null,
      projectName: req.body?.projectName ?? null,
      projectOwnerUserId: req.body?.projectOwnerUserId ?? null
    }, req.access!.scope, bestScope(permissions, 'projects.read'), bestScope(permissions, 'projects.write'), actor(req), req), 'Stage updated');
  } catch (error) { next(error); }
}
export async function activities(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listActivities(req.access!.scope, actor(req), req.query as Record<string, string>, bestScope(req.user?.permissions ?? [], 'visits.read'));
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Activities retrieved');
  } catch (error) { next(error); }
}
export async function createActivityHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createActivity(value(validateActivityPayload(req.body)), req.access!.scope, actor(req), req), 'Activity logged', CREATED); } catch (error) { next(error); }
}
export async function tasks(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listTasks(req.access!.scope, actor(req), req.query as Record<string, string>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Tasks retrieved');
  } catch (error) { next(error); }
}
export async function createTaskHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createTask(value(validateTaskPayload(req.body)), req.access!.scope, actor(req), req), 'Task created', CREATED); } catch (error) { next(error); }
}
export async function task(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getTask(req.params.id, req.access!.scope, actor(req)), 'Task retrieved'); } catch (error) { next(error); }
}
export async function updateTaskHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await updateTask(req.params.id, value(validateTaskPayload(req.body)), req.access!.scope, actor(req), req), 'Task updated'); } catch (error) { next(error); }
}
export async function taskStatus(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await changeTaskStatus(req.params.id, String(req.body?.status ?? ''), req.access!.scope, actor(req), req, typeof req.body?.outcome === 'string' ? req.body.outcome : ''), 'Task updated'); } catch (error) { next(error); }
}
export async function quotations(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listQuotations(req.access!.scope, actor(req), req.query as Record<string, string>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Quotations retrieved');
  } catch (error) { next(error); }
}
export async function quotation(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getQuotation(req.params.id, req.access!.scope, actor(req)), 'Quotation retrieved'); } catch (error) { next(error); }
}
export async function createQuotationHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createQuotation(value(validateQuotationPayload(req.body)), req.access!.scope, actor(req), req), 'Quotation created', CREATED); } catch (error) { next(error); }
}
export async function updateQuotationHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await updateDraftQuotation(req.params.id, value(validateQuotationPayload(req.body)), req.access!.scope, actor(req), req), 'Quotation updated'); } catch (error) { next(error); }
}
export async function submitHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await submitQuotation(req.params.id, req.access!.scope, actor(req), req), 'Quotation submitted'); } catch (error) { next(error); }
}
export async function decisionHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const action = req.body?.action === 'REJECTED' ? 'REJECTED' : req.body?.action === 'APPROVED' ? 'APPROVED' : '';
    if (!action) throw new AppError('Choose a decision', 400);
    sendSuccess(res, await decideQuotation(req.params.id, action, req.body?.remarks ?? null, req.access!.scope, actor(req), req), 'Decision recorded');
  } catch (error) { next(error); }
}
export async function sendHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await sendQuotation(req.params.id, req.access!.scope, actor(req), req), 'Quotation marked sent'); } catch (error) { next(error); }
}
export async function responseHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const status = ['ACCEPTED', 'DECLINED', 'EXPIRED'].includes(String(req.body?.status)) ? String(req.body.status) as 'ACCEPTED' | 'DECLINED' | 'EXPIRED' : null;
    if (!status) throw new AppError('Choose a customer response', 400);
    sendSuccess(res, await respondQuotation(req.params.id, status, req.access!.scope, actor(req), req), 'Response recorded');
  } catch (error) { next(error); }
}
export async function reviseHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await reviseQuotation(req.params.id, req.access!.scope, actor(req), req), 'Revision created', CREATED); } catch (error) { next(error); }
}
export async function pdfHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const file = await quotationDocument(req.params.id, req.access!.scope, actor(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="quotation.pdf"');
    res.send(file);
  } catch (error) { next(error); }
}
export async function complaints(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listComplaints(req.access!.scope, actor(req), req.query as Record<string, string>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Complaints retrieved');
  } catch (error) { next(error); }
}
export async function complaint(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getComplaint(req.params.id, req.access!.scope, actor(req)), 'Complaint retrieved'); } catch (error) { next(error); }
}
export async function complaintAccounts(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await complaintAccountLookup(String(req.query.q ?? '')), 'Accounts retrieved'); } catch (error) { next(error); }
}
export async function complaintLinks(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await complaintAccountLinks(req.params.accountId, req.query as Record<string, string | undefined>), 'Account links retrieved'); } catch (error) { next(error); }
}
export async function assignees(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await complaintAssignees(), 'Assignees retrieved'); } catch (error) { next(error); }
}
export async function createComplaintHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createComplaint(value(validateComplaintPayload(req.body)), req.access!.scope, actor(req), req), 'Complaint registered', CREATED); } catch (error) { next(error); }
}
export async function reassignComplaintHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await reassignComplaint(req.params.id, String(req.body?.assigneeUserId ?? ''), req.access!.scope, actor(req), req), 'Complaint reassigned'); } catch (error) { next(error); }
}
export async function complaintStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const closeScope = bestScope(req.user?.permissions ?? [], 'complaints.close');
    sendSuccess(res, await changeComplaintStatus(req.params.id, String(req.body?.status ?? ''), req.body?.note ?? null, req.access!.scope, actor(req), req, Boolean(closeScope && closeScope !== 'NONE')), 'Complaint updated');
  } catch (error) { next(error); }
}
export async function products(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listProducts(req.query as Record<string, string | undefined>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages, currencyCode: result.currencyCode }, 'Products retrieved');
  } catch (error) { next(error); }
}
export function productBody(req: Request, res: Response, next: NextFunction) {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  express.raw({ type: 'multipart/form-data', limit: 65 * 1024 * 1024 })(req, res, (error: unknown) => {
    if (error) {
      next(new AppError('Total attachment payload is too large', 413));
      return;
    }
    next();
  });
}

export async function createProductHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.is('multipart/form-data')) {
      if (!Buffer.isBuffer(req.body)) throw new AppError('Invalid multipart upload', 400);
      const parsed = parseMultipart(req.headers['content-type'], req.body);
      const productInput = value(validateProductPayload({
        ...parsed.fields,
        isActive: parsed.fields.isActive !== 'false'
      }));
      sendSuccess(res, await createProductWithAttachments(productInput, parsed.files, req.user!.id, req), 'Product created', CREATED);
      return;
    }
    sendSuccess(res, await createProduct(value(validateProductPayload(req.body)), req.user!.id, req), 'Product created', CREATED);
  } catch (error) { next(error); }
}
export async function updateProductHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await updateProduct(req.params.id, value(validateProductPayload(req.body)), req.user!.id, req), 'Product updated'); } catch (error) { next(error); }
}
export async function masters(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await referenceLists(), 'Masters retrieved'); } catch (error) { next(error); }
}
export async function masterCreate(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = validateMasterUpdate(req.body);
    if (!parsed.isValid || !parsed.value) throw new AppError('Validation failed', 400);
    sendSuccess(res, await createMaster(req.params.kind, parsed.value.label, req.user!.id, req, parsed.value.categoryId), 'Master created', CREATED);
  } catch (error) { next(error); }
}
export async function discount(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await discountPolicy(), 'Discount policy retrieved'); } catch (error) { next(error); }
}
export async function saveDiscount(req: Request, res: Response, next: NextFunction) {
  try {
    const raw = req.body?.maxLineDiscountPct;
    const value = raw == null || String(raw).trim() === '' ? null : String(raw).trim();
    sendSuccess(res, await saveDiscountPolicy(value, req.user!.id, req), 'Discount policy saved');
  } catch (error) { next(error); }
}
export async function templates(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await notificationTemplates(), 'Templates retrieved'); } catch (error) { next(error); }
}
export async function saveTemplate(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await saveNotificationTemplate(req.params.kind, String(req.body?.title ?? ''), String(req.body?.body ?? ''), req.body?.isActive !== false, req.user!.id, req), 'Template saved'); } catch (error) { next(error); }
}
export async function masterUpdate(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = validateMasterUpdate(req.body);
    if (!parsed.isValid || !parsed.value) throw new AppError('Validation failed', 400);
    sendSuccess(res, await updateMaster(req.params.kind, req.params.id, parsed.value.label, parsed.value.isActive, req.user!.id, req), 'Master updated');
  } catch (error) { next(error); }
}
export async function notifications(req: Request, res: Response, next: NextFunction) {
  try {
    const page = parseInt(String(req.query.page ?? '1'), 10);
    const pageSize = parseInt(String(req.query.pageSize ?? '20'), 10);
    const safePage = Number.isFinite(page) && page > 0 ? page : 1;
    const safeSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.min(pageSize, 100) : 20;
    sendSuccess(res, await listNotifications(req.user!.id, safePage, safeSize), 'Notifications retrieved');
  } catch (error) { next(error); }
}
export async function notificationSummaryHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await notificationSummary(req.user!.id), 'Notification summary retrieved'); } catch (error) { next(error); }
}
export async function notificationStream(req: Request, res: Response, next: NextFunction) {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    const unsubscribe = subscribe(req.user!.id, (chunk) => res.write(chunk), () => res.end());
    res.write('event: ready\ndata: {}\n\n');
    const beat = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => {
      clearInterval(beat);
      unsubscribe();
    });
  } catch (error) { next(error); }
}
export async function readNotification(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await markNotificationRead(req.params.id, req.user!.id);
    if (!updated) throw new AppError('Notification not found', 404);
    sendSuccess(res, { id: req.params.id }, 'Notification marked read');
  } catch (error) { next(error); }
}
export async function readNotifications(req: Request, res: Response, next: NextFunction) {
  try { await markAllRead(req.user!.id); sendSuccess(res, { read: true }, 'Notifications marked read'); } catch (error) { next(error); }
}
function optionalId(value: unknown, label: string) {
  if (typeof value !== 'string' || value === '') return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new AppError(`Choose a valid ${label}`, 400);
  return value;
}

function optionalRawUuid(value: unknown, label: string) {
  if (typeof value !== 'string' || value === '') return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new AppError(`Choose a valid ${label}`, 400);
  return value;
}

function reportFilters(req: Request) {
  const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
  const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) throw new AppError('Enter a valid reporting period', 400);
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
  if (status && !['OPEN', 'WON', 'LOST'].includes(status)) throw new AppError('Choose a valid opportunity status', 400);
  return {
    from, to, status,
    ownerId: optionalId(req.query.ownerId, 'owner'),
    teamId: optionalId(req.query.teamId, 'team'),
    assigneeId: optionalId(req.query.assigneeId, 'assignee'),
    priorityId: optionalId(req.query.priorityId, 'priority'),
    salesExecutiveId: optionalRawUuid(req.query.salesExecutiveId, 'sales executive'),
    serviceExecutiveId: optionalRawUuid(req.query.serviceExecutiveId, 'service executive'),
    accountId: optionalRawUuid(req.query.accountId, 'account')
  };
}

export async function report(req: Request, res: Response, next: NextFunction) {
  try {
    const permissions = req.user?.permissions ?? [];
    const currentActor = actor(req);
    const salesScope = bestScope(permissions, 'opportunities.read');
    const serviceScope = bestScope(permissions, 'complaints.read');
    const filters = reportFilters(req);
    const { resolveExecutiveAccess } = await import('../dashboard/executives');
    const [validatedSalesId, validatedOwnerId, validatedServiceId, validatedAssigneeId] = await Promise.all([
      resolveExecutiveAccess(currentActor, permissions, 'sales', filters.salesExecutiveId),
      resolveExecutiveAccess(currentActor, permissions, 'sales', filters.ownerId, { requireMatchingRole: false }),
      resolveExecutiveAccess(currentActor, permissions, 'service', filters.serviceExecutiveId),
      resolveExecutiveAccess(currentActor, permissions, 'service', filters.assigneeId, { requireMatchingRole: false })
    ]);
    const scopedFilters = {
      ...filters,
      salesExecutiveId: validatedSalesId,
      ownerId: validatedOwnerId,
      serviceExecutiveId: validatedServiceId,
      assigneeId: validatedAssigneeId
    };
    const sales = salesScope && salesScope !== 'NONE' ? await salesReport(salesScope, currentActor, scopedFilters) : null;
    const service = serviceScope && serviceScope !== 'NONE' ? await serviceReport(serviceScope, currentActor, scopedFilters) : null;
    const taskScope = bestScope(permissions, 'tasks.read');
    const activityScope = bestScope(permissions, 'activities.read');
    const work = !sales && taskScope && taskScope !== 'NONE' ? await taskActivityReport(taskScope, activityScope, currentActor, scopedFilters) : null;
    sendSuccess(res, { sales, service, work }, 'Report retrieved');
  } catch (error) { next(error); }
}

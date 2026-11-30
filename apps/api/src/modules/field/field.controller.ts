import { NextFunction, Request, Response } from 'express';
import { validateCompetitorPayload, validateInterestPayload, validateVisitCheckIn, validateVisitOutcome, validateVisitPayload } from '@packages/validation';
import { CREATED } from '../../constants/httpStatus';
import { AppError } from '../../utils/appError';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { bestScope } from '../access/accessControl';
import { checkInVisit, checkOutVisit, createVisit, getCompetitor, getVisit, interestSummary, listCompetitors, listInterestCategories, listInterests, listVisitAssignees, listVisits, saveCompetitor, saveInterest, updateVisitOutcome } from './field.service';

function actor(req: Request) {
  return { id: req.user!.id, teamId: req.user!.teamId };
}

function scope(req: Request, code: string) {
  const value = bestScope(req.user?.permissions ?? [], code);
  if (!value || value === 'NONE') throw new AppError('You do not have access to this record', 403);
  return value;
}

function parsed<T>(result: { isValid: boolean; errors: Record<string, string>; value?: T }): T {
  if (!result.isValid || !result.value) {
    const first = Object.values(result.errors).find(Boolean);
    throw new AppError(first || 'Check the highlighted fields', 400);
  }
  return result.value;
}

export async function visitAssignees(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await listVisitAssignees(scope(req, 'visits.write'), actor(req)), 'Assignees retrieved'); }
  catch (error) { next(error); }
}

export async function visits(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listVisits(scope(req, 'visits.read'), actor(req), req.query as Record<string, string | undefined>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Visits retrieved');
  }
  catch (error) { next(error); }
}

export async function visit(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getVisit(req.params.id, scope(req, 'visits.read'), actor(req))); }
  catch (error) { next(error); }
}

export async function createVisitHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await createVisit(parsed(validateVisitPayload(req.body)), scope(req, 'visits.write'), actor(req), req), 'Visit saved', CREATED); }
  catch (error) { next(error); }
}

export async function checkInHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await checkInVisit(req.params.id, parsed(validateVisitCheckIn(req.body)), scope(req, 'visits.write'), actor(req), req), 'Checked in'); }
  catch (error) { next(error); }
}

export async function checkOutHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await checkOutVisit(req.params.id, parsed(validateVisitOutcome(req.body)), scope(req, 'visits.write'), actor(req), req), 'Checked out'); }
  catch (error) { next(error); }
}

export async function visitOutcomeHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await updateVisitOutcome(req.params.id, parsed(validateVisitOutcome(req.body)), scope(req, 'visits.write'), actor(req), req), 'Visit updated'); }
  catch (error) { next(error); }
}

export async function interestCategories(req: Request, res: Response, next: NextFunction) {
  try { scope(req, 'product_interest.read'); sendSuccess(res, await listInterestCategories()); }
  catch (error) { next(error); }
}

export async function interests(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await interestSummary(scope(req, 'product_interest.read'), actor(req), req.query as Record<string, string | undefined>);
    res.status(200).json({
      success: true,
      message: 'Product interests retrieved',
      data: { categories: result.categories, accounts: result.accounts, crossSell: result.crossSell, records: result.records },
      pagination: { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }
    });
  }
  catch (error) { next(error); }
}

export async function createInterestHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await saveInterest(parsed(validateInterestPayload(req.body)), scope(req, 'product_interest.write'), actor(req), req), 'Product interest saved', CREATED); }
  catch (error) { next(error); }
}

export async function updateInterestHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await saveInterest(parsed(validateInterestPayload(req.body)), scope(req, 'product_interest.write'), actor(req), req, req.params.id), 'Product interest updated'); }
  catch (error) { next(error); }
}

export async function competitors(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await listCompetitors(scope(req, 'competitor_intel.read'), actor(req), req.query as Record<string, string | undefined>);
    res.status(200).json({
      success: true,
      message: 'Observations retrieved',
      data: {
        observations: result.observations,
        observationCount: result.observationCount,
        accountCount: result.accountCount,
        competitorCount: result.competitorCount
      },
      pagination: { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }
    });
  }
  catch (error) { next(error); }
}

export async function competitor(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await getCompetitor(req.params.id, scope(req, 'competitor_intel.read'), actor(req))); }
  catch (error) { next(error); }
}

export async function createCompetitorHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await saveCompetitor(parsed(validateCompetitorPayload(req.body)), scope(req, 'competitor_intel.write'), actor(req), req), 'Observation saved', CREATED); }
  catch (error) { next(error); }
}

export async function updateCompetitorHandler(req: Request, res: Response, next: NextFunction) {
  try { sendSuccess(res, await saveCompetitor(parsed(validateCompetitorPayload(req.body)), scope(req, 'competitor_intel.write'), actor(req), req, req.params.id), 'Observation updated'); }
  catch (error) { next(error); }
}

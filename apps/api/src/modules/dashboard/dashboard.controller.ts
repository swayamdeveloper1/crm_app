import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { bestScope } from '../access/accessControl';
import { salesReport, serviceReport } from '../pipeline/pipeline.service';
import { getExecutive, getMonthlySalesTrend } from './dashboard.executive';
import { getStats } from './dashboard.service';
import { getTeamPerformance } from './dashboard.teamPerformance';
import { getExecutiveDirectory } from './executives';

export async function getSalesTrendController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const month = typeof req.query.month === 'string' ? req.query.month : null;
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : null;
    const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : null;
    const salesExecutiveId = typeof req.query.salesExecutiveId === 'string' ? req.query.salesExecutiveId : null;
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : null;
    const data = await getMonthlySalesTrend(
      { id: req.user!.id, teamId: req.user!.teamId },
      req.user?.permissions ?? [],
      { month, teamId, employeeId, salesExecutiveId, accountId }
    );
    sendSuccess(res, data, 'Monthly sales trend');
  } catch (err) {
    next(err);
  }
}

export async function getExecutivesController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const teamId = typeof req.query.teamId === 'string' && req.query.teamId ? req.query.teamId : null;
    const directory = await getExecutiveDirectory({ id: req.user!.id, teamId: req.user!.teamId }, req.user?.permissions ?? [], teamId);
    sendSuccess(res, directory, 'Executives retrieved');
  } catch (err) {
    next(err);
  }
}

export async function getExecutiveController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const preset = typeof req.query.preset === 'string' ? req.query.preset : 'financial_year';
    const from = typeof req.query.from === 'string' ? req.query.from : null;
    const to = typeof req.query.to === 'string' ? req.query.to : null;
    const year = typeof req.query.year === 'string' ? req.query.year : null;
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : null;
    const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId : null;
    const salesExecutiveId = typeof req.query.salesExecutiveId === 'string' ? req.query.salesExecutiveId : null;
    const serviceExecutiveId = typeof req.query.serviceExecutiveId === 'string' ? req.query.serviceExecutiveId : null;
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : null;
    const data = await getExecutive(
      { id: req.user!.id, teamId: req.user!.teamId },
      req.user?.permissions ?? [],
      { preset, from, to, year, teamId, employeeId, salesExecutiveId, serviceExecutiveId, accountId }
    );
    sendSuccess(res, data, 'Executive dashboard');
  } catch (err) {
    next(err);
  }
}

export async function getTeamPerformanceController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const preset = typeof req.query.preset === 'string' ? req.query.preset : 'this_month';
    const from = typeof req.query.from === 'string' ? req.query.from : null;
    const to = typeof req.query.to === 'string' ? req.query.to : null;
    const year = typeof req.query.year === 'string' ? req.query.year : null;
    const salesExecutiveId = typeof req.query.salesExecutiveId === 'string' ? req.query.salesExecutiveId : null;
    const serviceExecutiveId = typeof req.query.serviceExecutiveId === 'string' ? req.query.serviceExecutiveId : null;
    const data = await getTeamPerformance(
      { id: req.user!.id, teamId: req.user!.teamId },
      req.user?.permissions ?? [],
      { preset, from, to, year, salesExecutiveId, serviceExecutiveId }
    );
    sendSuccess(res, data, 'Team performance');
  } catch (err) {
    next(err);
  }
}

export async function getStatsController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const stats = await getStats({ id: req.user!.id, teamId: req.user!.teamId }, req.user?.permissions ?? []);
    const actor = { id: req.user!.id, teamId: req.user!.teamId };
    const salesScope = bestScope(req.user?.permissions ?? [], 'opportunities.read');
    const serviceScope = bestScope(req.user?.permissions ?? [], 'complaints.read');
    const sales = salesScope && salesScope !== 'NONE' ? await salesReport(salesScope, actor) : null;
    const service = serviceScope && serviceScope !== 'NONE' ? await serviceReport(serviceScope, actor) : null;
    sendSuccess(res, { ...stats, sales, service }, 'Dashboard statistics');
  } catch (err) {
    next(err);
  }
}

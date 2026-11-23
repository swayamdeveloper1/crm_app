import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { bestScope } from '../access/accessControl';
import { salesReport, serviceReport } from '../pipeline/pipeline.service';
import { getStats } from './dashboard.service';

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

import { NextFunction, Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { CREATED } from '../../constants/httpStatus';
import { assignMember, createTeam, editTeam, getTeams, unassignMember } from './teams.service';

export async function index(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const teams = await getTeams(
      { id: req.user!.id, teamId: req.user!.teamId },
      req.access!.scope,
      req.query as Record<string, string | undefined>
    );
    sendPaginated(res, teams.items, { page: teams.page, pageSize: teams.pageSize, total: teams.total, totalPages: teams.totalPages }, 'Teams retrieved');
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await createTeam(req.body, req.user!.id, req);
    sendSuccess(res, team, 'Team created', CREATED);
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await editTeam(req.params.id, req.body, req.user!.id, req);
    sendSuccess(res, team, 'Team updated');
  } catch (err) {
    next(err);
  }
}

export async function add(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await assignMember(req.params.id, req.body.userId, req.user!.id, req);
    sendSuccess(res, team, 'Team member added');
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await unassignMember(req.params.id, req.params.userId, req.user!.id, req);
    sendSuccess(res, team, 'Team member removed');
  } catch (err) {
    next(err);
  }
}

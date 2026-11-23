import { Request } from 'express';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { recordAudit, requestContext } from '../audit/audit.service';
import { findById } from '../users/users.repository';
import { addMember, findTeam, insertTeam, listTeams, removeMember, updateTeam, userTeamId } from './teams.repository';

function assertManagerRole(roles: string[]): void {
  if (!roles.includes('ADMIN') && !roles.includes('SALES_MANAGER')) {
    throw new AppError('A team manager must be an Admin or Sales Manager', 400);
  }
}

export async function getTeams(actor: { id: string; teamId: string | null }, scope: string, filters: Record<string, string | undefined> = {}) {
  return listTeams(actor, scope, filters);
}

export async function createTeam(body: { name?: string; managerUserId?: string }, actorId: string, req: Request) {
  const name = body.name?.trim() ?? '';
  if (name.length < 2) throw new AppError('Team name is required', 400);
  if (!body.managerUserId) throw new AppError('Team manager is required', 400);
  const manager = await findById(body.managerUserId);
  if (!manager) throw new AppError('Team manager was not found', 404);
  assertManagerRole(manager.roles);
  if (manager.team_id) throw new AppError('That manager already belongs to a team', 409);

  const teamId = await executeTransaction(async (client) => {
    const id = await insertTeam(name, manager.id, client);
    await addMember(id, manager.id, client);
    return id;
  });

  await recordAudit({
    actorUserId: actorId,
    action: 'team.created',
    entityType: 'team',
    entityId: teamId,
    metadata: { name, managerUserId: manager.id },
    ...requestContext(req)
  });
  return findTeam(teamId);
}

export async function editTeam(teamId: string, body: { name?: string; managerUserId?: string | null; isActive?: boolean }, actorId: string, req: Request) {
  const existing = await findTeam(teamId);
  if (!existing) throw new AppError('Team not found', 404);
  if (body.managerUserId) {
    const manager = await findById(body.managerUserId);
    if (!manager) throw new AppError('Team manager was not found', 404);
    assertManagerRole(manager.roles);
    const currentTeam = await userTeamId(manager.id);
    if (currentTeam && currentTeam !== teamId) throw new AppError('That manager already belongs to a team', 409);
  }

  await executeTransaction(async (client) => {
    await updateTeam(teamId, body, client);
    if (body.managerUserId) {
      const currentTeam = await userTeamId(body.managerUserId, client);
      if (currentTeam !== teamId) await addMember(teamId, body.managerUserId, client);
    }
  });

  await recordAudit({
    actorUserId: actorId,
    action: 'team.updated',
    entityType: 'team',
    entityId: teamId,
    metadata: { name: body.name, managerUserId: body.managerUserId, isActive: body.isActive },
    ...requestContext(req)
  });
  return findTeam(teamId);
}

export async function assignMember(teamId: string, userId: string, actorId: string, req: Request) {
  const team = await findTeam(teamId);
  if (!team) throw new AppError('Team not found', 404);
  const user = await findById(userId);
  if (!user) throw new AppError('User not found', 404);
  if (user.team_id && user.team_id !== teamId) throw new AppError('A user can belong to only one team', 409);
  if (user.team_id === teamId) return team;

  await executeTransaction(async (client) => {
    await addMember(teamId, userId, client);
  });
  await recordAudit({
    actorUserId: actorId,
    action: 'team.member.added',
    entityType: 'team',
    entityId: teamId,
    metadata: { userId },
    ...requestContext(req)
  });
  return findTeam(teamId);
}

export async function unassignMember(teamId: string, userId: string, actorId: string, req: Request) {
  const team = await findTeam(teamId);
  if (!team) throw new AppError('Team not found', 404);
  await executeTransaction(async (client) => {
    await removeMember(teamId, userId, client);
  });
  await recordAudit({
    actorUserId: actorId,
    action: 'team.member.removed',
    entityType: 'team',
    entityId: teamId,
    metadata: { userId },
    ...requestContext(req)
  });
  return findTeam(teamId);
}

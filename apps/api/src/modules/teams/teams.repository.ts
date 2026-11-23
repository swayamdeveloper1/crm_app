import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { pageMeta, pageWindow } from '../../utils/pagination';

export type TeamRecord = {
  id: string;
  name: string;
  manager_user_id: string | null;
  manager_name: string | null;
  is_active: boolean;
  member_ids: string[];
};

const TEAM_SELECT = `
  SELECT t.id, t.name, t.manager_user_id, t.is_active, m.full_name AS manager_name,
         COALESCE(array_agg(tm.user_id) FILTER (WHERE tm.user_id IS NOT NULL), '{}') AS member_ids
  FROM teams t
  LEFT JOIN users m ON m.id = t.manager_user_id
  LEFT JOIN team_members tm ON tm.team_id = t.id
`;

export async function listTeams(actor: { id: string; teamId: string | null }, scope: string, filters: Record<string, string | undefined> = {}) {
  const { page, pageSize } = pageWindow(filters);
  const params: unknown[] = [];
  const where: string[] = [];
  if (scope === 'TEAM') {
    params.push(actor.teamId, actor.id);
    where.push(`(t.id = $1 OR t.manager_user_id = $2 OR t.id IN (SELECT team_id FROM team_members WHERE user_id = $2))`);
  } else if (scope === 'OWN') {
    params.push(actor.teamId, actor.id);
    where.push(`(t.id = $1 OR t.id IN (SELECT team_id FROM team_members WHERE user_id = $2))`);
  } else if (scope !== 'ALL') {
    where.push('FALSE');
  }
  if (filters.isActive === 'true' || filters.isActive === 'false') {
    params.push(filters.isActive === 'true');
    where.push(`t.is_active = $${params.length}`);
  }
  const term = filters.q?.trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`t.name ILIKE $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM teams t ${whereSql}`, params);
  const total = count.rows[0].n;
  params.push(pageSize, (page - 1) * pageSize);
  const result = await query<TeamRecord>(
    `${TEAM_SELECT} ${whereSql} GROUP BY t.id, m.full_name ORDER BY t.name ASC, t.id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: result.rows, ...pageMeta(total, page, pageSize) };
}

export async function findTeam(id: string): Promise<TeamRecord | undefined> {
  const result = await query<TeamRecord>(`${TEAM_SELECT} WHERE t.id = $1 GROUP BY t.id, m.full_name`, [id]);
  return result.rows[0];
}

export async function insertTeam(name: string, managerUserId: string, client: PoolClient): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO teams (name, manager_user_id) VALUES ($1, $2) RETURNING id`,
    [name, managerUserId]
  );
  return result.rows[0].id;
}

export async function updateTeam(id: string, fields: { name?: string; managerUserId?: string | null; isActive?: boolean }, client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE teams
     SET name = COALESCE($2, name),
         manager_user_id = CASE WHEN $3 THEN $4 ELSE manager_user_id END,
         is_active = COALESCE($5, is_active),
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [id, fields.name ?? null, fields.managerUserId !== undefined, fields.managerUserId ?? null, fields.isActive ?? null]
  );
}

export async function addMember(teamId: string, userId: string, client: PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)`,
    [teamId, userId]
  );
  await client.query('UPDATE users SET team_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [userId, teamId]);
}

export async function removeMember(teamId: string, userId: string, client: PoolClient): Promise<void> {
  await client.query('DELETE FROM team_members WHERE team_id = $1 AND user_id = $2', [teamId, userId]);
  await client.query(
    'UPDATE users SET team_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND team_id = $2',
    [userId, teamId]
  );
  await client.query(
    'UPDATE teams SET manager_user_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND manager_user_id = $2',
    [teamId, userId]
  );
}

export async function userTeamId(userId: string, client?: PoolClient): Promise<string | null> {
  const result = client
    ? await client.query<{ team_id: string | null }>('SELECT team_id FROM users WHERE id = $1', [userId])
    : await query<{ team_id: string | null }>('SELECT team_id FROM users WHERE id = $1', [userId]);
  return result.rows[0]?.team_id ?? null;
}

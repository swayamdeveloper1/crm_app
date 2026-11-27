import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';

const TEST_JWT_SECRET = 'executive-filter-test-jwt-secret-32chars!';
process.env.RUNTIME = 'worker';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.DATABASE_URL = 'postgresql://mock:mock@127.0.0.1:5432/mock';
process.env.CLIENT_URL = 'http://localhost:5173';

let app: typeof import('../src/app').default;
let envConfig: typeof import('../src/config/environment').default;
let setWorkerDbConnector: typeof import('../src/config/database').setWorkerDbConnector;
let withRequestDb: typeof import('../src/config/database').withRequestDb;
let PostgresRateLimitStore: typeof import('../src/middleware/rateLimit').PostgresRateLimitStore;
let setRateLimitStore: typeof import('../src/middleware/rateLimit').setRateLimitStore;

const TEAM_A = '10000000-0000-4000-8000-0000000000a1';
const TEAM_B = '10000000-0000-4000-8000-0000000000b2';
const ACC_1 = '20000000-0000-4000-8000-000000000001';
const ACC_2 = '20000000-0000-4000-8000-000000000002';

const USERS = {
  admin: '30000000-0000-4000-8000-000000000001',
  managerA: '30000000-0000-4000-8000-000000000002',
  salesA1: '30000000-0000-4000-8000-000000000003',
  salesA2Custom: '30000000-0000-4000-8000-000000000004',
  salesB1: '30000000-0000-4000-8000-000000000005',
  multiA: '30000000-0000-4000-8000-000000000006',
  serviceA: '30000000-0000-4000-8000-000000000007',
  serviceBCustom: '30000000-0000-4000-8000-000000000008',
  disabledA: '30000000-0000-4000-8000-000000000009'
} as const;

const ROLES = {
  ADMIN: '40000000-0000-4000-8000-000000000001',
  SALES_MANAGER: '40000000-0000-4000-8000-000000000002',
  SALES_EXECUTIVE: '40000000-0000-4000-8000-000000000003',
  SERVICE_EXECUTIVE: '40000000-0000-4000-8000-000000000004',
  CUSTOM_SALES: '40000000-0000-4000-8000-000000000005',
  FIELD_SERVICE: '40000000-0000-4000-8000-000000000006'
} as const;

const ROLE_META = [
  {
    id: ROLES.ADMIN, code: 'ADMIN', name: 'Admin', is_system: true,
    grants: [
      { code: 'opportunities.read', scope: 'ALL' }, { code: 'enquiries.read', scope: 'ALL' },
      { code: 'quotations.read', scope: 'ALL' }, { code: 'complaints.read', scope: 'ALL' },
      { code: 'tasks.read', scope: 'ALL' }, { code: 'activities.read', scope: 'ALL' },
      { code: 'visits.read', scope: 'ALL' }, { code: 'accounts.read', scope: 'ALL' },
      { code: 'contacts.read', scope: 'ALL' }, { code: 'projects.read', scope: 'ALL' },
      { code: 'reports.read', scope: 'ALL' }, { code: 'users.write', scope: 'ALL' }, { code: 'roles.write', scope: 'ALL' }
    ]
  },
  {
    id: ROLES.SALES_MANAGER, code: 'SALES_MANAGER', name: 'Sales Manager', is_system: true,
    grants: [
      { code: 'opportunities.read', scope: 'TEAM' }, { code: 'opportunities.write', scope: 'TEAM' },
      { code: 'enquiries.read', scope: 'TEAM' }, { code: 'enquiries.write', scope: 'TEAM' },
      { code: 'quotations.read', scope: 'TEAM' }, { code: 'complaints.read', scope: 'TEAM' },
      { code: 'tasks.read', scope: 'TEAM' }, { code: 'activities.read', scope: 'TEAM' },
      { code: 'visits.read', scope: 'TEAM' }, { code: 'accounts.read', scope: 'TEAM' },
      { code: 'contacts.read', scope: 'TEAM' }, { code: 'projects.read', scope: 'TEAM' },
      { code: 'reports.read', scope: 'TEAM' }
    ]
  },
  {
    id: ROLES.SALES_EXECUTIVE, code: 'SALES_EXECUTIVE', name: 'Sales Executive', is_system: true,
    grants: [
      { code: 'opportunities.read', scope: 'OWN' }, { code: 'opportunities.write', scope: 'OWN' },
      { code: 'enquiries.read', scope: 'OWN' }, { code: 'enquiries.write', scope: 'OWN' },
      { code: 'quotations.read', scope: 'OWN' }, { code: 'quotations.write', scope: 'OWN' },
      { code: 'complaints.read', scope: 'LINKED' }, { code: 'tasks.read', scope: 'OWN' },
      { code: 'activities.read', scope: 'OWN' }, { code: 'visits.read', scope: 'OWN' },
      { code: 'accounts.read', scope: 'OWN' }, { code: 'reports.read', scope: 'OWN' }
    ]
  },
  {
    id: ROLES.SERVICE_EXECUTIVE, code: 'SERVICE_EXECUTIVE', name: 'Service Executive', is_system: true,
    grants: [
      { code: 'complaints.read', scope: 'ASSIGNED' }, { code: 'complaints.write', scope: 'ASSIGNED' },
      { code: 'tasks.read', scope: 'ASSIGNED' }, { code: 'activities.read', scope: 'ASSIGNED' },
      { code: 'visits.read', scope: 'ASSIGNED' }, { code: 'reports.read', scope: 'ASSIGNED' }
    ]
  },
  {
    id: ROLES.CUSTOM_SALES, code: 'CUSTOM_SALES', name: 'Field Sales Specialist', is_system: false,
    grants: [
      { code: 'opportunities.read', scope: 'OWN' }, { code: 'opportunities.write', scope: 'OWN' },
      { code: 'enquiries.read', scope: 'OWN' }, { code: 'reports.read', scope: 'OWN' }
    ]
  },
  {
    id: ROLES.FIELD_SERVICE, code: 'FIELD_SERVICE', name: 'Support Engineer', is_system: false,
    grants: [
      { code: 'complaints.read', scope: 'ASSIGNED' }, { code: 'complaints.write', scope: 'ASSIGNED' },
      { code: 'tasks.read', scope: 'ASSIGNED' }, { code: 'reports.read', scope: 'ASSIGNED' }
    ]
  }
];

const USER_DIR = [
  { id: USERS.admin, name: 'Admin User', email: 'admin@test.local', teamId: null, teamName: null, isActive: true, roles: ['ADMIN'] },
  { id: USERS.managerA, name: 'Manager North', email: 'mgr@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: true, roles: ['SALES_MANAGER'] },
  { id: USERS.salesA1, name: 'Aarav Sales', email: 'aarav@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: true, roles: ['SALES_EXECUTIVE'] },
  { id: USERS.salesA2Custom, name: 'Diya Custom Sales', email: 'diya@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: true, roles: ['CUSTOM_SALES'] },
  { id: USERS.salesB1, name: 'Karan South Sales', email: 'karan@test.local', teamId: TEAM_B, teamName: 'South Team', isActive: true, roles: ['SALES_EXECUTIVE'] },
  { id: USERS.multiA, name: 'Meera Multi Role', email: 'meera@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: true, roles: ['SALES_EXECUTIVE', 'SERVICE_EXECUTIVE'] },
  { id: USERS.serviceA, name: 'Rohan Service', email: 'rohan@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: true, roles: ['SERVICE_EXECUTIVE'] },
  { id: USERS.serviceBCustom, name: 'Neha Support', email: 'neha@test.local', teamId: TEAM_B, teamName: 'South Team', isActive: true, roles: ['FIELD_SERVICE'] },
  { id: USERS.disabledA, name: 'Inactive Rep', email: 'disabled@test.local', teamId: TEAM_A, teamName: 'North Team', isActive: false, roles: ['SALES_EXECUTIVE'] }
];

const OPPORTUNITIES = [
  { id: '50000000-0000-4000-8000-000000000001', no: 'OPP-001', title: 'Alpha Switchgear', accountId: ACC_1, accountName: 'Acme Infra', ownerId: USERS.salesA1, teamId: TEAM_A, status: 'WON', amount: '500000.00', closedAt: '2026-11-10T10:00:00Z' },
  { id: '50000000-0000-4000-8000-000000000002', no: 'OPP-002', title: 'Beta Panel', accountId: ACC_2, accountName: 'Beacon Build', ownerId: USERS.salesA2Custom, teamId: TEAM_A, status: 'WON', amount: '200000.00', closedAt: '2026-11-12T10:00:00Z' },
  { id: '50000000-0000-4000-8000-000000000003', no: 'OPP-003', title: 'South Plant', accountId: ACC_2, accountName: 'Beacon Build', ownerId: USERS.salesB1, teamId: TEAM_B, status: 'WON', amount: '900000.00', closedAt: '2026-11-15T10:00:00Z' },
  { id: '50000000-0000-4000-8000-000000000004', no: 'OPP-004', title: 'Open Deal', accountId: ACC_1, accountName: 'Acme Infra', ownerId: USERS.salesA1, teamId: TEAM_A, status: 'OPEN', amount: '150000.00', closedAt: null }
];

const COMPLAINTS = [
  { id: '60000000-0000-4000-8000-000000000001', no: 'CMP-001', subject: 'Breaker Trip', accountId: ACC_1, accountName: 'Acme Infra', ownerId: USERS.salesA1, assigneeId: USERS.serviceA, teamId: TEAM_A, status: 'IN_PROGRESS', priority: 'High' },
  { id: '60000000-0000-4000-8000-000000000002', no: 'CMP-002', subject: 'Panel Alarm', accountId: ACC_2, accountName: 'Beacon Build', ownerId: USERS.salesB1, assigneeId: USERS.serviceBCustom, teamId: TEAM_B, status: 'RESOLVED', priority: 'Medium' }
];

function createMockWorkerDb() {
  const rateLimits = new Map<string, number>();

  const filterRoleUsers = (roleIds: string[], teamIds: string[]) =>
    USER_DIR.filter((u) => {
      if (!u.isActive) return false;
      const userRoleIds = u.roles.map((code) => ROLE_META.find((r) => r.code === code)!.id);
      if (!userRoleIds.some((rid) => roleIds.includes(rid))) return false;
      if (teamIds.length > 0 && !teamIds.includes(u.teamId ?? '')) return false;
      return true;
    });

  return async () => ({
    async query<T extends Record<string, unknown>>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, ' ').trim();

      if (sql.startsWith('INSERT INTO rate_limit_counters')) {
        const k = String(params[0]);
        const n = (rateLimits.get(k) ?? 0) + 1;
        rateLimits.set(k, n);
        return { rows: [{ request_count: n }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('SELECT request_count FROM rate_limit_counters')) {
        return { rows: [{ request_count: rateLimits.get(String(params[0])) ?? 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('UPDATE rate_limit_counters')) return { rows: [] as T[], rowCount: 1 } as never;

      if (sql.includes('FROM users u') && sql.includes('login_name') && sql.includes('WHERE u.id = $1')) {
        const u = USER_DIR.find((item) => item.id === params[0]);
        if (!u) return { rows: [] as T[], rowCount: 0 } as never;
        return {
          rows: [{
            id: u.id, email: u.email, name: u.name, login_name: u.email, is_active: u.isActive,
            team_id: u.teamId, manager_user_id: null, token_version: 1, password_hash: 'h', roles: u.roles
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.includes('SELECT p.code, rp.scope') && sql.includes('FROM user_roles ur')) {
        const u = USER_DIR.find((item) => item.id === params[0]);
        const grants = (u?.roles ?? []).flatMap((code) => ROLE_META.find((r) => r.code === code)?.grants ?? []);
        return { rows: grants as unknown as T[], rowCount: grants.length } as never;
      }

      if (sql.includes('FROM roles r') && sql.includes('json_agg')) {
        return { rows: ROLE_META as unknown as T[], rowCount: ROLE_META.length } as never;
      }

      if (sql.includes('SELECT u.id, u.full_name AS name, u.email, u.team_id, t.name AS team_name') && sql.includes('role_ids')) {
        const roleIds = (params[0] as string[]) ?? [];
        const teamFilterIds = params.slice(1).filter((v): v is string => typeof v === 'string' && v.startsWith('1000'));
        const matched = filterRoleUsers(roleIds, teamFilterIds).map((u) => {
          const metas = u.roles.map((code) => ROLE_META.find((r) => r.code === code)!);
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            team_id: u.teamId,
            team_name: u.teamName,
            role_ids: metas.map((m) => m.id),
            role_codes: metas.map((m) => m.code),
            role_names: metas.map((m) => m.name)
          };
        });
        return { rows: matched as unknown as T[], rowCount: matched.length } as never;
      }

      if (sql.startsWith('SELECT u.id FROM users u WHERE u.id = $1 AND u.is_active = TRUE')) {
        const userId = String(params[0]);
        const u = USER_DIR.find((item) => item.id === userId && item.isActive);
        if (!u) return { rows: [] as T[], rowCount: 0 } as never;
        const roleIdsParam = params.find((p) => Array.isArray(p)) as string[] | undefined;
        if (roleIdsParam) {
          const uRoleIds = u.roles.map((code) => ROLE_META.find((r) => r.code === code)!.id);
          if (!uRoleIds.some((rid) => roleIdsParam.includes(rid))) {
            return { rows: [] as T[], rowCount: 0 } as never;
          }
        }
        const teamParam = params.find((p) => typeof p === 'string' && p.startsWith('1000')) as string | undefined;
        const actorParam = params.find((p, idx) => idx > 0 && typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        if (teamParam && u.teamId !== teamParam && u.id !== actorParam) {
          return { rows: [] as T[], rowCount: 0 } as never;
        }
        return { rows: [{ id: u.id }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.includes('SELECT currency_code, timezone')) {
        return { rows: [{ currency_code: 'INR', timezone: 'Asia/Kolkata', today: '2026-11-27' }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('SELECT timezone, currency_code FROM organization_profile') || sql.startsWith('SELECT timezone, to_char')) {
        return { rows: [{ timezone: 'Asia/Kolkata', today: '2026-11-27', currency_code: 'INR' }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.startsWith('SELECT currency_code FROM organization_profile')) {
        return { rows: [{ currency_code: 'INR' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.includes('FROM accounts a') && sql.includes('WHERE a.id = $1')) {
        const id = String(params[0]);
        if (id !== ACC_1 && id !== ACC_2) return { rows: [] as T[], rowCount: 0 } as never;
        return { rows: [{ id, display_name: id === ACC_1 ? 'Acme Infra' : 'Beacon Build' }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.startsWith('SELECT id, name FROM teams')) {
        return { rows: [{ id: TEAM_A, name: 'North Team' }, { id: TEAM_B, name: 'South Team' }] as unknown as T[], rowCount: 2 } as never;
      }

      if (sql.includes('FROM users u') && sql.includes('WHERE u.id = ANY($1::uuid[])')) {
        const ids = new Set((params[0] as string[]) ?? []);
        const rows = USER_DIR.filter((u) => ids.has(u.id)).map((u) => ({
          id: u.id, full_name: u.name, email: u.email, is_active: u.isActive, role_codes: u.roles
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.startsWith('SELECT DISTINCT u.id FROM users u')) {
        const teamId = params.find((p) => typeof p === 'string' && p.startsWith('1000')) as string | undefined;
        const rows = USER_DIR
          .filter((u) => u.isActive && (!teamId || u.teamId === teamId))
          .filter((u) => u.roles.some((r) => ['SALES_EXECUTIVE', 'SALES_MANAGER', 'ADMIN', 'CUSTOM_SALES'].includes(r)))
          .map((u) => ({ id: u.id }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      // Report Builder sales_booked queries
      if (sql.startsWith('SELECT COUNT(*)::int AS n, COALESCE(SUM(o.expected_value), 0)::text AS total FROM opportunities o')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) => o.status === 'WON' && (!ownerParam || o.ownerId === ownerParam));
        const total = matched.reduce((s, o) => s + Number(o.amount), 0).toFixed(2);
        return { rows: [{ n: matched.length, total }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.includes('FROM opportunities o JOIN accounts a') && sql.includes('o.expected_value')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const accountParam = params.find((p) => typeof p === 'string' && p.startsWith('2000')) as string | undefined;
        const rows = OPPORTUNITIES
          .filter((o) => o.status === 'WON')
          .filter((o) => !ownerParam || o.ownerId === ownerParam)
          .filter((o) => !accountParam || o.accountId === accountParam)
          .map((o) => ({
            id: o.id,
            opportunityNo: o.no,
            title: o.title,
            accountName: o.accountName,
            ownerName: USER_DIR.find((u) => u.id === o.ownerId)?.name ?? '',
            amount: o.amount,
            currencyCode: 'INR',
            closedAt: o.closedAt,
            stageLabel: 'Won'
          }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.startsWith('SELECT COUNT(*)::int AS n FROM opportunities o')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) => o.status === 'WON' && (!ownerParam || o.ownerId === ownerParam));
        return { rows: [{ n: matched.length }] as unknown as T[], rowCount: 1 } as never;
      }

      // Report Builder complaints queries
      if (sql.includes('FROM complaints c JOIN accounts a') && sql.includes('c.complaint_no AS "complaintNo"')) {
        const svcParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const rows = COMPLAINTS
          .filter((c) => !svcParam || c.assigneeId === svcParam)
          .map((c) => ({
            id: c.id,
            complaintNo: c.no,
            subject: c.subject,
            accountName: c.accountName,
            status: c.status,
            priority: c.priority,
            assigneeName: USER_DIR.find((u) => u.id === c.assigneeId)?.name ?? '',
            createdAt: '2026-11-11T09:00:00Z',
            resolvedAt: c.status === 'RESOLVED' ? '2026-11-11T12:00:00Z' : null,
            responseHours: '1.00',
            resolutionHours: c.status === 'RESOLVED' ? '3.00' : null
          }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.startsWith('SELECT COUNT(*)::int AS n FROM complaints c')) {
        const svcParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = COMPLAINTS.filter((c) => !svcParam || c.assigneeId === svcParam);
        return { rows: [{ n: matched.length }] as unknown as T[], rowCount: 1 } as never;
      }

      // Team Performance & Executive Dashboard generic aggregates
      if (sql.includes('FROM complaints c') && sql.includes('AS open') && sql.includes('AS overdue')) {
        const svcParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = COMPLAINTS.filter((c) => !svcParam || c.assigneeId === svcParam);
        const open = matched.filter((c) => c.status !== 'CLOSED').length;
        const resolved = matched.filter((c) => c.status === 'RESOLVED').length;
        return {
          rows: [{
            open, overdue: 0, response_breaches: 0, resolution_breaches: 0,
            response_met: matched.length, response_done: matched.length,
            resolution_met: resolved, resolution_done: resolved, resolved,
            average_response_seconds: '3600', average_resolution_seconds: '10800'
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.includes('FROM complaints c') && sql.includes('GROUP BY c.status')) {
        const svcParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = COMPLAINTS.filter((c) => !svcParam || c.assigneeId === svcParam);
        const byStatus = new Map<string, number>();
        matched.forEach((c) => byStatus.set(c.status, (byStatus.get(c.status) ?? 0) + 1));
        const rows = Array.from(byStatus.entries()).map(([status, count]) => ({ status, count }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.includes('FROM complaints c JOIN users u ON u.id = c.assignee_user_id') || sql.includes('FROM complaints c JOIN complaint_priorities p JOIN users u')) {
        const svcParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = COMPLAINTS.filter((c) => !svcParam || c.assigneeId === svcParam);
        if (sql.includes('GROUP BY u.id')) {
          const rows = matched.map((c) => ({
            user_id: c.assigneeId,
            name: USER_DIR.find((u) => u.id === c.assigneeId)?.name ?? '',
            assigned: 1,
            open: c.status !== 'CLOSED' ? 1 : 0,
            resolved: c.status === 'RESOLVED' ? 1 : 0,
            overdue: 0,
            response_met: 1,
            response_breaches: 0,
            resolution_met: c.status === 'RESOLVED' ? 1 : 0,
            resolution_breaches: 0,
            avg_resp: '3600',
            avg_res: '10800'
          }));
          return { rows: rows as unknown as T[], rowCount: rows.length } as never;
        }
        const rows = matched.map((c) => ({
          id: c.id, complaint_no: c.no, subject: c.subject, account_name: c.accountName,
          status: c.status, priority: c.priority, assignee_name: USER_DIR.find((u) => u.id === c.assigneeId)?.name ?? '',
          assignee: USER_DIR.find((u) => u.id === c.assigneeId)?.name ?? '',
          created_at: '2026-11-11T09:00:00Z', first_resolved_at: null, count: 1
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.includes('FROM opportunities o') && sql.includes('AS "wonValue"')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const fromParam = params.find((p) => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p)) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) =>
          o.status === 'WON'
          && (!ownerParam || o.ownerId === ownerParam)
          && (!fromParam || !o.closedAt || o.closedAt.slice(0, 10) >= fromParam)
        );
        const byOwner = new Map<string, { won: number; wonValue: number }>();
        for (const o of matched) {
          const cur = byOwner.get(o.ownerId) ?? { won: 0, wonValue: 0 };
          cur.won += 1;
          cur.wonValue += Number(o.amount);
          byOwner.set(o.ownerId, cur);
        }
        const rows = Array.from(byOwner.entries()).map(([uid, val]) => ({
          userId: uid,
          name: USER_DIR.find((u) => u.id === uid)?.name ?? '',
          won: val.won,
          lost: 0,
          wonValue: val.wonValue.toFixed(2),
          lostValue: '0',
          avgClosureSeconds: '0'
        }));
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.includes('FROM opportunities o') && sql.includes("WHERE o.status = 'WON'") && sql.includes('GROUP BY 1')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const accountParam = params.find((p) => typeof p === 'string' && p.startsWith('2000')) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) =>
          o.status === 'WON'
          && (!ownerParam || o.ownerId === ownerParam)
          && (!accountParam || o.accountId === accountParam)
        );
        const total = matched.reduce((s, o) => s + Number(o.amount), 0);
        const rows = matched.length ? [{ period: '2026-11', value: total.toFixed(2), deals: matched.length, unpriced: 0 }] : [];
        return { rows: rows as unknown as T[], rowCount: rows.length } as never;
      }

      if (sql.includes('FROM opportunities o') && sql.includes('won_expected_value')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) => o.status === 'WON' && (!ownerParam || o.ownerId === ownerParam));
        return {
          rows: [{
            won: matched.length,
            lost: 0,
            won_expected_value: matched.reduce((s, o) => s + Number(o.amount), 0).toFixed(2),
            lost_expected_value: '0.00'
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.includes('SELECT COUNT(*)::int AS count') && sql.includes('FROM opportunities o')) {
        const ownerParam = params.find((p) => typeof p === 'string' && p.startsWith('3000')) as string | undefined;
        const matched = OPPORTUNITIES.filter((o) => o.status === 'OPEN' && (!ownerParam || o.ownerId === ownerParam));
        return {
          rows: [{
            count: matched.length,
            value: matched.reduce((s, o) => s + Number(o.amount), 0).toFixed(2)
          }] as unknown as T[],
          rowCount: 1
        } as never;
      }

      if (sql.includes('AS weighted, COUNT(*)::int AS count')) {
        return { rows: [{ weighted: '0.00', count: 0 }] as unknown as T[], rowCount: 1 } as never;
      }

      if (sql.includes('FROM accounts a') && sql.includes('AS added_previous')) {
        return { rows: [{ total: 2, added: 1, added_previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('FROM contacts c') && sql.includes('AS added_previous')) {
        return { rows: [{ total: 0, added: 0, added_previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('FROM enquiries e') && sql.includes('AS received_previous')) {
        return { rows: [{ open: 0, received: 0, received_previous: 0, fresh: 0, contacted: 0, qualified: 0, converted: 0, lost: 0, current: 0, previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('FROM opportunities o') && sql.includes('AS created_previous')) {
        return { rows: [{ open: 0, pipeline: '0.00', created: 0, created_previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('FROM tasks k') && sql.includes('AS completed_previous')) {
        return { rows: [{ pending: 0, overdue: 0, completed: 0, completed_previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('AS pending FROM quotations') || sql.includes('AS active FROM projects') || sql.includes('AS open FROM complaints') || sql.includes('AS n FROM')) {
        return { rows: [{ pending: 0, active: 0, open: 0, n: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('SELECT COUNT(*)::int AS total') && sql.includes('FROM quotations q')) {
        return { rows: [{ total: 0, previous: 0, submitted: 0 }] as unknown as T[], rowCount: 1 } as never;
      }
      if (sql.includes('SELECT COUNT(*) FILTER') && sql.includes('FROM opportunities o')) {
        return { rows: [{ current: 0, previous: 0 }] as unknown as T[], rowCount: 1 } as never;
      }

      // Safe defaults for auxiliary summary/list queries
      if (sql.includes('SELECT COUNT(*)')) {
        return { rows: [{ n: 0, count: 0, total: 0, added: 0, added_previous: 0, open: 0, overdue: 0, pending: 0, completed: 0, completed_previous: 0, received: 0, received_previous: 0, fresh: 0, contacted: 0, qualified: 0, converted: 0, lost: 0, current: 0, previous: 0, created: 0, created_previous: 0, pipeline: '0', active: 0, weighted: '0', won: 0, upcoming: 0, overdue_follow_ups: 0, overdue_enquiry_follow_ups: 0, won_expected_value: '0', average_closure_seconds: '0' }] as unknown as T[], rowCount: 1 } as never;
      }
      return { rows: [] as T[], rowCount: 0 } as never;
    },
    release: () => undefined,
    end: async () => undefined
  });
}

test.before(async () => {
  const [appMod, envMod, dbMod, rlMod] = await Promise.all([
    import('../src/app'),
    import('../src/config/environment'),
    import('../src/config/database'),
    import('../src/middleware/rateLimit')
  ]);
  app = appMod.default;
  envConfig = envMod.default;
  setWorkerDbConnector = dbMod.setWorkerDbConnector;
  withRequestDb = dbMod.withRequestDb;
  PostgresRateLimitStore = rlMod.PostgresRateLimitStore;
  setRateLimitStore = rlMod.setRateLimitStore;
});

function tokenFor(userId: string) {
  const u = USER_DIR.find((item) => item.id === userId)!;
  return jwt.sign({ id: u.id, email: u.email, roles: u.roles, tv: 1 }, envConfig.jwt.secret, { expiresIn: '1h' });
}

async function startHost() {
  setRateLimitStore(new PostgresRateLimitStore());
  const server = http.createServer((req, res) => {
    void withRequestDb(async () => {
      await new Promise<void>((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
        app(req, res);
      });
    });
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  };
}

test('Executive directory, Performance, Report Builder CSV, Analysis Dashboard, and RBAC isolation', async () => {
  setWorkerDbConnector(createMockWorkerDb());
  const host = await startHost();

  try {
    // 1. Admin executive directory includes dynamic custom roles & multi-role users, excludes disabled users
    const adminDirRes = await fetch(`${host.baseUrl}/api/dashboard/executives`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(adminDirRes.status, 200);
    const adminDir = (await adminDirRes.json()).data as {
      canFilterSales: boolean;
      canFilterService: boolean;
      salesExecutives: Array<{ id: string; roleNames: string[] }>;
      serviceExecutives: Array<{ id: string; roleNames: string[] }>;
    };
    assert.equal(adminDir.canFilterSales, true);
    assert.equal(adminDir.canFilterService, true);
    assert.ok(adminDir.salesExecutives.some((e) => e.id === USERS.salesA1));
    assert.ok(adminDir.salesExecutives.some((e) => e.id === USERS.salesA2Custom));
    assert.ok(adminDir.salesExecutives.some((e) => e.id === USERS.salesB1));
    const multi = adminDir.salesExecutives.find((e) => e.id === USERS.multiA);
    assert.ok(multi && multi.roleNames.includes('Sales Executive') && multi.roleNames.includes('Service Executive'));
    assert.equal(adminDir.salesExecutives.some((e) => e.id === USERS.disabledA), false);
    assert.ok(adminDir.serviceExecutives.some((e) => e.id === USERS.serviceA));
    assert.ok(adminDir.serviceExecutives.some((e) => e.id === USERS.serviceBCustom));
    assert.ok(adminDir.serviceExecutives.some((e) => e.id === USERS.multiA));

    // 2. Sales Manager directory is restricted to Team A only
    const mgrDirRes = await fetch(`${host.baseUrl}/api/dashboard/executives`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.managerA)}` }
    });
    assert.equal(mgrDirRes.status, 200);
    const mgrDir = (await mgrDirRes.json()).data as typeof adminDir;
    assert.equal(mgrDir.canFilterSales, true);
    assert.equal(mgrDir.salesExecutives.some((e) => e.id === USERS.salesB1), false);
    assert.equal(mgrDir.serviceExecutives.some((e) => e.id === USERS.serviceBCustom), false);
    assert.ok(mgrDir.salesExecutives.some((e) => e.id === USERS.salesA1));

    // 3. Executive Performance filtering: Sales only, Service only, Both simultaneously
    const salesOnlyRes = await fetch(`${host.baseUrl}/api/dashboard/team-performance?preset=financial_year&salesExecutiveId=${USERS.salesA1}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(salesOnlyRes.status, 200);
    const salesOnly = (await salesOnlyRes.json()).data;
    assert.equal(Number(salesOnly.totals.wonValue), 500000);
    assert.equal(salesOnly.service.assignedComplaints, 2); // service NOT accidentally filtered by salesExecutiveId

    const bothRes = await fetch(`${host.baseUrl}/api/dashboard/team-performance?preset=financial_year&salesExecutiveId=${USERS.salesA1}&serviceExecutiveId=${USERS.serviceA}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(bothRes.status, 200);
    const both = (await bothRes.json()).data;
    assert.equal(Number(both.totals.wonValue), 500000);
    assert.equal(both.service.assignedComplaints, 1);

    // 4. RBAC bypass attempts MUST return 403
    const mgrOutOfTeam = await fetch(`${host.baseUrl}/api/dashboard/team-performance?salesExecutiveId=${USERS.salesB1}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.managerA)}` }
    });
    assert.equal(mgrOutOfTeam.status, 403);

    const salesSelfBypass = await fetch(`${host.baseUrl}/api/dashboard/team-performance?salesExecutiveId=${USERS.salesA2Custom}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.salesA1)}` }
    });
    assert.equal(salesSelfBypass.status, 403);

    const serviceSelfBypass = await fetch(`${host.baseUrl}/api/dashboard/team-performance?serviceExecutiveId=${USERS.serviceBCustom}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.serviceA)}` }
    });
    assert.equal(serviceSelfBypass.status, 403);

    const inactiveTarget = await fetch(`${host.baseUrl}/api/dashboard/team-performance?salesExecutiveId=${USERS.disabledA}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(inactiveTarget.status, 403);

    // 5. Report Builder + CSV Export filtering & RBAC
    const rbSalesRes = await fetch(`${host.baseUrl}/api/reports/builder/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(USERS.admin)}` },
      body: JSON.stringify({ templateId: 'sales_booked', filters: { salesExecutiveId: USERS.salesA2Custom } })
    });
    assert.equal(rbSalesRes.status, 200);
    const rbSales = (await rbSalesRes.json()).data;
    assert.equal(rbSales.rows.length, 1);
    assert.equal(rbSales.rows[0].opportunityNo, 'OPP-002');
    assert.equal(Number(rbSales.summary.totals.amount), 200000);

    const csvRes = await fetch(`${host.baseUrl}/api/reports/builder/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(USERS.admin)}` },
      body: JSON.stringify({ templateId: 'complaints', filters: { serviceExecutiveId: USERS.serviceA } })
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.match(csvText, /CMP-001/);
    assert.equal(csvText.includes('CMP-002'), false);

    const rbTamper = await fetch(`${host.baseUrl}/api/reports/builder/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(USERS.salesA1)}` },
      body: JSON.stringify({ templateId: 'sales_booked', filters: { salesExecutiveId: USERS.salesA2Custom } })
    });
    assert.equal(rbTamper.status, 403);

    // 6. Analysis Dashboard /dashboard/executive + /reports/summary filtering & RBAC
    const execDashRes = await fetch(`${host.baseUrl}/api/dashboard/executive?preset=financial_year&salesExecutiveId=${USERS.salesA1}&serviceExecutiveId=${USERS.serviceA}&accountId=${ACC_1}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.admin)}` }
    });
    assert.equal(execDashRes.status, 200);
    const execDash = (await execDashRes.json()).data;
    assert.equal(Number(execDash.business.sales.yearTotal), 500000);
    assert.equal(execDash.service.open, 1);

    const summaryTamper = await fetch(`${host.baseUrl}/api/reports/summary?salesExecutiveId=${USERS.salesB1}`, {
      headers: { Authorization: `Bearer ${tokenFor(USERS.managerA)}` }
    });
    assert.equal(summaryTamper.status, 403);
  } finally {
    await host.close();
    setWorkerDbConnector(null);
  }
});

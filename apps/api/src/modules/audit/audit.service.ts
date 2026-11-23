import { Request } from 'express';
import { listAudit, AuditEntry, insertAudit } from './audit.repository';

export function requestContext(req: Request): Pick<AuditEntry, 'ip' | 'userAgent'> {
  const forwarded = req.headers['cf-connecting-ip'];
  const ip = typeof forwarded === 'string' && forwarded ? forwarded : req.ip ?? null;
  const agent = req.headers['user-agent'];
  return {
    ip,
    userAgent: typeof agent === 'string' ? agent.slice(0, 300) : null
  };
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  await insertAudit(entry);
}

export async function getAuditLog(filters: Record<string, string | undefined> = {}) {
  return listAudit(filters);
}

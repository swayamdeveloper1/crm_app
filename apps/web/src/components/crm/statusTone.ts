const OK = new Set(['ACTIVE', 'CUSTOMER', 'QUALIFIED', 'WON', 'APPROVED', 'ACCEPTED', 'COMPLETED', 'OPEN', 'SENT', 'RESOLVED']);
const WARN = new Set(['SUBMITTED', 'IN_PROGRESS', 'WAITING', 'DUE_SOON', 'MEDIUM', 'PROSPECT', 'CHECKED_IN', 'CLOSURE_REQUESTED', 'REOPENED']);
const BAD = new Set(['REJECTED', 'DECLINED', 'LOST', 'CANCELLED', 'BREACHED', 'HIGH', 'OVERDUE', 'EXPIRED']);
const GREY = new Set(['INACTIVE', 'CLOSED', 'DRAFT', 'LOW', 'PLANNED']);

export function statusLabel(value: string): string {
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function statusTone(value: string): 'b-ok' | 'b-warn' | 'b-bad' | 'b-grey' | 'b-info' {
  const key = value.trim().toUpperCase().replace(/\s+/g, '_');
  if (BAD.has(key)) return 'b-bad';
  if (WARN.has(key)) return 'b-warn';
  if (GREY.has(key)) return 'b-grey';
  if (OK.has(key)) return 'b-ok';
  return 'b-info';
}

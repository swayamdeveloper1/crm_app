export const ENQUIRY_STATUSES = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED', 'NOT_QUALIFIED', 'CONVERTED', 'CLOSED'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];
export const ENQUIRY_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type EnquiryPriority = (typeof ENQUIRY_PRIORITIES)[number];

export type EnquiryInput = {
  accountId: string;
  contactId: string | null;
  projectId: string | null;
  sourceId: string;
  categoryId: string;
  title: string;
  titleKey: string;
  requirement: string;
  productInterest: string | null;
  priority: EnquiryPriority;
  ownerUserId: string | null;
  receivedDate: string;
  requestedResponseDate: string | null;
  nextFollowUpAt: string | null;
  nextActionWaivedReason: string | null;
  expectedValue: string | null;
  duplicateOverrideReason: string | null;
};

const TEXT_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_RE = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

export function normalizeEnquiryTitle(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function realDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function optionalUuid(source: Record<string, unknown>, key: string, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim();
  if (!UUID_RE.test(value)) errors[key] = label;
  return value;
}

export function validateEnquiryPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: EnquiryInput } {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const sourceId = String(source.sourceId ?? '').trim();
  const categoryId = String(source.categoryId ?? '').trim();
  const title = String(source.title ?? '').trim().replace(/\s+/g, ' ');
  const requirement = String(source.requirement ?? '').trim();
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!UUID_RE.test(sourceId)) errors.sourceId = 'Choose a source';
  if (!UUID_RE.test(categoryId)) errors.categoryId = 'Choose a category';
  if (!TEXT_RE.test(title)) errors.title = 'Enter the enquiry title';
  if (requirement.length < 2 || requirement.length > 4000) errors.requirement = 'Enter the requirement';
  const productInterest = source.productInterest === undefined || source.productInterest === null || String(source.productInterest).trim() === ''
    ? null
    : String(source.productInterest).trim();
  if (productInterest && productInterest.length > 2000) errors.productInterest = 'Product interest is too long';
  const priority = String(source.priority ?? 'MEDIUM');
  if (!ENQUIRY_PRIORITIES.includes(priority as EnquiryPriority)) errors.priority = 'Choose a priority';
  const receivedDate = String(source.receivedDate ?? '').trim();
  if (!DATE_RE.test(receivedDate) || !realDate(receivedDate)) errors.receivedDate = 'Enter the received date';
  const requested = source.requestedResponseDate === undefined || source.requestedResponseDate === null || String(source.requestedResponseDate).trim() === ''
    ? null
    : String(source.requestedResponseDate).trim();
  if (requested && (!DATE_RE.test(requested) || !realDate(requested))) errors.requestedResponseDate = 'Requested response date is not valid';
  if (receivedDate && requested && !errors.receivedDate && !errors.requestedResponseDate && requested < receivedDate) {
    errors.requestedResponseDate = 'Requested response date cannot be earlier than the received date';
  }
  const followRaw = source.nextFollowUpAt === undefined || source.nextFollowUpAt === null || String(source.nextFollowUpAt).trim() === ''
    ? null
    : String(source.nextFollowUpAt).trim();
  let nextFollowUpAt: string | null = null;
  if (followRaw) {
    const parsed = new Date(followRaw);
    if (Number.isNaN(parsed.getTime())) errors.nextFollowUpAt = 'Next follow-up is not a valid date';
    else nextFollowUpAt = parsed.toISOString();
  }
  const waiver = source.nextActionWaivedReason === undefined || source.nextActionWaivedReason === null || String(source.nextActionWaivedReason).trim() === ''
    ? null
    : String(source.nextActionWaivedReason).trim();
  if (waiver && (waiver.length < 8 || waiver.length > 300)) errors.nextActionWaivedReason = 'Explain why no next follow-up is needed';
  if (!nextFollowUpAt && !waiver) errors.nextFollowUpAt = 'Set a next follow-up or explain why none is needed';
  const moneyRaw = source.expectedValue === undefined || source.expectedValue === null || String(source.expectedValue).trim() === ''
    ? null
    : String(source.expectedValue).trim();
  if (moneyRaw && !MONEY_RE.test(moneyRaw)) errors.expectedValue = 'Expected value must be a positive amount with up to two decimal places';
  const overrideRaw = source.duplicateOverrideReason === undefined || source.duplicateOverrideReason === null || String(source.duplicateOverrideReason).trim() === ''
    ? null
    : String(source.duplicateOverrideReason).trim();
  if (overrideRaw && (overrideRaw.length < 8 || overrideRaw.length > 300)) {
    errors.duplicateOverrideReason = 'Give a short reason for saving this enquiry anyway';
  }
  const contactId = optionalUuid(source, 'contactId', errors, 'Choose a contact on this account');
  const projectId = optionalUuid(source, 'projectId', errors, 'Choose a project on this account');
  const ownerUserId = optionalUuid(source, 'ownerUserId', errors, 'Choose a valid owner');
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return {
    isValid: true,
    errors: {},
    value: {
      accountId,
      contactId,
      projectId,
      sourceId,
      categoryId,
      title,
      titleKey: normalizeEnquiryTitle(title),
      requirement,
      productInterest,
      priority: priority as EnquiryPriority,
      ownerUserId,
      receivedDate,
      requestedResponseDate: requested,
      nextFollowUpAt,
      nextActionWaivedReason: waiver,
      expectedValue: moneyRaw,
      duplicateOverrideReason: overrideRaw
    }
  };
}

export function validateEnquiryStatus(body: unknown): { isValid: boolean; errors: Record<string, string>; status?: EnquiryStatus; closeReasonId?: string | null } {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const status = String(source.status ?? '');
  if (!ENQUIRY_STATUSES.includes(status as EnquiryStatus) || status === 'CONVERTED') {
    return { isValid: false, errors: { status: 'Choose a valid enquiry status' } };
  }
  const closeReasonId = source.closeReasonId === undefined || source.closeReasonId === null || String(source.closeReasonId).trim() === ''
    ? null
    : String(source.closeReasonId).trim();
  if (closeReasonId && !UUID_RE.test(closeReasonId)) {
    return { isValid: false, errors: { closeReasonId: 'Choose a close reason' } };
  }
  if ((status === 'NOT_QUALIFIED' || status === 'CLOSED') && !closeReasonId) {
    return { isValid: false, errors: { closeReasonId: 'Choose a reason' } };
  }
  return { isValid: true, errors: {}, status: status as EnquiryStatus, closeReasonId };
}

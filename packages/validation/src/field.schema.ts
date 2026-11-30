const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VISIT_TYPES = new Set(['SITE', 'OFFICE', 'FOLLOW_UP', 'TECHNICAL', 'COMPLAINT']);
const LEVELS = new Set(['HIGH', 'MEDIUM', 'LOW', 'NONE']);
const POSITIONS = new Set(['BELOW', 'AT_PAR', 'ABOVE', 'UNKNOWN']);

function objectOf(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
}

function optionalUuid(source: Record<string, unknown>, key: string, errors: Record<string, string>): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim();
  if (!UUID_RE.test(value)) errors[key] = 'Choose a valid record';
  return value;
}

function text(source: Record<string, unknown>, key: string, max: number, errors: Record<string, string>): string | null {
  if (source[key] == null || String(source[key]).trim() === '') return null;
  const value = String(source[key]).trim();
  if (value.length > max) errors[key] = 'This text is too long';
  return value;
}

export function validateVisitPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  const visitType = String(source.visitType ?? '').trim();
  if (!VISIT_TYPES.has(visitType)) errors.visitType = 'Choose a visit type';
  const mode = String(source.mode ?? 'PLAN').trim();
  if (mode !== 'PLAN' && mode !== 'LOG') errors.mode = 'Choose plan or log';
  const plannedAt = source.plannedAt == null || String(source.plannedAt).trim() === '' ? null : new Date(String(source.plannedAt));
  if (mode === 'PLAN' && (!plannedAt || Number.isNaN(plannedAt.getTime()))) errors.plannedAt = 'Enter the planned date and time';
  if (plannedAt && Number.isNaN(plannedAt.getTime())) errors.plannedAt = 'Planned date is not valid';
  const latitude = coordinate(source.latitude, 'latitude', -90, 90, errors);
  const longitude = coordinate(source.longitude, 'longitude', -180, 180, errors);
  if ((latitude == null) !== (longitude == null)) errors.latitude = 'Provide both coordinates or neither';
  const value = {
    accountId, visitType, mode,
    contactId: optionalUuid(source, 'contactId', errors),
    projectId: optionalUuid(source, 'projectId', errors),
    enquiryId: optionalUuid(source, 'enquiryId', errors),
    opportunityId: optionalUuid(source, 'opportunityId', errors),
    complaintId: optionalUuid(source, 'complaintId', errors),
    assigneeUserId: optionalUuid(source, 'assigneeUserId', errors),
    plannedAt: plannedAt && !Number.isNaN(plannedAt.getTime()) ? plannedAt.toISOString() : null,
    notes: text(source, 'notes', 4000, errors),
    discussionSummary: text(source, 'discussionSummary', 4000, errors),
    outcome: text(source, 'outcome', 4000, errors),
    nextAction: text(source, 'nextAction', 300, errors),
    latitude, longitude,
    locationLabel: text(source, 'locationLabel', 200, errors)
  };
  return Object.keys(errors).length ? { isValid: false, errors } : { isValid: true, errors, value };
}

export function validateVisitCheckIn(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const latitude = coordinate(source.latitude, 'latitude', -90, 90, errors);
  const longitude = coordinate(source.longitude, 'longitude', -180, 180, errors);
  if ((latitude == null) !== (longitude == null)) errors.latitude = 'Provide both coordinates or neither';
  const value = { latitude, longitude, locationLabel: text(source, 'locationLabel', 200, errors) };
  return Object.keys(errors).length ? { isValid: false, errors } : { isValid: true, errors, value };
}

export function validateVisitOutcome(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const value = {
    notes: text(source, 'notes', 4000, errors),
    discussionSummary: text(source, 'discussionSummary', 4000, errors),
    outcome: text(source, 'outcome', 4000, errors),
    nextAction: text(source, 'nextAction', 300, errors)
  };
  if (!value.outcome && !value.nextAction && !value.discussionSummary && !value.notes) errors.outcome = 'Enter an outcome, summary, note, or next action';
  return Object.keys(errors).length ? { isValid: false, errors } : { isValid: true, errors, value };
}

export function validateInterestPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const categoryId = String(source.categoryId ?? '').trim();
  const interestLevel = String(source.interestLevel ?? '').trim();
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!UUID_RE.test(categoryId)) errors.categoryId = 'Choose a product category';
  if (!LEVELS.has(interestLevel)) errors.interestLevel = 'Choose an interest level';
  const value = {
    accountId, categoryId, interestLevel,
    subcategoryId: optionalUuid(source, 'subcategoryId', errors),
    productId: optionalUuid(source, 'productId', errors),
    projectId: optionalUuid(source, 'projectId', errors),
    opportunityId: optionalUuid(source, 'opportunityId', errors),
    activityId: optionalUuid(source, 'activityId', errors),
    visitId: optionalUuid(source, 'visitId', errors)
  };
  return Object.keys(errors).length ? { isValid: false, errors } : { isValid: true, errors, value };
}

export function validateCompetitorPayload(body: unknown): { isValid: boolean; errors: Record<string, string>; value?: Record<string, unknown> } {
  const source = objectOf(body);
  const errors: Record<string, string> = {};
  const competitorName = String(source.competitorName ?? '').trim().replace(/\s+/g, ' ');
  const accountId = String(source.accountId ?? '').trim();
  const observedOn = String(source.observedOn ?? '').trim();
  const pricingPosition = String(source.pricingPosition ?? 'UNKNOWN').trim();
  if (competitorName.length < 2 || competitorName.length > 150) errors.competitorName = 'Enter the competitor name';
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!DATE_RE.test(observedOn)) errors.observedOn = 'Enter the observation date';
  if (!POSITIONS.has(pricingPosition)) errors.pricingPosition = 'Choose how the price compares';
  const value = {
    competitorName, accountId, observedOn, pricingPosition,
    competitorKey: competitorName.toLowerCase(),
    brandRange: text(source, 'brandRange', 200, errors),
    pricingNote: text(source, 'pricingNote', 200, errors),
    leadTime: text(source, 'leadTime', 80, errors),
    strengths: text(source, 'strengths', 2000, errors),
    weaknesses: text(source, 'weaknesses', 2000, errors),
    notes: text(source, 'notes', 4000, errors),
    projectId: optionalUuid(source, 'projectId', errors),
    visitId: optionalUuid(source, 'visitId', errors)
  };
  return Object.keys(errors).length ? { isValid: false, errors } : { isValid: true, errors, value };
}

function coordinate(raw: unknown, key: string, min: number, max: number, errors: Record<string, string>): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) errors[key] = 'Coordinate is not valid';
  return value;
}

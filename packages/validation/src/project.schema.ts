export const PROJECT_STATUSES = ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export type ProjectInput = {
  accountId: string;
  name: string;
  nameKey: string;
  description: string | null;
  projectType: string | null;
  siteAddress: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  startDate: string | null;
  expectedEndDate: string | null;
  actualEndDate: string | null;
  primaryContactId: string | null;
  ownerUserId: string | null;
};

export type ProjectValidation = {
  isValid: boolean;
  errors: Record<string, string>;
  value?: ProjectInput;
};

const TEXT_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;
const SHORT_RE = /^[^\u0000-\u001F\u007F]{2,80}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeProjectName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function optionalText(source: Record<string, unknown>, key: string, pattern: RegExp, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim().replace(/\s+/g, ' ');
  if (!pattern.test(value)) errors[key] = `${label} is not valid`;
  return value;
}

function optionalUuid(source: Record<string, unknown>, key: string, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim();
  if (!UUID_RE.test(value)) errors[key] = label;
  return value;
}

function realDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function optionalDate(source: Record<string, unknown>, key: string, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim();
  if (!DATE_RE.test(value) || !realDate(value)) errors[key] = `${label} is not a valid date`;
  return value;
}

export function validateProjectPayload(body: unknown): ProjectValidation {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const name = String(source.name ?? '').trim().replace(/\s+/g, ' ');
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!TEXT_RE.test(name)) errors.name = 'Enter the project name';
  const description = source.description === undefined || source.description === null || String(source.description).trim() === ''
    ? null
    : String(source.description).trim();
  if (description && description.length > 4000) errors.description = 'Description is too long';
  const projectType = optionalText(source, 'projectType', SHORT_RE, errors, 'Project type');
  const siteAddress = optionalText(source, 'siteAddress', TEXT_RE, errors, 'Site address');
  const city = optionalText(source, 'city', SHORT_RE, errors, 'City');
  const state = optionalText(source, 'state', SHORT_RE, errors, 'State');
  const postalCode = optionalText(source, 'postalCode', /^[A-Za-z0-9 -]{3,12}$/, errors, 'Postal code');
  const countryRaw = optionalText(source, 'countryCode', /^[A-Za-z]{2}$/, errors, 'Country');
  const startDate = optionalDate(source, 'startDate', errors, 'Start date');
  const expectedEndDate = optionalDate(source, 'expectedEndDate', errors, 'Expected end date');
  const actualEndDate = optionalDate(source, 'actualEndDate', errors, 'Actual end date');
  const primaryContactId = optionalUuid(source, 'primaryContactId', errors, 'Choose a contact on this account');
  const ownerUserId = optionalUuid(source, 'ownerUserId', errors, 'Choose a valid owner');
  if (startDate && expectedEndDate && expectedEndDate < startDate) errors.expectedEndDate = 'Expected end date cannot be earlier than the start date';
  if (startDate && actualEndDate && actualEndDate < startDate) errors.actualEndDate = 'Actual end date cannot be earlier than the start date';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return {
    isValid: true,
    errors: {},
    value: {
      accountId,
      name,
      nameKey: normalizeProjectName(name),
      description,
      projectType,
      siteAddress,
      city,
      state,
      postalCode,
      countryCode: countryRaw ? countryRaw.toUpperCase() : null,
      startDate,
      expectedEndDate,
      actualEndDate,
      primaryContactId,
      ownerUserId
    }
  };
}

export function validateProjectStatus(body: unknown): { isValid: boolean; errors: Record<string, string>; status?: ProjectStatus } {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const status = String(source.status ?? '');
  if (!PROJECT_STATUSES.includes(status as ProjectStatus)) {
    return { isValid: false, errors: { status: 'Choose a valid project status' } };
  }
  return { isValid: true, errors: {}, status: status as ProjectStatus };
}

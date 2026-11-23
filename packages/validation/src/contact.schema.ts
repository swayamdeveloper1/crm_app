import { normalizeAccountEmail, normalizeAccountPhone } from './account.schema';

export const BUYING_ROLES = ['DECISION_MAKER', 'APPROVER', 'INFLUENCER', 'END_USER'] as const;
export type BuyingRole = (typeof BUYING_ROLES)[number];

export type ContactInput = {
  accountId: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  whatsappNumber: string | null;
  buyingRole: BuyingRole | null;
  isPrimary: boolean;
  notes: string | null;
  duplicateOverrideReason: string | null;
  emailKey: string | null;
  mobileKey: string | null;
  whatsappKey: string | null;
};

export type ContactValidation = {
  isValid: boolean;
  errors: Record<string, string>;
  value?: ContactInput;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ().-]{6,28}$/;
const TEXT_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;
const SHORT_RE = /^[^\u0000-\u001F\u007F]{2,80}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function optionalText(source: Record<string, unknown>, key: string, pattern: RegExp, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim().replace(/\s+/g, ' ');
  if (!pattern.test(value)) errors[key] = `${label} is not valid`;
  return value;
}

export function validateContactPayload(body: unknown): ContactValidation {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const errors: Record<string, string> = {};
  const accountId = String(source.accountId ?? '').trim();
  const fullName = String(source.fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!UUID_RE.test(accountId)) errors.accountId = 'Choose an account';
  if (!TEXT_RE.test(fullName)) errors.fullName = 'Enter the contact name';

  const designation = optionalText(source, 'designation', SHORT_RE, errors, 'Designation');
  const department = optionalText(source, 'department', SHORT_RE, errors, 'Department');
  const email = optionalText(source, 'email', EMAIL_RE, errors, 'Email');
  const mobile = optionalText(source, 'mobile', PHONE_RE, errors, 'Mobile');
  const whatsapp = optionalText(source, 'whatsappNumber', PHONE_RE, errors, 'WhatsApp number');
  const roleRaw = source.buyingRole === undefined || source.buyingRole === null || String(source.buyingRole).trim() === ''
    ? null
    : String(source.buyingRole).trim();
  if (roleRaw && !BUYING_ROLES.includes(roleRaw as BuyingRole)) errors.buyingRole = 'Choose a buying role';
  if (source.isPrimary !== undefined && source.isPrimary !== null && typeof source.isPrimary !== 'boolean') {
    errors.isPrimary = 'Primary contact must be yes or no';
  }
  const notesRaw = source.notes === undefined || source.notes === null || String(source.notes).trim() === ''
    ? null
    : String(source.notes).trim();
  if (notesRaw && notesRaw.length > 4000) errors.notes = 'Notes are too long';
  const overrideRaw = source.duplicateOverrideReason === undefined || source.duplicateOverrideReason === null
    ? null
    : String(source.duplicateOverrideReason).trim();
  if (overrideRaw !== null && (overrideRaw.length < 8 || overrideRaw.length > 300)) {
    errors.duplicateOverrideReason = 'Give a short reason for using this contact anyway';
  }

  const emailKey = email ? normalizeAccountEmail(email) : null;
  const mobileKey = mobile ? normalizeAccountPhone(mobile) : null;
  const whatsappKey = whatsapp ? normalizeAccountPhone(whatsapp) : null;
  if (mobile && !mobileKey) errors.mobile = 'Mobile is not valid';
  if (whatsapp && !whatsappKey) errors.whatsappNumber = 'WhatsApp number is not valid';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };

  return {
    isValid: true,
    errors: {},
    value: {
      accountId,
      fullName,
      designation,
      department,
      email: emailKey,
      mobile,
      whatsappNumber: whatsapp,
      buyingRole: roleRaw as BuyingRole | null,
      isPrimary: source.isPrimary === true,
      notes: notesRaw,
      duplicateOverrideReason: overrideRaw,
      emailKey,
      mobileKey,
      whatsappKey
    }
  };
}

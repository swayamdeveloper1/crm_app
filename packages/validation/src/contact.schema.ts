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

const ACCOUNT_PLACEHOLDER = '00000000-0000-4000-8000-000000000001';

function contactIdentity(contact: ContactInput): string {
  return `${contact.fullName.toLowerCase()}|${contact.emailKey ?? ''}|${contact.mobileKey ?? ''}`;
}

export function validateAssociatedContacts(raw: unknown): { errors: Record<string, string>; contacts: ContactInput[] } {
  if (raw === undefined) return { errors: {}, contacts: [] };
  if (!Array.isArray(raw)) return { errors: { contacts: 'Associated contacts must be a list' }, contacts: [] };
  if (raw.length > 20) return { errors: { contacts: 'Add at most 20 associated contacts' }, contacts: [] };

  const errors: Record<string, string> = {};
  const parsed: ContactInput[] = [];
  raw.forEach((item, index) => {
    const source = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
    const blank = ['fullName', 'designation', 'email', 'mobile', 'buyingRole'].every((key) => String(source[key] ?? '').trim() === '')
      && source.isPrimary !== true;
    if (blank) return;
    const result = validateContactPayload({
      ...source,
      accountId: ACCOUNT_PLACEHOLDER,
      department: null,
      whatsappNumber: null,
      notes: null,
      duplicateOverrideReason: null
    });
    if (!result.isValid || !result.value) {
      for (const [key, message] of Object.entries(result.errors)) {
        if (key === 'accountId') continue;
        errors[`contacts.${index}.${key}`] = message;
      }
      return;
    }
    parsed.push({ ...result.value, accountId: '' });
  });

  const contacts: ContactInput[] = [];
  for (const contact of parsed) {
    const existing = contacts.find((row) => contactIdentity(row) === contactIdentity(contact));
    if (!existing) {
      contacts.push(contact);
      continue;
    }
    const designationConflict = Boolean(existing.designation && contact.designation && existing.designation !== contact.designation);
    const roleConflict = Boolean(existing.buyingRole && contact.buyingRole && existing.buyingRole !== contact.buyingRole);
    if (designationConflict || roleConflict) {
      errors.contacts = 'The same contact is listed more than once with different details';
      continue;
    }
    existing.isPrimary = existing.isPrimary || contact.isPrimary;
    existing.designation = existing.designation ?? contact.designation;
    existing.buyingRole = existing.buyingRole ?? contact.buyingRole;
    existing.email = existing.email ?? contact.email;
    existing.emailKey = existing.emailKey ?? contact.emailKey;
    existing.mobile = existing.mobile ?? contact.mobile;
    existing.mobileKey = existing.mobileKey ?? contact.mobileKey;
  }

  if (contacts.filter((contact) => contact.isPrimary).length > 1) {
    errors.contacts = 'Choose one primary contact';
  }
  return { errors, contacts };
}

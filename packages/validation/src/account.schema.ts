import { ContactInput, validateAssociatedContacts } from './contact.schema';

export const ACCOUNT_STATUSES = ['PROSPECT', 'QUALIFIED', 'CUSTOMER', 'INACTIVE'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export type AccountInput = {
  legalName: string;
  displayName: string;
  accountType: string | null;
  accountTypeId: string | null;
  industry: string | null;
  industryId: string | null;
  website: string | null;
  gstNumber: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  alternatePhone: string | null;
  billingLine1: string | null;
  billingLine2: string | null;
  shippingLine1: string | null;
  shippingLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string | null;
  notes: string | null;
  ownerUserId: string | null;
  duplicateOverrideReason: string | null;
  legalNameKey: string;
  displayNameKey: string;
  emailKey: string | null;
  phoneKey: string | null;
  altPhoneKey: string | null;
  gstKey: string | null;
  channels?: AccountChannelInput[];
  contacts?: ContactInput[];
};

export type AccountChannelInput = {
  channelType: 'EMAIL' | 'PHONE';
  contactName: string | null;
  value: string;
  valueKey: string;
};

export type AccountValidation = {
  isValid: boolean;
  errors: Record<string, string>;
  value?: AccountInput;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ().-]{6,28}$/;
const TEXT_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;
const SHORT_RE = /^[^\u0000-\u001F\u007F]{2,80}$/;
const LINE_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeAccountName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeAccountEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeAccountPhone(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 ? digits : null;
}

export function normalizeAccountGst(value: string): string {
  return value.trim().replace(/[\s-]/g, '').toUpperCase();
}

function optionalText(source: Record<string, unknown>, key: string, pattern: RegExp, errors: Record<string, string>, label: string): string | null {
  const raw = source[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = String(raw).trim().replace(/\s+/g, ' ');
  if (!pattern.test(value)) errors[key] = `${label} is not valid`;
  return value;
}

export function validateAccountPayload(body: unknown): AccountValidation {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const errors: Record<string, string> = {};
  const legalName = String(source.legalName ?? '').trim().replace(/\s+/g, ' ');
  const displayName = String(source.displayName ?? '').trim().replace(/\s+/g, ' ');
  if (!TEXT_RE.test(legalName)) errors.legalName = 'Enter the legal name';
  if (!TEXT_RE.test(displayName)) errors.displayName = 'Enter the display name';

  const websiteRaw = optionalText(source, 'website', /^https?:\/\/[^\s]{3,240}$/i, errors, 'Website');
  const channels = readChannels(source, errors);
  const email = channels ? channels.find((row) => row.channelType === 'EMAIL')?.value ?? null : optionalText(source, 'primaryEmail', EMAIL_RE, errors, 'Email');
  const phones = channels ? channels.filter((row) => row.channelType === 'PHONE') : null;
  const phone = phones ? phones[0]?.value ?? null : optionalText(source, 'primaryPhone', PHONE_RE, errors, 'Phone');
  const alternate = phones ? phones[1]?.value ?? null : optionalText(source, 'alternatePhone', PHONE_RE, errors, 'Alternate phone');
  const gst = optionalText(source, 'gstNumber', /^[A-Za-z0-9][A-Za-z0-9 -]{2,19}$/, errors, 'GST number');
  const countryRaw = optionalText(source, 'countryCode', /^[A-Za-z]{2}$/, errors, 'Country');
  const accountType = optionalText(source, 'accountType', SHORT_RE, errors, 'Account type');
  const industry = optionalText(source, 'industry', SHORT_RE, errors, 'Industry');
  const accountTypeId = source.accountTypeId == null || String(source.accountTypeId).trim() === '' ? null : String(source.accountTypeId).trim();
  const industryId = source.industryId == null || String(source.industryId).trim() === '' ? null : String(source.industryId).trim();
  if (accountTypeId && !UUID_RE.test(accountTypeId)) errors.accountTypeId = 'Choose an account type';
  if (industryId && !UUID_RE.test(industryId)) errors.industryId = 'Choose an industry';
  const billingLine1 = optionalText(source, 'billingLine1', LINE_RE, errors, 'Billing address');
  const billingLine2 = optionalText(source, 'billingLine2', LINE_RE, errors, 'Billing address');
  const shippingLine1 = optionalText(source, 'shippingLine1', LINE_RE, errors, 'Shipping address');
  const shippingLine2 = optionalText(source, 'shippingLine2', LINE_RE, errors, 'Shipping address');
  const city = optionalText(source, 'city', SHORT_RE, errors, 'City');
  const state = optionalText(source, 'state', SHORT_RE, errors, 'State');
  const postalCode = optionalText(source, 'postalCode', /^[A-Za-z0-9 -]{3,12}$/, errors, 'Postal code');
  const notesRaw = source.notes === undefined || source.notes === null || String(source.notes).trim() === ''
    ? null
    : String(source.notes).trim();
  if (notesRaw && notesRaw.length > 4000) errors.notes = 'Notes are too long';
  const ownerRaw = source.ownerUserId === undefined || source.ownerUserId === null || String(source.ownerUserId).trim() === ''
    ? null
    : String(source.ownerUserId).trim();
  if (ownerRaw && !UUID_RE.test(ownerRaw)) errors.ownerUserId = 'Choose a valid owner';
  const overrideRaw = source.duplicateOverrideReason === undefined || source.duplicateOverrideReason === null
    ? null
    : String(source.duplicateOverrideReason).trim();
  if (overrideRaw !== null && (overrideRaw.length < 8 || overrideRaw.length > 300)) {
    errors.duplicateOverrideReason = 'Give a short reason for using this account anyway';
  }
  const contacts = readAssociatedContacts(source, errors);

  if (Object.keys(errors).length > 0) return { isValid: false, errors };

  const phoneKey = phone ? normalizeAccountPhone(phone) : null;
  const altPhoneKey = alternate ? normalizeAccountPhone(alternate) : null;
  if (phone && !phoneKey) errors.primaryPhone = 'Phone is not valid';
  if (alternate && !altPhoneKey) errors.alternatePhone = 'Alternate phone is not valid';
  if (Object.keys(errors).length > 0) return { isValid: false, errors };

  return {
    isValid: true,
    errors: {},
    value: {
      legalName,
      displayName,
      accountType,
      accountTypeId,
      industry,
      industryId,
      website: websiteRaw,
      gstNumber: gst ? normalizeAccountGst(gst) : null,
      primaryEmail: email ? normalizeAccountEmail(email) : null,
      primaryPhone: phone,
      alternatePhone: alternate,
      billingLine1,
      billingLine2,
      shippingLine1,
      shippingLine2,
      city,
      state,
      postalCode,
      countryCode: countryRaw ? countryRaw.toUpperCase() : null,
      notes: notesRaw,
      ownerUserId: ownerRaw,
      duplicateOverrideReason: overrideRaw,
      legalNameKey: normalizeAccountName(legalName),
      displayNameKey: normalizeAccountName(displayName),
      emailKey: email ? normalizeAccountEmail(email) : null,
      phoneKey,
      altPhoneKey,
      gstKey: gst ? normalizeAccountGst(gst) : null,
      channels,
      contacts
    }
  };
}

function readAssociatedContacts(source: Record<string, unknown>, errors: Record<string, string>): ContactInput[] | undefined {
  if (!Object.prototype.hasOwnProperty.call(source, 'contacts')) return undefined;
  const parsed = validateAssociatedContacts(source.contacts);
  Object.assign(errors, parsed.errors);
  return parsed.contacts;
}

function readChannels(source: Record<string, unknown>, errors: Record<string, string>): AccountChannelInput[] | undefined {
  if (!Array.isArray(source.channels)) return undefined;
  if (source.channels.length > 12) errors.channels = 'Add at most 12 communication entries';
  const channels: AccountChannelInput[] = [];
  const seen = new Set<string>();
  source.channels.forEach((item, index) => {
    const row = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
    const raw = String(row.value ?? '').trim().replace(/\s+/g, ' ');
    const contactName = String(row.contactName ?? '').trim().replace(/\s+/g, ' ');
    if (!raw && !contactName) return;
    if (!raw) {
      errors[`channels.${index}.value`] = 'Enter the email or phone';
      return;
    }
    if (contactName && !/^[^\u0000-\u001F\u007F]{1,80}$/.test(contactName)) errors[`channels.${index}.contactName`] = 'Name is not valid';
    const channelType = String(row.channelType ?? '').toUpperCase();
    if (channelType !== 'EMAIL' && channelType !== 'PHONE') {
      errors[`channels.${index}.channelType`] = 'Choose email or phone';
      return;
    }
    if (channelType === 'EMAIL' && !EMAIL_RE.test(raw)) errors[`channels.${index}.value`] = 'Email is not valid';
    if (channelType === 'PHONE' && !PHONE_RE.test(raw)) errors[`channels.${index}.value`] = 'Phone is not valid';
    const valueKey = channelType === 'EMAIL' ? normalizeAccountEmail(raw) : normalizeAccountPhone(raw);
    if (channelType === 'PHONE' && !valueKey) errors[`channels.${index}.value`] = 'Phone is not valid';
    if (!valueKey) return;
    const stamp = `${channelType}:${valueKey}`;
    if (seen.has(stamp)) errors[`channels.${index}.value`] = 'This contact is already in the list';
    seen.add(stamp);
    channels.push({ channelType, contactName: contactName || null, value: channelType === 'EMAIL' ? valueKey : raw, valueKey });
  });
  return channels;
}

export function validateAccountStatus(body: unknown): { isValid: boolean; errors: Record<string, string>; status?: AccountStatus } {
  const source = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const status = String(source.status ?? '');
  if (!ACCOUNT_STATUSES.includes(status as AccountStatus) || status === 'INACTIVE') {
    return { isValid: false, errors: { status: 'Choose a valid lifecycle status' } };
  }
  return { isValid: true, errors: {}, status: status as AccountStatus };
}

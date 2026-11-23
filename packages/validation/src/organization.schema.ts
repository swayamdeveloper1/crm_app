export type OrganizationInput = {
  legalName: string;
  displayName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
  taxIdLabel: string | null;
  taxIdValue: string | null;
  secondaryTaxIdLabel: string | null;
  secondaryTaxIdValue: string | null;
  currencyCode: string;
  timezone: string;
  contactEmail: string;
  contactPhone: string;
  website: string | null;
};

export type OrganizationValidation = {
  isValid: boolean;
  errors: Record<string, string>;
  value?: OrganizationInput;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ().-]{6,28}$/;
const TAX_LABEL_RE = /^[A-Za-z][A-Za-z0-9 ./-]{1,39}$/;
const TAX_VALUE_RE = /^[A-Za-z0-9][A-Za-z0-9 ./-]{2,39}$/;
const TEXT_RE = /^[^\u0000-\u001F\u007F]{2,200}$/;

function currencies(): Set<string> {
  return new Set(Intl.supportedValuesOf('currency'));
}

function timeZones(): Set<string> {
  return new Set(Intl.supportedValuesOf('timeZone'));
}

function isCountryCode(code: string): boolean {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
    return typeof name === 'string' && name.toUpperCase() !== code;
  } catch {
    return false;
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  return trimmed;
}

function optional(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return text(value, max);
}

function digitCount(value: string): number {
  return (value.match(/\d/g) || []).length;
}

export function validateOrganizationPayload(body: unknown): OrganizationValidation {
  const payload = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const legalName = text(payload.legalName, 200);
  const displayName = text(payload.displayName, 200);
  const addressLine1 = text(payload.addressLine1, 200);
  const addressLine2 = optional(payload.addressLine2, 200);
  const city = text(payload.city, 100);
  const region = text(payload.region, 100);
  const postalCode = text(payload.postalCode, 20);
  const countryCode = text(payload.countryCode, 2)?.toUpperCase() ?? null;
  const currencyCode = text(payload.currencyCode, 3)?.toUpperCase() ?? null;
  const timezone = text(payload.timezone, 64);
  const contactEmail = text(payload.contactEmail, 255)?.toLowerCase() ?? null;
  const contactPhone = text(payload.contactPhone, 30);
  const website = optional(payload.website, 255);
  const taxIdLabel = optional(payload.taxIdLabel, 40);
  const taxIdValue = optional(payload.taxIdValue, 40);
  const secondaryTaxIdLabel = optional(payload.secondaryTaxIdLabel, 40);
  const secondaryTaxIdValue = optional(payload.secondaryTaxIdValue, 40);

  if (!legalName || !TEXT_RE.test(legalName)) errors.legalName = 'Legal name is required';
  if (!displayName) errors.displayName = 'Display name is required';
  if (!addressLine1) errors.addressLine1 = 'Address line 1 is required';
  if (addressLine2 === undefined) errors.addressLine2 = 'Address line 2 is too long';
  if (!city) errors.city = 'City is required';
  if (!region) errors.region = 'State or region is required';
  if (!postalCode || postalCode.length > 20) errors.postalCode = 'Postal code is required';
  if (!countryCode || !isCountryCode(countryCode)) errors.countryCode = 'A valid ISO country code is required';
  if (!currencyCode || !currencies().has(currencyCode)) errors.currencyCode = 'A valid ISO currency code is required';
  if (!timezone || !timeZones().has(timezone)) errors.timezone = 'A valid IANA timezone is required';
  if (!contactEmail || !EMAIL_RE.test(contactEmail)) errors.contactEmail = 'A valid business email is required';
  if (!contactPhone || !PHONE_RE.test(contactPhone) || digitCount(contactPhone) < 7 || digitCount(contactPhone) > 15) {
    errors.contactPhone = 'A valid phone number is required';
  }
  if (website === undefined) errors.website = 'Website is too long';
  if (website && !/^https?:\/\/[^\s]+$/i.test(website)) errors.website = 'Website must start with http:// or https://';
  if (taxIdLabel === undefined || (taxIdLabel && !TAX_LABEL_RE.test(taxIdLabel))) errors.taxIdLabel = 'Tax identifier label is invalid';
  if (taxIdValue === undefined || (taxIdValue && !TAX_VALUE_RE.test(taxIdValue))) errors.taxIdValue = 'Tax identifier is invalid';
  if ((taxIdLabel === null) !== (taxIdValue === null)) errors.taxIdValue = 'Enter both the tax identifier label and value';
  if (secondaryTaxIdLabel === undefined || (secondaryTaxIdLabel && !TAX_LABEL_RE.test(secondaryTaxIdLabel))) {
    errors.secondaryTaxIdLabel = 'Second tax identifier label is invalid';
  }
  if (secondaryTaxIdValue === undefined || (secondaryTaxIdValue && !TAX_VALUE_RE.test(secondaryTaxIdValue))) {
    errors.secondaryTaxIdValue = 'Second tax identifier is invalid';
  }
  if ((secondaryTaxIdLabel === null) !== (secondaryTaxIdValue === null)) {
    errors.secondaryTaxIdValue = 'Enter both the second tax identifier label and value';
  }

  if (Object.keys(errors).length > 0) return { isValid: false, errors };
  return {
    isValid: true,
    errors,
    value: {
      legalName: legalName!,
      displayName: displayName!,
      addressLine1: addressLine1!,
      addressLine2: addressLine2 ?? null,
      city: city!,
      region: region!,
      postalCode: postalCode!,
      countryCode: countryCode!,
      taxIdLabel: taxIdLabel ?? null,
      taxIdValue: taxIdValue ?? null,
      secondaryTaxIdLabel: secondaryTaxIdLabel ?? null,
      secondaryTaxIdValue: secondaryTaxIdValue ?? null,
      currencyCode: currencyCode!,
      timezone: timezone!,
      contactEmail: contactEmail!,
      contactPhone: contactPhone!,
      website: website ?? null
    }
  };
}

import { Request } from 'express';
import { OrganizationInput } from '@packages/validation';
import { AppError } from '../../utils/appError';
import { executeTransaction } from '../../services/dbService';
import { recordAudit, requestContext } from '../audit/audit.service';
import { findOrganization, insertOrganization, OrganizationRow, updateOrganization } from './organization.repository';

export type OrganizationProfile = {
  id: string;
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
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
};

function present(row: OrganizationRow): OrganizationProfile {
  return {
    id: row.id,
    legalName: row.legal_name,
    displayName: row.display_name,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    region: row.region,
    postalCode: row.postal_code,
    countryCode: row.country_code,
    taxIdLabel: row.tax_id_label,
    taxIdValue: row.tax_id_value,
    secondaryTaxIdLabel: row.secondary_tax_id_label,
    secondaryTaxIdValue: row.secondary_tax_id_value,
    currencyCode: row.currency_code,
    timezone: row.timezone,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    website: row.website,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function snapshot(profile: OrganizationProfile): Record<string, unknown> {
  const { createdAt, updatedAt, ...fields } = profile;
  return { ...fields, createdAt, updatedAt };
}

export async function getOrganization(): Promise<OrganizationProfile | null> {
  const row = await findOrganization();
  return row ? present(row) : null;
}

export async function createOrganization(input: OrganizationInput, actorId: string, req: Request): Promise<OrganizationProfile> {
  const existing = await findOrganization();
  if (existing) throw new AppError('An organization profile already exists', 409);

  let created: OrganizationProfile;
  try {
    const row = await executeTransaction((client) => insertOrganization(input, actorId, client));
    created = present(row);
  } catch (error) {
    if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505') {
      throw new AppError('An organization profile already exists', 409);
    }
    throw error;
  }

  await recordAudit({
    actorUserId: actorId,
    action: 'organization.created',
    entityType: 'organization_profile',
    entityId: created.id,
    metadata: { before: null, after: snapshot(created) },
    ...requestContext(req)
  });
  return created;
}

export async function editOrganization(input: OrganizationInput, actorId: string, req: Request): Promise<OrganizationProfile> {
  const existing = await findOrganization();
  if (!existing) throw new AppError('Organization profile was not found', 404);
  const before = present(existing);
  const row = await updateOrganization(existing.id, input, actorId);
  const after = present(row);
  await recordAudit({
    actorUserId: actorId,
    action: 'organization.updated',
    entityType: 'organization_profile',
    entityId: after.id,
    metadata: { before: snapshot(before), after: snapshot(after) },
    ...requestContext(req)
  });
  return after;
}

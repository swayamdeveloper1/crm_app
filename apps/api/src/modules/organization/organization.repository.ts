import { PoolClient } from 'pg';
import { query } from '../../config/database';
import { OrganizationInput } from '@packages/validation';

export type OrganizationRow = {
  id: string;
  legal_name: string;
  display_name: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  region: string;
  postal_code: string;
  country_code: string;
  tax_id_label: string | null;
  tax_id_value: string | null;
  secondary_tax_id_label: string | null;
  secondary_tax_id_value: string | null;
  currency_code: string;
  timezone: string;
  contact_email: string;
  contact_phone: string;
  website: string | null;
  created_by: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
};

const COLUMNS = `
  id, legal_name, display_name, address_line1, address_line2, city, region, postal_code, country_code,
  tax_id_label, tax_id_value, secondary_tax_id_label, secondary_tax_id_value,
  currency_code, timezone, contact_email, contact_phone, website,
  created_by, updated_by, created_at, updated_at
`;

export async function findOrganization(): Promise<OrganizationRow | undefined> {
  const result = await query<OrganizationRow>(`SELECT ${COLUMNS} FROM organization_profile LIMIT 1`);
  return result.rows[0];
}

export async function insertOrganization(input: OrganizationInput, actorId: string, client: PoolClient): Promise<OrganizationRow> {
  const result = await client.query<OrganizationRow>(
    `INSERT INTO organization_profile (
      legal_name, display_name, address_line1, address_line2, city, region, postal_code, country_code,
      tax_id_label, tax_id_value, secondary_tax_id_label, secondary_tax_id_value,
      currency_code, timezone, contact_email, contact_phone, website, created_by, updated_by
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, $12,
      $13, $14, $15, $16, $17, $18, $18
    )
    RETURNING ${COLUMNS}`,
    values(input, actorId)
  );
  return result.rows[0];
}

export async function updateOrganization(id: string, input: OrganizationInput, actorId: string): Promise<OrganizationRow> {
  const result = await query<OrganizationRow>(
    `UPDATE organization_profile SET
      legal_name = $1,
      display_name = $2,
      address_line1 = $3,
      address_line2 = $4,
      city = $5,
      region = $6,
      postal_code = $7,
      country_code = $8,
      tax_id_label = $9,
      tax_id_value = $10,
      secondary_tax_id_label = $11,
      secondary_tax_id_value = $12,
      currency_code = $13,
      timezone = $14,
      contact_email = $15,
      contact_phone = $16,
      website = $17,
      updated_by = $18,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = $19
    RETURNING ${COLUMNS}`,
    [...values(input, actorId), id]
  );
  return result.rows[0];
}

function values(input: OrganizationInput, actorId: string): unknown[] {
  return [
    input.legalName,
    input.displayName,
    input.addressLine1,
    input.addressLine2,
    input.city,
    input.region,
    input.postalCode,
    input.countryCode,
    input.taxIdLabel,
    input.taxIdValue,
    input.secondaryTaxIdLabel,
    input.secondaryTaxIdValue,
    input.currencyCode,
    input.timezone,
    input.contactEmail,
    input.contactPhone,
    input.website,
    actorId
  ];
}

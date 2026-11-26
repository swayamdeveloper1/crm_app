import dotenv from 'dotenv';
import path from 'path';
import { Client } from 'pg';
import { validateOrganizationPayload } from '@packages/validation';

const ACCEPT_DATABASE = 'crm_accept_phase1';
const FORBIDDEN_DATABASES = new Set(['crm_dev', 'crm_test', 'staging', 'production']);

dotenv.config({ path: path.resolve(__dirname, '../../.env.accept.local') });

function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\/+/, ''));
}

function assertAcceptDatabaseUrl(): string {
  const nodeEnv = (process.env.NODE_ENV || '').toLowerCase();
  if (nodeEnv === 'staging' || nodeEnv === 'production') {
    throw new Error('Acceptance organization setup refused. NODE_ENV must not be staging or production.');
  }

  const raw = process.env.TEST_DATABASE_URL || '';
  if (!raw) {
    throw new Error('Acceptance organization setup refused. Set TEST_DATABASE_URL to local crm_accept_phase1.');
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Acceptance organization setup refused. TEST_DATABASE_URL is not a valid connection string.');
  }

  const database = databaseName(url);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!local || url.port !== '5433' || database !== ACCEPT_DATABASE || FORBIDDEN_DATABASES.has(database)) {
    throw new Error('Acceptance organization setup refused. TEST_DATABASE_URL must use localhost or 127.0.0.1, port 5433, and database crm_accept_phase1.');
  }
  return raw;
}

const acceptanceProfile = {
  legalName: 'Local CRM Profile',
  displayName: 'Local CRM',
  addressLine1: '1 Test Street',
  addressLine2: '',
  city: 'Dubai',
  region: 'Dubai',
  postalCode: '00000',
  countryCode: 'AE',
  taxIdLabel: 'VAT',
  taxIdValue: 'VAT100200',
  secondaryTaxIdLabel: '',
  secondaryTaxIdValue: '',
  currencyCode: 'INR',
  timezone: 'Asia/Dubai',
  contactEmail: 'office@swayam.com',
  contactPhone: '+971 4 000 0000',
  website: 'https://example.com'
};

async function ensureAcceptOrganization(): Promise<void> {
  const connectionString = assertAcceptDatabaseUrl();
  const validation = validateOrganizationPayload(acceptanceProfile);
  if (!validation.isValid || !validation.value) {
    throw new Error('Acceptance organization setup refused. The test profile failed organization validation.');
  }
  const input = validation.value;
  const client = new Client({ connectionString });
  await client.connect();
  let started = false;
  try {
    const current = await client.query<{ name: string }>('SELECT current_database() AS name');
    if (current.rows[0]?.name !== ACCEPT_DATABASE) {
      throw new Error('Acceptance organization setup refused because the connection is not crm_accept_phase1.');
    }

    const existing = await client.query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
    if (existing.rows[0]) {
      console.log(`Organization profile already present on ${ACCEPT_DATABASE} with currency ${existing.rows[0].currency_code}.`);
      return;
    }

    const admin = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'admin@swayam.com' AND is_active = TRUE`
    );
    if (admin.rowCount !== 1) {
      throw new Error('Acceptance organization setup refused. The active admin account was not found.');
    }

    await client.query('BEGIN');
    started = true;
    await client.query(
      `INSERT INTO organization_profile (
        legal_name, display_name, address_line1, address_line2, city, region, postal_code, country_code,
        tax_id_label, tax_id_value, secondary_tax_id_label, secondary_tax_id_value,
        currency_code, timezone, contact_email, contact_phone, website, created_by, updated_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12,
        $13, $14, $15, $16, $17, $18, $18
      )`,
      [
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
        admin.rows[0].id
      ]
    );
    await client.query('COMMIT');
    started = false;
    console.log(`Organization profile created on ${ACCEPT_DATABASE} with currency ${input.currencyCode}.`);
  } catch (error) {
    if (started) await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  ensureAcceptOrganization().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Acceptance organization setup refused.');
    process.exit(1);
  });
}

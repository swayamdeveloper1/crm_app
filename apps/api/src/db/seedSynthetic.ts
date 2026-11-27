import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { Client } from 'pg';
import { assertConnectedCrmDev, assertLocalCrmDevUrl } from './devDatabaseGuard';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

/** Target volumes — every transactional CRM table gets 50+ rows spanning ~3 years. */
const VOLUME = {
  accounts: 60,
  contactsPerAccountMin: 2,
  projects: 55,
  enquiries: 60,
  opportunities: 55,
  quotations: 55,
  activities: 90,
  tasks: 80,
  visits: 55,
  complaints: 55,
  documents: 55,
  productInterests: 55,
  competitors: 55,
  notifications: 60,
  savedReports: 55,
  products: 55
} as const;

const YEARS = 3;
const MARKER = 'synth volume seed v5';
const REPLACE = process.argv.includes('--replace');
const LIVE = process.argv.includes('--live');
/** Minimum won deals placed into each financial year so the year picker has charts. */
const WINS_PER_FY = 8;

/** Extra sales executives on the manager's team (existing SALES_EXECUTIVE role only — no role edits). */
const EXTRA_SALES_EXECS = [
  { email: 'sales2@swayam.com', name: 'Sales2', password: 'Sales2@12345', login: 'sales2' },
  { email: 'sales3@swayam.com', name: 'Sales3', password: 'Sales3@12345', login: 'sales3' },
  { email: 'sales4@swayam.com', name: 'Sales4', password: 'Sales4@12345', login: 'sales4' }
] as const;

type OwnerRef = { id: string; team_id: string | null };

type Lifecycle = 'PROSPECT' | 'QUALIFIED' | 'CUSTOMER' | 'INACTIVE';
type EnquiryStatus = 'NEW' | 'ASSIGNED' | 'CONTACTED' | 'QUALIFIED' | 'NOT_QUALIFIED' | 'CONVERTED' | 'CLOSED';
type Stage = 'QUALIFICATION' | 'NEEDS_ANALYSIS' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
type ProjectStatus = 'PLANNED' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
type QuoteStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
type ComplaintStatus = 'NEW' | 'IN_PROGRESS' | 'WAITING' | 'RESOLVED' | 'CLOSURE_REQUESTED' | 'CLOSED' | 'REOPENED';

const CITIES: Array<[string, string, string]> = [
  ['Mumbai', 'Maharashtra', '400001'], ['Pune', 'Maharashtra', '411001'], ['Nagpur', 'Maharashtra', '440001'],
  ['Bengaluru', 'Karnataka', '560001'], ['Mysuru', 'Karnataka', '570001'], ['Hubballi', 'Karnataka', '580001'],
  ['Chennai', 'Tamil Nadu', '600001'], ['Coimbatore', 'Tamil Nadu', '641001'], ['Madurai', 'Tamil Nadu', '625001'],
  ['Hyderabad', 'Telangana', '500001'], ['Warangal', 'Telangana', '506001'],
  ['Ahmedabad', 'Gujarat', '380001'], ['Surat', 'Gujarat', '395001'], ['Vadodara', 'Gujarat', '390001'],
  ['Jaipur', 'Rajasthan', '302001'], ['Jodhpur', 'Rajasthan', '342001'], ['Udaipur', 'Rajasthan', '313001'],
  ['Indore', 'Madhya Pradesh', '452001'], ['Bhopal', 'Madhya Pradesh', '462001'],
  ['Kochi', 'Kerala', '682001'], ['Thiruvananthapuram', 'Kerala', '695001'],
  ['Kolkata', 'West Bengal', '700001'], ['Howrah', 'West Bengal', '711101'],
  ['Lucknow', 'Uttar Pradesh', '226001'], ['Noida', 'Uttar Pradesh', '201301'], ['Kanpur', 'Uttar Pradesh', '208001'],
  ['Chandigarh', 'Chandigarh', '160001'], ['Dehradun', 'Uttarakhand', '248001'], ['Guwahati', 'Assam', '781001']
];

const INDUSTRIES: Array<[string, string]> = [
  ['SYNTH_MFG', 'Manufacturing'], ['SYNTH_IT', 'Information Technology'], ['SYNTH_HEALTH', 'Healthcare'],
  ['SYNTH_EDU', 'Education'], ['SYNTH_RETAIL', 'Retail'], ['SYNTH_HOSP', 'Hospitality'],
  ['SYNTH_INFRA', 'Infrastructure'], ['SYNTH_LOG', 'Logistics'], ['SYNTH_REAL', 'Real estate'],
  ['SYNTH_ENERGY', 'Renewable energy'], ['SYNTH_PROF', 'Professional services'], ['SYNTH_AUTO', 'Automotive'],
  ['SYNTH_FOOD', 'Food processing'], ['SYNTH_WARE', 'Warehousing'], ['SYNTH_TELE', 'Telecommunications']
];

const COMPANY_PREFIX = [
  'Vindhya', 'Kaveri', 'Narmada', 'Godavari', 'Malabar', 'Aravalli', 'Tapti', 'Yamuna', 'Surya', 'Deccan',
  'Nilgiri', 'Hooghly', 'Brahmaputra', 'Sabarmati', 'Cauvery', 'Tungabhadra', 'Chambal', 'Periyar', 'Krishna', 'Mahanadi',
  'Ganga', 'Indus', 'Saraswati', 'Alaknanda', 'Bhagirathi', 'Mandakini', 'Shipra', 'Betwa', 'Ken', 'Son'
];
const COMPANY_SUFFIX = [
  'Steel Works', 'Circuits', 'Care', 'Scholars', 'Bazaar', 'Residency', 'Bridgeworks', 'Freight', 'Estates', 'Ridge Power',
  'Ledger', 'Motors', 'Foods', 'Warehouses', 'Telecom', 'Mills', 'Clinics', 'Academy', 'Foundry', 'Labs',
  'Plaza', 'Park', 'Yard', 'Hub', 'Works', 'Systems', 'Solutions', 'Industries', 'Projects', 'Services'
];

const PEOPLE = [
  ['Asha Menon', 'Plant Head', 'DECISION_MAKER'],
  ['Rakesh Iyer', 'Purchase Manager', 'APPROVER'],
  ['Neha Kulkarni', 'Site Engineer', 'INFLUENCER'],
  ['Vikram Desai', 'Operations Lead', 'END_USER'],
  ['Priya Nair', 'Administrator', 'INFLUENCER'],
  ['Arjun Shah', 'Finance Controller', 'APPROVER']
] as const;

const INTERESTS: Array<[string, string]> = [
  ['PIPING', 'CPVC'], ['PIPING', 'UPVC'], ['PIPING', 'HDPE'], ['PIPING', 'GI Pipes'], ['PIPING', 'MS Pipes'], ['PIPING', 'SS Pipes'],
  ['FITTINGS', 'Elbows'], ['FITTINGS', 'Tees'], ['FITTINGS', 'Reducers'], ['FITTINGS', 'Couplers'], ['FITTINGS', 'Flanges'],
  ['VALVES', 'Butterfly'], ['VALVES', 'Gate'], ['VALVES', 'Ball'], ['VALVES', 'Globe'],
  ['SAFETY', 'Helmets'], ['SAFETY', 'Safety Vests'], ['SAFETY', 'Gloves'], ['SAFETY', 'Goggles'], ['SAFETY', 'Shoes'],
  ['PLUMBING_FIXTURES', 'Water Closets'], ['PLUMBING_FIXTURES', 'Wash Basins'], ['PLUMBING_FIXTURES', 'Faucets'],
  ['PLUMBING_FIXTURES', 'Showers'], ['PLUMBING_FIXTURES', 'Flush Systems']
];

const REPORT_TEMPLATES = [
  'sales_booked', 'opportunity_pipeline', 'won_lost', 'enquiries', 'quotations', 'tasks_followups'
];

const SOURCES = ['WEBSITE', 'REFERRAL', 'CALL', 'EMAIL', 'EXHIBITION', 'SOCIAL', 'PARTNER', 'OTHER'];
const CATEGORIES = ['PRODUCT', 'SERVICE', 'PROJECT', 'PRICING', 'OTHER'];
const CLOSE_REASONS = ['NO_REQUIREMENT', 'BUDGET', 'COMPETITOR', 'NO_RESPONSE', 'DUPLICATE', 'INVALID', 'OTHER'];
const LOSS_REASONS = ['PRICE', 'COMPETITOR', 'NO_BUDGET', 'NO_DECISION', 'TIMING', 'PROJECT_CANCELLED', 'OTHER'];
const OPEN_STAGES: Stage[] = ['QUALIFICATION', 'NEEDS_ANALYSIS', 'PROPOSAL', 'NEGOTIATION'];
const QUOTE_STATUSES: QuoteStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED'];
const COMPLAINT_STATUSES: ComplaintStatus[] = ['NEW', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED', 'REOPENED'];
const COMPLAINT_CATS = ['PRODUCT', 'DELIVERY', 'INSTALLATION', 'QUALITY', 'SUPPORT', 'BILLING'];
const COMPLAINT_PRIOS = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const PROJECT_STATUSES: ProjectStatus[] = ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
const ACTIVITY_TYPES = ['CALL', 'EMAIL', 'MEETING', 'NOTE'];
const VISIT_TYPES = ['SITE', 'OFFICE', 'FOLLOW_UP', 'TECHNICAL', 'COMPLAINT'];
const VISIT_STATUSES = ['PLANNED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'];
const TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const LIFECYCLES: Lifecycle[] = ['PROSPECT', 'QUALIFIED', 'CUSTOMER', 'CUSTOMER', 'CUSTOMER', 'INACTIVE'];

class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (1664525 * this.state + 1013904223) >>> 0;
    return this.state / 0x100000000;
  }
  int(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.length - 1)];
  }
  bool(p = 0.5): boolean {
    return this.next() < p;
  }
}

function keyOf(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isoTs(d: Date): string {
  return d.toISOString();
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addHours(base: Date, hours: number): Date {
  return new Date(base.getTime() + hours * 3600_000);
}

function cents(quantity: number, rate: number, discountPct: number, taxRate: number) {
  const subtotal = Math.round(quantity * rate * 100) / 100;
  const discount = Math.round(subtotal * discountPct) / 100;
  const taxable = Math.round((subtotal - discount) * 100) / 100;
  const tax = Math.round(taxable * taxRate) / 100;
  const total = Math.round((taxable + tax) * 100) / 100;
  return { subtotal, discount, tax, total };
}

async function one<T extends Record<string, unknown>>(client: Client, sql: string, params: unknown[] = []): Promise<T> {
  const result = await client.query<T>(sql, params);
  const row = result.rows[0];
  if (!row) throw new Error(`Expected a database row for: ${sql.split('\n')[0].slice(0, 120)}`);
  return row;
}

async function ensureOrganizationProfile(client: Client, adminId: string): Promise<string> {
  const existing = await client.query<{ currency_code: string }>('SELECT currency_code FROM organization_profile LIMIT 1');
  if (existing.rows[0]) return existing.rows[0].currency_code;
  await client.query(`
    INSERT INTO organization_profile (
      legal_name, display_name, address_line1, address_line2, city, region, postal_code, country_code,
      tax_id_label, tax_id_value, secondary_tax_id_label, secondary_tax_id_value,
      currency_code, timezone, contact_email, contact_phone, website, created_by, updated_by
    ) VALUES (
      'Swayam Solutions Pvt Ltd', 'Swayam Solutions', '12 Industrial Estate', NULL,
      'Pune', 'Maharashtra', '411001', 'IN',
      'GSTIN', '27AAAAA0000A1Z5', NULL, NULL,
      'INR', 'Asia/Kolkata', 'admin@swayam.com', '+91-2000000000', 'https://example.swayam.local',
      $1, $1
    )
  `, [adminId]);
  return 'INR';
}

/** Creates/updates sales2–sales4 with the existing SALES_EXECUTIVE role on the manager's team. Does not alter role definitions. */
async function ensureExtraSalesExecutives(client: Client, manager: OwnerRef): Promise<OwnerRef[]> {
  if (!manager.team_id) throw new Error('Synthetic seed stopped. Manager has no team for sales executives.');
  const role = await one<{ id: string }>(client, `SELECT id FROM roles WHERE code = 'SALES_EXECUTIVE'`);
  const executives: OwnerRef[] = [];
  for (const exec of EXTRA_SALES_EXECS) {
    const passwordHash = await bcrypt.hash(exec.password, 10);
    const user = await one<{ id: string }>(client, `
      INSERT INTO users (full_name, email, login_name, password_hash, is_active, team_id, manager_user_id)
      VALUES ($1, $2, $3, $4, TRUE, $5, $6)
      ON CONFLICT (email) DO UPDATE
      SET full_name = EXCLUDED.full_name,
          login_name = EXCLUDED.login_name,
          password_hash = EXCLUDED.password_hash,
          is_active = TRUE,
          team_id = EXCLUDED.team_id,
          manager_user_id = EXCLUDED.manager_user_id,
          updated_at = CURRENT_TIMESTAMP
      RETURNING id
    `, [exec.name, exec.email, exec.login, passwordHash, manager.team_id, manager.id]);
    await client.query('DELETE FROM user_roles WHERE user_id = $1', [user.id]);
    await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [user.id, role.id]);
    await client.query(
      `INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET team_id = EXCLUDED.team_id`,
      [manager.team_id, user.id]
    );
    executives.push({ id: user.id, team_id: manager.team_id });
  }
  return executives;
}

function resolveSeedTarget(): { connectionString: string; databaseLabel: string; requireCrmDev: boolean } {
  if (!LIVE) {
    const url = assertLocalCrmDevUrl();
    return { connectionString: url.toString(), databaseLabel: 'crm_dev', requireCrmDev: true };
  }
  if (process.env.CONFIRM_LIVE_SEED !== 'YES') {
    throw new Error('Live seed refused. Set CONFIRM_LIVE_SEED=YES and pass --live --replace.');
  }
  const raw = process.env.LIVE_DATABASE_URL || '';
  if (!raw) throw new Error('Live seed refused. Set LIVE_DATABASE_URL to the Supabase/Postgres origin URL.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Live seed refused. LIVE_DATABASE_URL is not a valid connection string.');
  }
  if (!url.hostname.includes('supabase.co') && !url.hostname.includes('swayam')) {
    throw new Error('Live seed refused. LIVE_DATABASE_URL host is not an approved live CRM database.');
  }
  return { connectionString: url.toString(), databaseLabel: url.pathname.replace(/^\//, '') || 'postgres', requireCrmDev: false };
}

async function clearBusiness(client: Client): Promise<void> {
  const order = [
    'saved_reports',
    'product_interests',
    'competitor_observations',
    'documents',
    'notifications',
    'complaint_sla_notices',
    'complaint_events',
    'task_events',
    'tasks',
    'visits',
    'activities',
    'complaints',
    'quotation_decisions',
    'quotation_lines'
  ];
  for (const table of order) {
    await client.query(`DELETE FROM ${table}`);
  }
  await client.query('UPDATE quotations SET previous_quotation_id = NULL');
  await client.query('DELETE FROM quotations');
  await client.query('DELETE FROM opportunity_stage_events');
  await client.query('UPDATE enquiries SET opportunity_id = NULL');
  await client.query('UPDATE opportunities SET enquiry_id = NULL');
  await client.query('DELETE FROM opportunities');
  await client.query('DELETE FROM enquiries');
  await client.query('DELETE FROM account_channels');
  await client.query('DELETE FROM projects');
  await client.query('DELETE FROM contacts');
  await client.query('DELETE FROM accounts');
  await client.query(`DELETE FROM products WHERE code LIKE 'SYNTH-%' OR code LIKE 'DEMO-%'`);
}

async function ensureProducts(
  client: Client,
  adminId: string,
  when: Date,
  count: number
): Promise<Array<{ id: string; name: string; unit_id: string; price: string; rate: string }>> {
  const unit = await one<{ id: string }>(client, `SELECT id FROM units WHERE code = 'EA'`);
  const hour = await one<{ id: string }>(client, `SELECT id FROM units WHERE code = 'HR'`);
  const tax = await one<{ id: string; rate: string }>(client, `SELECT id, rate::text AS rate FROM tax_categories WHERE code = 'STANDARD'`);
  const productCat = await one<{ id: string }>(client, `SELECT id FROM product_categories WHERE code = 'PRODUCT'`);
  const serviceCat = await one<{ id: string }>(client, `SELECT id FROM product_categories WHERE code = 'SERVICE'`);
  const names = [
    'MS Pipe 50mm', 'SS Pipe 40mm', 'CPVC Pipe 25mm', 'HDPE Coil 32mm', 'Gate Valve 50mm', 'Ball Valve 25mm',
    'Butterfly Valve 100mm', 'Flange Set 50NB', 'Elbow 90 40mm', 'Tee Equal 32mm', 'Reducer 50x32', 'Coupler 25mm',
    'Safety Helmet', 'Safety Vest', 'Industrial Gloves', 'Site Goggles', 'Safety Shoes', 'Wash Basin Set',
    'Water Closet', 'Faucet Chrome', 'Shower Kit', 'Flush System', 'Installation Day', 'Commissioning Visit',
    'Preventive Service', 'Emergency Callout', 'Cable Tray 100mm', 'Junction Box', 'Control Panel Face',
    'Drive Cabinet Kit', 'Inverter Yard Kit', 'Lighting Luminaire', 'Sprinkler Head', 'Rack Bracket',
    'Pressure Gauge', 'Flow Meter', 'Seal Kit', 'Gasket Pack', 'Anchor Bolt Set', 'Cable Gland Pack',
    'Terminal Block', 'Sensor Probe', 'Actuator Assembly', 'Filter Cartridge', 'Pump Coupling',
    'Base Frame', 'Guard Rail Section', 'Platform Grating', 'Site Survey Day', 'As-built Drawing Pack',
    'Training Session', 'Spare Parts Kit', 'Lubricant Pack', 'Calibration Visit', 'Shutdown Support'
  ];
  for (let i = 0; i < count; i += 1) {
    const service = i % 7 === 0;
    const code = `SYNTH-${String(i + 1).padStart(3, '0')}`;
    const name = names[i % names.length] + (i >= names.length ? ` ${Math.floor(i / names.length) + 1}` : '');
    const price = service ? 2500 + (i % 10) * 250 : 180 + (i % 20) * 95;
    await client.query(`
      INSERT INTO products (code, name, description, category_id, unit_id, tax_category_id, default_price, created_by, updated_by, created_at, updated_at)
      VALUES ($1,$2,'Synthetic catalogue item',$3,$4,$5,$6,$7,$7,$8,$8)
      ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, default_price = EXCLUDED.default_price, is_active = TRUE, updated_at = EXCLUDED.updated_at
    `, [code, name, service ? serviceCat.id : productCat.id, service ? hour.id : unit.id, tax.id, price, adminId, isoTs(when)]);
  }
  return (await client.query<{ id: string; name: string; unit_id: string; price: string; rate: string }>(`
    SELECT p.id, p.name, p.unit_id, p.default_price::text AS price, t.rate::text AS rate
    FROM products p JOIN tax_categories t ON t.id = p.tax_category_id
    WHERE p.is_active = TRUE AND p.code LIKE 'SYNTH-%'
    ORDER BY p.code
  `)).rows;
}

function priceLines(
  products: Array<{ id: string; name: string; unit_id: string; price: string; rate: string }>,
  rng: Rng,
  status: QuoteStatus
) {
  const count = rng.int(1, Math.min(3, products.length));
  const start = rng.int(0, Math.max(0, products.length - count));
  const chosen = products.slice(start, start + count);
  const lines = chosen.map((product, index) => {
    const quantity = index === 0 ? rng.int(1, 5) : rng.int(1, 3);
    const discountPct = status === 'REJECTED' ? 0 : rng.pick([0, 5, 8, 10]);
    const amounts = cents(quantity, Number(product.price), discountPct, Number(product.rate));
    return {
      productId: product.id,
      description: product.name,
      quantity: quantity.toFixed(3),
      unitId: product.unit_id,
      rate: Number(product.price).toFixed(2),
      discountPct: discountPct.toFixed(2),
      taxRate: Number(product.rate).toFixed(3),
      subtotal: amounts.subtotal.toFixed(2),
      discount: amounts.discount.toFixed(2),
      tax: amounts.tax.toFixed(2),
      total: amounts.total.toFixed(2),
      subtotalNumber: amounts.subtotal,
      discountNumber: amounts.discount,
      taxNumber: amounts.tax,
      totalNumber: amounts.total
    };
  });
  return {
    lines,
    subtotal: lines.reduce((sum, line) => sum + line.subtotalNumber, 0).toFixed(2),
    discount: lines.reduce((sum, line) => sum + line.discountNumber, 0).toFixed(2),
    tax: lines.reduce((sum, line) => sum + line.taxNumber, 0).toFixed(2),
    total: lines.reduce((sum, line) => sum + line.totalNumber, 0).toFixed(2)
  };
}

async function seed(): Promise<void> {
  const target = resolveSeedTarget();
  const client = new Client({
    connectionString: target.connectionString,
    // Supabase pooler/origin presents a chain Node does not trust by default.
    ...(LIVE ? { ssl: { rejectUnauthorized: false } } : {})
  });
  await client.connect();
  try {
    if (target.requireCrmDev) await assertConnectedCrmDev(client);

    const existing = await client.query<{ n: number; synth: number }>(`
      SELECT COUNT(*)::int AS n,
             COUNT(*) FILTER (WHERE display_name_key LIKE 'synth %')::int AS synth
      FROM accounts
    `);
    const marker = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'business.seed' AND metadata->>'marker' = $1`,
      [MARKER]
    );
    if (!REPLACE && marker.rows[0].n > 0 && existing.rows[0].synth >= VOLUME.accounts) {
      console.log('Volume synthetic dataset already present. Pass --replace to rebuild.');
      return;
    }
    if (!REPLACE && existing.rows[0].n > 0) {
      throw new Error('Synthetic seed stopped. Database already has business accounts. Re-run with --replace to wipe business data and rebuild.');
    }

    const manager = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'manager@swayam.com' AND is_active = TRUE`);
    if (!manager.team_id) throw new Error('Synthetic seed stopped. The sales manager has no preserved team.');
    // Ensure extra executives before the user/role fingerprint so the seed does not look like it mutated roles.
    const extraExecs = await ensureExtraSalesExecutives(client, manager);

    const beforeUsers = await client.query<{ signature: string }>(`
      SELECT md5(string_agg(u.id::text || '|' || u.email || '|' || u.password_hash || '|' || COALESCE((SELECT string_agg(ur.role_id::text, ',' ORDER BY ur.role_id) FROM user_roles ur WHERE ur.user_id = u.id), ''), E'\n' ORDER BY u.id)) AS signature
      FROM users u
    `);
    const beforeRoles = await client.query<{ signature: string }>(`
      SELECT md5(string_agg(row_signature, E'\n' ORDER BY row_signature)) AS signature
      FROM (
        SELECT r.id::text || '|' || r.code || '|' || COALESCE(string_agg(p.code || ':' || rp.scope, ',' ORDER BY p.code), '') AS row_signature
        FROM roles r
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id
        GROUP BY r.id
      ) signed
    `);

    await client.query('BEGIN');
    if (REPLACE) await clearBusiness(client);

    const sales = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'sales1@swayam.com' AND is_active = TRUE`);
    const engineer = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'engineer@swayam.com' AND is_active = TRUE`);
    const admin = await one<{ id: string }>(client, `SELECT id FROM users WHERE email = 'admin@swayam.com' AND is_active = TRUE`);
    if (!sales.team_id) throw new Error('Synthetic seed stopped. sales1 has no preserved team.');
    // Four sales executives total — each owns a share of the synthetic pipeline for manager reviews.
    const executives: OwnerRef[] = [sales, ...extraExecs];
    if (executives.length < 4) throw new Error('Synthetic seed stopped. Expected four sales executives.');

    const currency = await ensureOrganizationProfile(client, admin.id);
    const terms = (await one<{ id: string }>(client, `SELECT id FROM quotation_terms WHERE code = 'STANDARD'`)).id;
    const prospectType = await one<{ id: string; label: string }>(client, `SELECT id, label FROM account_types WHERE code = 'PROSPECT'`);
    const customerType = await one<{ id: string; label: string }>(client, `SELECT id, label FROM account_types WHERE code = 'CUSTOMER'`);
    const normalPriority = (await one<{ id: string }>(client, `SELECT id FROM task_priorities WHERE code = 'NORMAL'`)).id;
    const highPriority = (await one<{ id: string }>(client, `SELECT id FROM task_priorities WHERE code = 'HIGH'`)).id;
    const urgentPriority = (await one<{ id: string }>(client, `SELECT id FROM task_priorities WHERE code = 'URGENT'`)).id;

    const end = new Date();
    const start = addDays(end, -Math.floor(YEARS * 365.25));
    const spanDays = Math.max(1, Math.floor((end.getTime() - start.getTime()) / 86_400_000));
    const rng = new Rng(20231127);
    const anchorFor = (index: number, total: number, jitter = 12) => {
      const base = Math.floor((index / Math.max(total - 1, 1)) * spanDays);
      const day = Math.min(spanDays, Math.max(0, base + rng.int(-jitter, jitter)));
      return addHours(addDays(start, day), rng.int(8, 18));
    };

    for (const [code, label] of INDUSTRIES) {
      await client.query('INSERT INTO industries (code, label) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING', [code, label]);
    }
    const products = await ensureProducts(client, admin.id, start, VOLUME.products);
    if (products.length < 50) throw new Error('Synthetic catalogue did not reach 50 products.');

    type Acc = {
      id: string;
      contactId: string;
      contactIds: string[];
      projectId: string | null;
      enquiryId: string;
      opportunityId: string | null;
      complaintId: string | null;
      quoteId: string | null;
      owner: OwnerRef;
      city: string;
      when: Date;
      lifecycle: Lifecycle;
      enquiryStatus: EnquiryStatus;
      title: string;
      value: number;
    };

    const rows: Acc[] = [];
    for (let i = 0; i < VOLUME.accounts; i += 1) {
      const when = anchorFor(i, VOLUME.accounts);
      const industry = INDUSTRIES[i % INDUSTRIES.length];
      const city = CITIES[i % CITIES.length];
      const lifecycle = LIFECYCLES[i % LIFECYCLES.length];
      // Round-robin across sales1–sales4 so each executive has their own book for manager performance.
      const owner = executives[i % executives.length];
      const name = `${COMPANY_PREFIX[i % COMPANY_PREFIX.length]} ${COMPANY_SUFFIX[i % COMPANY_SUFFIX.length]} ${i + 1}`;
      const industryRow = await one<{ id: string; label: string }>(client, 'SELECT id, label FROM industries WHERE code = $1', [industry[0]]);
      const accountType = lifecycle === 'CUSTOMER' || lifecycle === 'INACTIVE' ? customerType : prospectType;
      const email = `office.${i + 1}@${keyOf(name).replace(/\s+/g, '-')}.example`;
      const phone = `+91-9${String(100000000 + i).slice(-9)}`;
      const phoneKey = phone.replace(/\D/g, '');
      const account = await one<{ id: string }>(client, `
        INSERT INTO accounts (
          account_code, legal_name, display_name, account_type, industry, lifecycle_status, primary_email, primary_phone,
          billing_line1, city, state, postal_code, country_code, owner_user_id, team_id, notes,
          legal_name_key, display_name_key, email_key, phone_key, industry_id, account_type_id,
          is_active, deactivated_at, created_by, updated_by, created_at, updated_at
        ) VALUES (
          'ACC-' || LPAD(nextval('account_code_seq')::text, 6, '0'),
          $1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'IN',$11,$12,$13,
          $14,$15,$16,$17,$18,$19,$20, CASE WHEN $20 THEN NULL ELSE $21::timestamptz END, $11,$11,$21,$21
        ) RETURNING id
      `, [
        name, accountType.label, industryRow.label, lifecycle, email, phone,
        `${10 + (i % 80)} Industrial Estate`, city[0], city[1], city[2], owner.id, owner.team_id,
        'Synthetic fictional account for local development across a three-year history.',
        keyOf(name), `synth ${keyOf(name)}`, email.toLowerCase(), phoneKey, industryRow.id, accountType.id,
        lifecycle !== 'INACTIVE', isoTs(when)
      ]);
      await client.query(
        `INSERT INTO account_channels (account_id, channel_type, value, value_key, sort_order, created_at)
         VALUES ($1,'EMAIL',$2,$3,0,$6), ($1,'PHONE',$4,$5,1,$6)`,
        [account.id, email, email.toLowerCase(), phone, phoneKey, isoTs(when)]
      );

      const contactCount = VOLUME.contactsPerAccountMin + (i % 2);
      const contactIds: string[] = [];
      let primaryId = '';
      for (let c = 0; c < contactCount; c += 1) {
        const person = PEOPLE[c % PEOPLE.length];
        const local = person[0].toLowerCase().replace(/[^a-z]+/g, '.');
        const contactEmail = `${local}.${i + 1}.${c + 1}@example.com`;
        const mobile = `+91-8${String(200000000 + i * 10 + c).slice(-9)}`;
        const created = await one<{ id: string }>(client, `
          INSERT INTO contacts (account_id, full_name, designation, email, mobile, buying_role, is_primary, email_key, mobile_key, notes, created_by, updated_by, created_at, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Synthetic fictional contact',$10,$10,$11,$11) RETURNING id
        `, [account.id, person[0], person[1], contactEmail, mobile, person[2], c === 0, contactEmail, mobile.replace(/\D/g, ''), owner.id, isoTs(addDays(when, c))]);
        if (c === 0) primaryId = created.id;
        contactIds.push(created.id);
      }

      rows.push({
        id: account.id,
        contactId: primaryId,
        contactIds,
        projectId: null,
        enquiryId: '',
        opportunityId: null,
        complaintId: null,
        quoteId: null,
        owner,
        city: city[0],
        when,
        lifecycle,
        enquiryStatus: 'NEW',
        title: '',
        value: 0
      });
    }

    // Projects for first VOLUME.projects accounts
    for (let i = 0; i < VOLUME.projects; i += 1) {
      const row = rows[i];
      const status = PROJECT_STATUSES[i % PROJECT_STATUSES.length];
      const startDate = addDays(row.when, rng.int(5, 40));
      const endDate = addDays(startDate, rng.int(60, 240));
      const projectName = `${row.city} site package ${i + 1}`;
      const project = await one<{ id: string }>(client, `
        INSERT INTO projects (
          project_code, account_id, name, name_key, description, status, city, state, postal_code, country_code,
          start_date, expected_end_date, actual_end_date, primary_contact_id, owner_user_id, team_id, created_by, updated_by, created_at, updated_at
        ) VALUES (
          'PRJ-' || LPAD(nextval('project_code_seq')::text, 6, '0'),
          $1,$2,$3,'Synthetic fictional project',$4::varchar,$5,
          (SELECT state FROM accounts WHERE id = $1),
          (SELECT postal_code FROM accounts WHERE id = $1),
          'IN',$6,$7, CASE WHEN $4::text = 'COMPLETED' THEN $8::date ELSE NULL END,
          $9,$10,$11,$10,$10,$12,$12
        ) RETURNING id
      `, [
        row.id, projectName, keyOf(projectName), status, row.city,
        isoDate(startDate), isoDate(endDate), isoDate(addDays(endDate, -rng.int(1, 20))),
        row.contactId, row.owner.id, row.owner.team_id, isoTs(addDays(row.when, 3))
      ]);
      row.projectId = project.id;
    }

    // Enquiries for every account
    for (let i = 0; i < VOLUME.enquiries; i += 1) {
      const row = rows[i];
      const roll = i % 10;
      let status: EnquiryStatus;
      if (i < VOLUME.opportunities) status = 'CONVERTED';
      else if (roll < 2) status = 'NEW';
      else if (roll < 4) status = 'ASSIGNED';
      else if (roll < 6) status = 'CONTACTED';
      else if (roll < 7) status = 'QUALIFIED';
      else if (roll < 8) status = 'NOT_QUALIFIED';
      else status = 'CLOSED';
      row.enquiryStatus = status;
      row.title = `${['Supply', 'Service', 'Fit-out', 'Upgrade', 'Survey'][i % 5]} enquiry ${i + 1}`;
      row.value = 80_000 + (i % 40) * 45_000 + rng.int(0, 20_000);
      const open = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED'].includes(status);
      const received = addDays(row.when, rng.int(1, 20));
      const enquiry = await one<{ id: string }>(client, `
        INSERT INTO enquiries (
          enquiry_no, account_id, contact_id, project_id, source_id, category_id, title, title_key, requirement,
          priority, owner_user_id, team_id, received_date, next_follow_up_at, status, close_reason_id,
          expected_value, currency_code, created_by, updated_by, created_at, updated_at
        ) VALUES (
          'ENQ-' || LPAD(nextval('enquiry_no_seq')::text, 6, '0'),
          $1,$2,$3,
          (SELECT id FROM enquiry_sources WHERE code = $4),
          (SELECT id FROM enquiry_categories WHERE code = $5),
          $6,$7,'Synthetic fictional requirement for a site survey and supply.',
          $8,$9,$10,$11,
          CASE WHEN $12 THEN $13::timestamptz ELSE NULL END,
          CASE WHEN $14::text = 'CONVERTED' THEN 'QUALIFIED' ELSE $14::varchar END,
          CASE WHEN $15::text IS NULL THEN NULL ELSE (SELECT id FROM enquiry_close_reasons WHERE code = $15::text) END,
          $16,$17,$9,$9,$18,$18
        ) RETURNING id
      `, [
        row.id, row.contactId, row.projectId, SOURCES[i % SOURCES.length], CATEGORIES[i % CATEGORIES.length],
        row.title, keyOf(row.title), rng.pick(['LOW', 'MEDIUM', 'HIGH'] as const),
        row.owner.id, row.owner.team_id, isoDate(received),
        open || status === 'CONVERTED', isoTs(addDays(received, rng.int(2, 14))),
        status, status === 'CLOSED' || status === 'NOT_QUALIFIED' ? CLOSE_REASONS[i % CLOSE_REASONS.length] : null,
        row.value, currency, isoTs(received)
      ]);
      row.enquiryId = enquiry.id;
    }

    // Financial-year anchors so each selectable year has real won sales (India FY = Apr–Mar).
    const currentFyStart = (() => {
      const y = end.getUTCFullYear();
      const m = end.getUTCMonth() + 1;
      return m >= 4 ? y : y - 1;
    })();
    const winSlots: Date[] = [];
    for (let fyOffset = YEARS - 1; fyOffset >= 0; fyOffset -= 1) {
      const fyStart = currentFyStart - fyOffset;
      for (let w = 0; w < WINS_PER_FY; w += 1) {
        // Spread wins across Apr–Mar of that FY (months 0..11 → Apr..Mar).
        const monthOffset = Math.floor((w / WINS_PER_FY) * 12);
        const month = ((3 + monthOffset) % 12) + 1; // 4..12, then 1..3
        const year = month >= 4 ? fyStart : fyStart + 1;
        const day = rng.int(5, 25);
        winSlots.push(new Date(Date.UTC(year, month - 1, day, rng.int(10, 17), 0, 0)));
      }
    }
    let winCursor = 0;

    // Opportunities for first VOLUME.opportunities (linked to converted enquiries)
    for (let i = 0; i < VOLUME.opportunities; i += 1) {
      const row = rows[i];
      if (!row.projectId) throw new Error(`Opportunity ${i} needs a project.`);
      // Prefer scheduled FY wins first; keep a few LOST; remainder stay open for pipeline.
      let stage: Stage;
      if (winCursor < winSlots.length) stage = 'WON';
      else if (i % 11 === 0) stage = 'LOST';
      else stage = OPEN_STAGES[i % OPEN_STAGES.length];
      const terminal = stage === 'WON' || stage === 'LOST';
      const closed = stage === 'WON' ? winSlots[winCursor++] : addDays(row.when, rng.int(40, 140));
      const created = addDays(closed, -rng.int(20, 75));
      const opportunity = await one<{ id: string }>(client, `
        INSERT INTO opportunities (
          opportunity_no, enquiry_id, account_id, contact_id, project_id, title, title_key, description,
          expected_value, currency_code, probability, expected_close_date, stage_id, status, loss_reason_id,
          owner_user_id, team_id, next_follow_up_at, closed_at, closure_note, competitor_name, created_by, updated_by, created_at, updated_at
        ) VALUES (
          'OPP-' || LPAD(nextval('opportunity_no_seq')::text, 6, '0'),
          $1,$2,$3,$4,$5,$6,'Synthetic fictional opportunity',$7,$8,
          (SELECT default_probability FROM opportunity_stages WHERE code = $9::text),
          $10,
          (SELECT id FROM opportunity_stages WHERE code = $9::text),
          CASE WHEN $9::text = 'WON' THEN 'WON' WHEN $9::text = 'LOST' THEN 'LOST' ELSE 'OPEN' END,
          CASE WHEN $9::text = 'LOST' THEN (SELECT id FROM opportunity_loss_reasons WHERE code = $11::text) ELSE NULL END,
          $12,$13,
          CASE WHEN $14 THEN NULL ELSE $15::timestamptz END,
          CASE WHEN $14 THEN $16::timestamptz ELSE NULL END,
          CASE WHEN $9::text = 'WON' THEN 'Order confirmed for the site package.' WHEN $9::text = 'LOST' THEN 'Buyer awarded the package elsewhere.' ELSE NULL END,
          CASE WHEN $9::text = 'LOST' THEN $17 ELSE NULL END,
          $12,$12,$18,$18
        ) RETURNING id
      `, [
        row.enquiryId, row.id, row.contactId, row.projectId, row.title, keyOf(row.title),
        row.value, currency, stage, isoDate(addDays(created, rng.int(15, 90))),
        LOSS_REASONS[i % LOSS_REASONS.length], row.owner.id, row.owner.team_id, terminal,
        isoTs(addDays(created, rng.int(3, 20))), isoTs(closed),
        `Example Competitor ${((i % 12) + 1)}`, isoTs(created)
      ]);
      row.opportunityId = opportunity.id;
      await client.query(
        `INSERT INTO opportunity_stage_events (opportunity_id, to_stage_id, actor_user_id, created_at)
         SELECT $1, id, $2, $3::timestamptz FROM opportunity_stages WHERE code = $4`,
        [opportunity.id, row.owner.id, isoTs(created), stage]
      );
      if (stage !== 'QUALIFICATION') {
        await client.query(
          `INSERT INTO opportunity_stage_events (opportunity_id, from_stage_id, to_stage_id, actor_user_id, created_at)
           SELECT $1, (SELECT id FROM opportunity_stages WHERE code = 'QUALIFICATION'), id, $2, $3::timestamptz
           FROM opportunity_stages WHERE code = $4`,
          [opportunity.id, row.owner.id, isoTs(addDays(created, 5)), stage]
        );
      }
      await client.query(
        `UPDATE enquiries SET status = 'CONVERTED', converted_at = $2::timestamptz, opportunity_id = $3, next_follow_up_at = NULL, updated_at = $2::timestamptz WHERE id = $1`,
        [row.enquiryId, isoTs(created), opportunity.id]
      );
    }
    if (winCursor < winSlots.length) {
      throw new Error(`Synthetic seed needs at least ${winSlots.length} opportunities to place FY wins; only placed ${winCursor}.`);
    }

    // Quotations for non-LOST opportunities (with extra revisions until volume is met)
    let submittedQuoteId = '';
    let quoteCreated = 0;
    let quoteCursor = 0;
    while (quoteCreated < VOLUME.quotations) {
      const row = rows[quoteCursor % VOLUME.opportunities];
      quoteCursor += 1;
      if (!row.opportunityId) continue;
      const opp = await one<{ status: string }>(client, `SELECT status FROM opportunities WHERE id = $1`, [row.opportunityId]);
      if (opp.status === 'LOST') continue;
      const status = QUOTE_STATUSES[quoteCreated % QUOTE_STATUSES.length];
      const priced = priceLines(products, rng, status);
      const quoteDate = addDays(row.when, rng.int(25, 80) + Math.floor(quoteCreated / VOLUME.opportunities) * 15);
      const revision = Number((await client.query<{ n: number }>(
        `SELECT COALESCE(MAX(revision), 0)::int + 1 AS n FROM quotations WHERE opportunity_id = $1`,
        [row.opportunityId]
      )).rows[0]?.n ?? 1);
      const previous = revision > 1
        ? (await client.query<{ id: string }>(
          `SELECT id FROM quotations WHERE opportunity_id = $1 ORDER BY revision DESC LIMIT 1`,
          [row.opportunityId]
        )).rows[0]?.id ?? null
        : null;
      const existingNo = previous
        ? (await one<{ quotation_no: string }>(client, `SELECT quotation_no FROM quotations WHERE id = $1`, [previous])).quotation_no
        : null;
      const created = await one<{ id: string; quotation_no: string }>(client, `
        INSERT INTO quotations (
          quotation_no, revision, previous_quotation_id, account_id, contact_id, project_id, opportunity_id,
          quote_date, valid_until, currency_code, terms_id, status, subtotal, discount_total, tax_total, grand_total,
          owner_user_id, team_id, submitted_at, decided_at, decided_by, sent_at, response_channel, response_at, response_remarks,
          created_by, updated_by, created_at, updated_at
        ) VALUES (
          COALESCE($1, 'QUO-' || LPAD(nextval('quotation_no_seq')::text, 6, '0')),
          $2,$3,$4,$5,$6,$7,
          $8::date,
          ($8::date + CASE WHEN $9::text = 'EXPIRED' THEN 14 ELSE 30 END),
          $10,$11,$9::varchar,$12,$13,$14,$15,$16,$17,
          CASE WHEN $9::text = 'DRAFT' THEN NULL ELSE $18::timestamptz END,
          CASE WHEN $9::text IN ('APPROVED','REJECTED','SENT','ACCEPTED','DECLINED','EXPIRED') THEN $19::timestamptz ELSE NULL END,
          CASE WHEN $9::text IN ('APPROVED','REJECTED','SENT','ACCEPTED','DECLINED','EXPIRED') THEN $20::uuid ELSE NULL END,
          CASE WHEN $9::text IN ('SENT','ACCEPTED','DECLINED','EXPIRED') THEN $21::timestamptz ELSE NULL END,
          CASE WHEN $9::text IN ('ACCEPTED','DECLINED') THEN 'EMAIL' ELSE NULL END,
          CASE WHEN $9::text IN ('ACCEPTED','DECLINED') THEN $22::timestamptz ELSE NULL END,
          CASE WHEN $9::text = 'ACCEPTED' THEN 'Buyer accepted the current revision.' WHEN $9::text = 'DECLINED' THEN 'Buyer declined the current revision.' ELSE NULL END,
          $16,$16,$23,$23
        ) RETURNING id, quotation_no
      `, [
        existingNo, revision, previous, row.id, row.contactId, row.projectId, row.opportunityId,
        isoDate(quoteDate), status, currency, terms,
        priced.subtotal, priced.discount, priced.tax, priced.total, row.owner.id, row.owner.team_id,
        isoTs(addDays(quoteDate, 1)), isoTs(addDays(quoteDate, 2)), admin.id, isoTs(addDays(quoteDate, 3)),
        isoTs(addDays(quoteDate, 4)), isoTs(quoteDate)
      ]);
      row.quoteId = created.id;
      if (status === 'SUBMITTED') submittedQuoteId = created.id;
      let lineNo = 1;
      for (const line of priced.lines) {
        await client.query(
          `INSERT INTO quotation_lines (quotation_id, line_no, product_id, description, quantity, unit_id, rate, discount_pct, tax_rate, line_subtotal, discount_amount, tax_amount, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [created.id, lineNo, line.productId, line.description, line.quantity, line.unitId, line.rate, line.discountPct, line.taxRate, line.subtotal, line.discount, line.tax, line.total]
        );
        lineNo += 1;
      }
      if (status !== 'DRAFT') {
        await client.query(
          `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks, created_at) VALUES ($1,'SUBMITTED',$2,'Submitted for review',$3)`,
          [created.id, row.owner.id, isoTs(addDays(quoteDate, 1))]
        );
      }
      if (['APPROVED', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED'].includes(status)) {
        await client.query(
          `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks, created_at) VALUES ($1,'APPROVED',$2,'Approved against the catalogue rates',$3)`,
          [created.id, admin.id, isoTs(addDays(quoteDate, 2))]
        );
      }
      if (status === 'REJECTED') {
        await client.query(
          `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks, created_at) VALUES ($1,'REJECTED',$2,'Rejected pending a revised scope',$3)`,
          [created.id, admin.id, isoTs(addDays(quoteDate, 2))]
        );
      }
      quoteCreated += 1;
      if (quoteCursor > VOLUME.quotations * 5) throw new Error('Unable to create enough quotations on non-LOST opportunities.');
    }

    // Complaints
    for (let i = 0; i < VOLUME.complaints; i += 1) {
      const row = rows[i];
      const status = COMPLAINT_STATUSES[i % COMPLAINT_STATUSES.length];
      const resolved = ['RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED'].includes(status);
      const responded = status !== 'NEW';
      const received = addDays(row.when, rng.int(40, 200));
      const created = await one<{ id: string }>(client, `
        INSERT INTO complaints (
          complaint_no, account_id, contact_id, project_id, category_id, priority_id, subject, description,
          received_date, assignee_user_id, owner_user_id, team_id, status, waiting_reason, next_review_date,
          resolution_code_id, resolution_summary, waiting_started_at, sla_paused_seconds, closure_requested_at,
          closed_at, closed_by, first_response_at, first_resolved_at, pause_seconds_at_resolution,
          created_by, updated_by, created_at, updated_at
        ) VALUES (
          'CMP-' || LPAD(nextval('complaint_no_seq')::text, 6, '0'),
          $1,$2,$3,
          (SELECT id FROM complaint_categories WHERE code = $4),
          (SELECT id FROM complaint_priorities WHERE code = $5),
          $6,'Synthetic fictional complaint. No real customer is involved.',
          $7::date,$8,$9,$10,$11::varchar,
          CASE WHEN $11::text = 'WAITING' THEN 'Waiting for a replacement part from the fictional supplier.' ELSE NULL END,
          CASE WHEN $11::text = 'WAITING' THEN ($7::date + 2) ELSE NULL END,
          CASE WHEN $12 THEN (SELECT id FROM complaint_resolution_codes WHERE code = 'FIXED') ELSE NULL END,
          CASE WHEN $12 THEN 'The reported fault was corrected on the fictional site.' ELSE NULL END,
          CASE WHEN $11::text = 'WAITING' THEN $13::timestamptz ELSE NULL END,
          CASE WHEN $11::text = 'WAITING' THEN 86400 ELSE 0 END,
          CASE WHEN $11::text IN ('CLOSURE_REQUESTED','CLOSED') THEN $14::timestamptz ELSE NULL END,
          CASE WHEN $11::text = 'CLOSED' THEN $15::timestamptz ELSE NULL END,
          CASE WHEN $11::text = 'CLOSED' THEN $16::uuid ELSE NULL END,
          CASE WHEN $17 THEN $18::timestamptz ELSE NULL END,
          CASE WHEN $12 THEN $19::timestamptz ELSE NULL END,
          CASE WHEN $12 THEN 0 ELSE NULL END,
          $9,$9,$20,$20
        ) RETURNING id
      `, [
        row.id, row.contactId, row.projectId, COMPLAINT_CATS[i % COMPLAINT_CATS.length], COMPLAINT_PRIOS[i % COMPLAINT_PRIOS.length],
        `Site issue ${i + 1}: ${row.city}`, isoDate(received), engineer.id, row.owner.id, row.owner.team_id, status, resolved,
        isoTs(addDays(received, 1)), isoTs(addDays(received, 3)), isoTs(addDays(received, 4)), admin.id, responded,
        isoTs(addDays(received, 1)), isoTs(addDays(received, 2)), isoTs(received)
      ]);
      row.complaintId = created.id;
      await client.query(
        `INSERT INTO complaint_events (complaint_id, to_status, actor_user_id, note, created_at) VALUES ($1,$2,$3,'Synthetic status recorded',$4)`,
        [created.id, status, status === 'CLOSED' ? admin.id : engineer.id, isoTs(addDays(received, 1))]
      );
      if (status === 'NEW' && COMPLAINT_PRIOS[i % COMPLAINT_PRIOS.length] === 'URGENT') {
        await client.query(`INSERT INTO complaint_sla_notices (complaint_id, kind, created_at) VALUES ($1,'response_breach',$2)`, [created.id, isoTs(addDays(received, 2))]);
      }
    }

    // Activities
    for (let i = 0; i < VOLUME.activities; i += 1) {
      const row = rows[i % rows.length];
      const type = ACTIVITY_TYPES[i % ACTIVITY_TYPES.length];
      const occurred = addDays(row.when, rng.int(2, 300));
      await client.query(`
        INSERT INTO activities (activity_type_id, subject, description, occurred_at, account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, owner_user_id, team_id, created_by, created_at)
        VALUES (
          (SELECT id FROM activity_types WHERE code = $1),
          $2,'Synthetic fictional activity',$3,$4,$5,$6,$7,$8,$9,$10,$11,$10,$3
        )
      `, [
        type, `${type} follow-up ${i + 1}`, isoTs(occurred), row.id, row.contactId, row.projectId,
        row.enquiryId || null, row.opportunityId, i % 4 === 0 ? row.complaintId : null, row.owner.id, row.owner.team_id
      ]);
    }

    // Visits
    for (let i = 0; i < VOLUME.visits; i += 1) {
      const row = rows[i];
      const type = VISIT_TYPES[i % VISIT_TYPES.length];
      const status = VISIT_STATUSES[i % VISIT_STATUSES.length];
      const who = type === 'COMPLAINT' || type === 'TECHNICAL' ? engineer : i % 5 === 0 ? manager : executives[i % executives.length];
      const planned = addDays(row.when, rng.int(10, 250));
      await client.query(`
        INSERT INTO visits (
          account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, visit_type, status,
          assignee_user_id, owner_user_id, team_id, planned_at, checked_in_at, checked_out_at, location_label, notes, outcome, created_by, updated_by, created_at, updated_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7::varchar,$8::varchar,$9,$9,$10,
          $11::timestamptz,
          CASE WHEN $8::text IN ('CHECKED_IN','COMPLETED') THEN $12::timestamptz ELSE NULL END,
          CASE WHEN $8::text = 'COMPLETED' THEN $13::timestamptz ELSE NULL END,
          $14,'Synthetic fictional visit.',
          CASE WHEN $8::text = 'COMPLETED' THEN 'Visit completed and recorded only as a visit.' ELSE NULL END,
          $9,$9,$15,$15
        )
      `, [
        row.id, row.contactId, row.projectId, row.enquiryId || null, row.opportunityId,
        type === 'COMPLAINT' ? row.complaintId : null, type, status, who.id, who.team_id,
        isoTs(status === 'PLANNED' ? addDays(end, rng.int(1, 20)) : planned),
        isoTs(planned), isoTs(addHours(planned, 2)),
        `${row.city} site`, isoTs(planned)
      ]);
    }

    // Tasks — enquiry/opportunity follow-ups + manuals
    const taskIds: Array<{ id: string; assignee: string; kind: string }> = [];
    const addTask = async (
      row: Acc,
      title: string,
      status: string,
      due: Date,
      source: string,
      assignee: { id: string; team_id: string | null },
      priorityId: string,
      linkEnquiry: boolean,
      linkOpportunity: boolean,
      linkComplaint: boolean
    ) => {
      const created = await one<{ id: string }>(client, `
        INSERT INTO tasks (
          title, description, priority_id, assignee_user_id, owner_user_id, team_id, due_at, status, completed_at,
          account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, source, created_by, updated_by, created_at, updated_at
        ) VALUES (
          $1,'Synthetic fictional task',$2,$3,$4,$5,$6::timestamptz,$7::varchar,
          CASE WHEN $7::text = 'COMPLETED' THEN $8::timestamptz ELSE NULL END,
          $9,$10,$11,$12,$13,$14,$15,$4,$4,$16,$16
        ) RETURNING id
      `, [
        title, priorityId, assignee.id, row.owner.id, row.owner.team_id, isoTs(due), status, isoTs(addDays(due, -1)),
        row.id, row.contactId, row.projectId,
        linkEnquiry ? row.enquiryId : null,
        linkOpportunity ? row.opportunityId : null,
        linkComplaint ? row.complaintId : null,
        source, isoTs(addDays(due, -rng.int(2, 20)))
      ]);
      const kind = status === 'OPEN' && due < end ? 'overdue' : status === 'OPEN' && due > end ? 'upcoming' : 'other';
      taskIds.push({ id: created.id, assignee: assignee.id, kind });
      if (status !== 'OPEN') {
        await client.query(`INSERT INTO task_events (task_id, to_status, actor_user_id, created_at) VALUES ($1,$2,$3,$4)`, [
          created.id, status, assignee.id, isoTs(due)
        ]);
      }
    };

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED'].includes(row.enquiryStatus)) {
        const dueOffset = row.enquiryStatus === 'CONTACTED' ? -3 : row.enquiryStatus === 'NEW' ? 4 : 1;
        await addTask(
          row,
          `Follow up: ${row.title}`,
          row.enquiryStatus === 'QUALIFIED' ? 'IN_PROGRESS' : 'OPEN',
          addDays(end, dueOffset),
          'ENQUIRY_FOLLOW_UP',
          row.owner,
          normalPriority,
          true,
          false,
          false
        );
      }
      if (row.opportunityId) {
        const opp = await one<{ status: string; stage: string }>(client, `
          SELECT o.status, s.code AS stage FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id WHERE o.id = $1
        `, [row.opportunityId]);
        if (opp.status === 'OPEN') {
          await addTask(
            row,
            `Opportunity follow-up: ${row.title}`,
            'OPEN',
            addDays(end, (i % 3) - 1),
            'OPPORTUNITY_FOLLOW_UP',
            row.owner,
            highPriority,
            false,
            true,
            false
          );
        }
      }
    }

    let manual = 0;
    while (manual < 55) {
      const row = rows[manual % rows.length];
      // Bias away from OPEN so task_events also clears the 50+ bar.
      const status = TASK_STATUSES[(manual % 3) + 1];
      const priority = manual % 5 === 0 ? urgentPriority : manual % 2 === 0 ? highPriority : normalPriority;
      await addTask(
        row,
        `Manual site action ${manual + 1}`,
        status,
        addDays(end, (manual % 9) - 4),
        'MANUAL',
        manual % 4 === 0 ? engineer : row.owner,
        priority,
        false,
        Boolean(row.opportunityId) && manual % 2 === 0,
        Boolean(row.complaintId) && manual % 3 === 0
      );
      manual += 1;
    }

    // Product interests (unique per account/category/sub/project/opp)
    for (let i = 0; i < VOLUME.productInterests; i += 1) {
      const row = rows[i];
      const interest = INTERESTS[i % INTERESTS.length];
      const level = rng.pick(['LOW', 'MEDIUM', 'HIGH'] as const);
      await client.query(`
        INSERT INTO product_interests (
          account_id, project_id, opportunity_id, category_id, subcategory_id, subcategory_key, interest_level,
          owner_user_id, team_id, created_by, updated_by, created_at, updated_at
        ) VALUES (
          $1,$2,$3,
          (SELECT id FROM interest_categories WHERE code = $4::text),
          (SELECT s.id FROM interest_subcategories s JOIN interest_categories c ON c.id = s.category_id WHERE c.code = $4::text AND s.label = $5::text),
          lower($5::text), $6, $7, $8, $7, $7, $9, $9
        )
      `, [row.id, row.projectId, row.opportunityId, interest[0], interest[1], level, row.owner.id, row.owner.team_id, isoTs(addDays(row.when, 10))]);
    }

    // Competitor observations
    for (let i = 0; i < VOLUME.competitors; i += 1) {
      const row = rows[i];
      const name = `Example Competitor ${i + 1}`;
      await client.query(`
        INSERT INTO competitor_observations (
          competitor_name, competitor_key, pricing_position, account_id, project_id, observed_on, notes, owner_user_id, team_id, created_by, updated_by, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6::date,'Synthetic fictional competitor note',$7,$8,$7,$7,$9,$9)
      `, [
        name, keyOf(name), rng.pick(['BELOW', 'AT_PAR', 'ABOVE', 'UNKNOWN'] as const),
        row.id, row.projectId, isoDate(addDays(row.when, rng.int(5, 100))),
        row.owner.id, row.owner.team_id, isoTs(addDays(row.when, 12))
      ]);
    }

    // Documents
    for (let i = 0; i < VOLUME.documents; i += 1) {
      const row = rows[i];
      const parentType = i % 3 === 0 && row.quoteId ? 'QUOTATION' : i % 3 === 1 && row.complaintId ? 'COMPLAINT' : 'ACCOUNT';
      const parentId = parentType === 'QUOTATION' ? row.quoteId! : parentType === 'COMPLAINT' ? row.complaintId! : row.id;
      await client.query(`
        INSERT INTO documents (
          document_no, parent_type, parent_id, original_filename, normalized_filename, file_extension, mime_type, file_size,
          storage_provider, storage_status, storage_key, uploaded_by, created_at
        ) VALUES (
          'DOC-' || LPAD(nextval('document_no_seq')::text, 6, '0'),
          $1,$2,$3,$3,'pdf','application/pdf',$4,'MOCK','MOCK_NOT_PERSISTED',NULL,$5,$6
        )
      `, [parentType, parentId, `site-note-${i + 1}.pdf`, 8000 + i * 37, sales.id, isoTs(addDays(row.when, 8))]);
    }

    // Notifications
    const { insertNotification } = await import('../modules/pipeline/notifications.repository');
    const notificationClient = client as unknown as import('pg').PoolClient;
    const notify = async (userId: string, kind: string, body: string, entityType: string, entityId: string, when: Date) => {
      await insertNotification({
        userId,
        kind,
        title: kind,
        body,
        entityType,
        entityId,
        dedupeKey: `synth:${kind}:${entityId}:${when.getTime()}`
      }, notificationClient, true);
      await client.query(`UPDATE notifications SET created_at = $2::timestamptz WHERE dedupe_key = $1`, [
        `synth:${kind}:${entityId}:${when.getTime()}`,
        isoTs(when)
      ]);
    };

    const kinds: Array<[string, string, string]> = [
      ['task.overdue', 'task', 'A synthetic task is overdue.'],
      ['task.due', 'task', 'A synthetic task is coming due.'],
      ['task.assigned', 'task', 'A synthetic task was assigned.'],
      ['enquiry.assigned', 'enquiry', 'A synthetic enquiry is waiting.'],
      ['complaint.assigned', 'complaint', 'A synthetic complaint is assigned.'],
      ['complaint.sla.response_breach', 'complaint', 'A synthetic complaint is past its response window.'],
      ['quotation.submitted', 'quotation', 'A synthetic quotation was submitted.']
    ];
    for (let i = 0; i < VOLUME.notifications; i += 1) {
      const row = rows[i % rows.length];
      const kind = kinds[i % kinds.length];
      const user = kind[0].startsWith('complaint')
        ? engineer.id
        : kind[0].startsWith('quotation')
          ? admin.id
          : i % 5 === 0
            ? manager.id
            : executives[i % executives.length].id;
      let entityId = row.id;
      if (kind[1] === 'task' && taskIds[i % taskIds.length]) entityId = taskIds[i % taskIds.length].id;
      else if (kind[1] === 'enquiry') entityId = row.enquiryId;
      else if (kind[1] === 'complaint' && row.complaintId) entityId = row.complaintId;
      else if (kind[1] === 'quotation' && (row.quoteId || submittedQuoteId)) entityId = row.quoteId || submittedQuoteId;
      await notify(user, kind[0], kind[2], kind[1], entityId, addDays(row.when, rng.int(1, 40)));
    }

    // Saved reports
    for (let i = 0; i < VOLUME.savedReports; i += 1) {
      const owner = i % 5 === 0 ? admin.id : i % 5 === 1 ? manager.id : executives[i % executives.length].id;
      const template = REPORT_TEMPLATES[i % REPORT_TEMPLATES.length];
      const from = isoDate(addDays(start, (i * 20) % spanDays));
      const to = isoDate(addDays(start, Math.min(spanDays, ((i * 20) % spanDays) + 90)));
      await client.query(`
        INSERT INTO saved_reports (owner_user_id, name, template_id, config, created_at, updated_at)
        VALUES ($1,$2,$3,$4::jsonb,$5,$5)
      `, [
        owner,
        `Synth ${template.replace(/_/g, ' ')} ${i + 1}`,
        template,
        JSON.stringify({ from, to, columns: [], filters: { from, to } }),
        isoTs(addDays(start, (i * 15) % spanDays))
      ]);
    }

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata, created_at)
       VALUES ($1, 'business.seed', 'database', $2::jsonb, CURRENT_TIMESTAMP)`,
      [admin.id, JSON.stringify({
        database: target.databaseLabel,
        marker: MARKER,
        years: YEARS,
        accounts: VOLUME.accounts,
        salesExecutives: executives.length,
        live: LIVE
      })]
    );

    const checks: Array<[string, string]> = [
      ['contacts', 'SELECT COUNT(*)::int AS n FROM contacts c LEFT JOIN accounts a ON a.id = c.account_id WHERE a.id IS NULL'],
      ['project contacts', 'SELECT COUNT(*)::int AS n FROM projects p JOIN contacts c ON c.id = p.primary_contact_id WHERE c.account_id <> p.account_id'],
      ['opportunities', `SELECT COUNT(*)::int AS n FROM opportunities o LEFT JOIN enquiries e ON e.id = o.enquiry_id WHERE e.id IS NULL OR e.account_id <> o.account_id OR e.status <> 'CONVERTED'`],
      ['won projects', `SELECT COUNT(*)::int AS n FROM opportunities o JOIN opportunity_stages s ON s.id = o.stage_id WHERE s.code = 'WON' AND o.project_id IS NULL`],
      ['lost reasons', `SELECT COUNT(*)::int AS n FROM opportunities WHERE status = 'LOST' AND (loss_reason_id IS NULL OR closed_at IS NULL)`],
      ['quotations', `SELECT COUNT(*)::int AS n FROM quotations q JOIN opportunities o ON o.id = q.opportunity_id WHERE q.account_id <> o.account_id OR o.status = 'LOST' OR q.grand_total <> (SELECT COALESCE(SUM(line_total), 0) FROM quotation_lines l WHERE l.quotation_id = q.id)`],
      ['complaints', 'SELECT COUNT(*)::int AS n FROM complaints c LEFT JOIN contacts k ON k.id = c.contact_id WHERE k.account_id <> c.account_id'],
      ['visit activities', `SELECT COUNT(*)::int AS n FROM activities a JOIN activity_types t ON t.id = a.activity_type_id WHERE t.code = 'VISIT'`],
      ['documents', `SELECT COUNT(*)::int AS n FROM documents WHERE storage_provider <> 'MOCK' OR storage_status <> 'MOCK_NOT_PERSISTED' OR storage_key IS NOT NULL`],
      ['open follow-ups', `SELECT COUNT(*)::int AS n FROM tasks WHERE source IN ('ENQUIRY_FOLLOW_UP','OPPORTUNITY_FOLLOW_UP') AND status IN ('OPEN','IN_PROGRESS') GROUP BY source, COALESCE(enquiry_id, opportunity_id) HAVING COUNT(*) > 1`]
    ];
    for (const [label, sql] of checks) {
      const result = await client.query<{ n: number }>(sql);
      const failed = result.rows.some((row) => Number(row.n) > 0);
      if (failed) throw new Error(`Synthetic relationship check failed: ${label}`);
    }

    const afterUsers = await client.query<{ signature: string }>(`
      SELECT md5(string_agg(u.id::text || '|' || u.email || '|' || u.password_hash || '|' || COALESCE((SELECT string_agg(ur.role_id::text, ',' ORDER BY ur.role_id) FROM user_roles ur WHERE ur.user_id = u.id), ''), E'\n' ORDER BY u.id)) AS signature
      FROM users u
    `);
    const afterRoles = await client.query<{ signature: string }>(`
      SELECT md5(string_agg(row_signature, E'\n' ORDER BY row_signature)) AS signature
      FROM (
        SELECT r.id::text || '|' || r.code || '|' || COALESCE(string_agg(p.code || ':' || rp.scope, ',' ORDER BY p.code), '') AS row_signature
        FROM roles r
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id
        GROUP BY r.id
      ) signed
    `);
    if (beforeUsers.rows[0].signature !== afterUsers.rows[0].signature) throw new Error('Synthetic seed changed a user account.');
    if (beforeRoles.rows[0].signature !== afterRoles.rows[0].signature) throw new Error('Synthetic seed changed a role or permission.');

    const counts = await client.query<{ table_name: string; n: number }>(`
      SELECT 'accounts' AS table_name, COUNT(*)::int AS n FROM accounts
      UNION ALL SELECT 'contacts', COUNT(*)::int FROM contacts
      UNION ALL SELECT 'projects', COUNT(*)::int FROM projects
      UNION ALL SELECT 'enquiries', COUNT(*)::int FROM enquiries
      UNION ALL SELECT 'opportunities', COUNT(*)::int FROM opportunities
      UNION ALL SELECT 'quotations', COUNT(*)::int FROM quotations
      UNION ALL SELECT 'quotation_lines', COUNT(*)::int FROM quotation_lines
      UNION ALL SELECT 'quotation_decisions', COUNT(*)::int FROM quotation_decisions
      UNION ALL SELECT 'tasks', COUNT(*)::int FROM tasks
      UNION ALL SELECT 'task_events', COUNT(*)::int FROM task_events
      UNION ALL SELECT 'activities', COUNT(*)::int FROM activities
      UNION ALL SELECT 'visits', COUNT(*)::int FROM visits
      UNION ALL SELECT 'complaints', COUNT(*)::int FROM complaints
      UNION ALL SELECT 'complaint_events', COUNT(*)::int FROM complaint_events
      UNION ALL SELECT 'notifications', COUNT(*)::int FROM notifications
      UNION ALL SELECT 'documents', COUNT(*)::int FROM documents
      UNION ALL SELECT 'products', COUNT(*)::int FROM products WHERE code LIKE 'SYNTH-%'
      UNION ALL SELECT 'product_interests', COUNT(*)::int FROM product_interests
      UNION ALL SELECT 'competitor_observations', COUNT(*)::int FROM competitor_observations
      UNION ALL SELECT 'opportunity_stage_events', COUNT(*)::int FROM opportunity_stage_events
      UNION ALL SELECT 'account_channels', COUNT(*)::int FROM account_channels
      UNION ALL SELECT 'saved_reports', COUNT(*)::int FROM saved_reports
      ORDER BY 1
    `);
    const dateSpan = await one<{ min_d: string; max_d: string }>(client, `
      SELECT MIN(received_date)::text AS min_d, MAX(received_date)::text AS max_d FROM enquiries
    `);
    const below = counts.rows.filter((row) => row.n < 50);
    if (below.length) {
      throw new Error(`Volume check failed (<50): ${below.map((row) => `${row.table_name}=${row.n}`).join(', ')}`);
    }

    await client.query('COMMIT');
    console.log(JSON.stringify({
      database: target.databaseLabel,
      live: LIVE,
      marker: MARKER,
      years: YEARS,
      salesExecutives: executives.length,
      enquiryDateSpan: dateSpan,
      counts: Object.fromEntries(counts.rows.map((row) => [row.table_name, row.n]))
    }, null, 2));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  seed().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Synthetic seed failed.');
    process.exit(1);
  });
}

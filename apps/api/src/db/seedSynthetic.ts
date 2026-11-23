import path from 'path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { assertConnectedCrmDev, assertLocalCrmDevUrl } from './devDatabaseGuard';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

type Lifecycle = 'PROSPECT' | 'QUALIFIED' | 'CUSTOMER' | 'INACTIVE';
type EnquiryStatus = 'NEW' | 'ASSIGNED' | 'CONTACTED' | 'QUALIFIED' | 'NOT_QUALIFIED' | 'CONVERTED' | 'CLOSED';
type Stage = 'QUALIFICATION' | 'NEEDS_ANALYSIS' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';
type ProjectStatus = 'PLANNED' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
type QuoteStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
type ComplaintStatus = 'NEW' | 'IN_PROGRESS' | 'WAITING' | 'RESOLVED' | 'CLOSURE_REQUESTED' | 'CLOSED' | 'REOPENED';

type Scenario = {
  key: string;
  name: string;
  industry: string;
  industryLabel: string;
  lifecycle: Lifecycle;
  city: string;
  state: string;
  pin: string;
  owner: 'sales' | 'manager';
  contacts: Array<{ name: string; designation: string; role: 'DECISION_MAKER' | 'APPROVER' | 'INFLUENCER' | 'END_USER' }>;
  enquiry: { title: string; status: EnquiryStatus; source: string; category: string; close?: string; value: number };
  opportunity?: { stage: Stage; loss?: string; competitor?: string };
  project?: { name: string; status: ProjectStatus };
  quotes?: QuoteStatus[];
  complaint?: { status: ComplaintStatus; priority: string; category: string; subject: string };
};

const SCENARIOS: Scenario[] = [
  scenario('vindhya steel works', 'Vindhya Steel Works', 'SYNTH_MFG', 'Manufacturing', 'CUSTOMER', 'Indore', 'Madhya Pradesh', '452001', 'sales', 3, { title: 'Rolling mill drive package', status: 'CONVERTED', source: 'REFERRAL', category: 'PROJECT', value: 1850000 }, { stage: 'WON' }, { name: 'Mill drive replacement', status: 'ACTIVE' }, ['ACCEPTED'], { status: 'CLOSED', priority: 'NORMAL', category: 'INSTALLATION', subject: 'Drive cabinet alarm after installation' }),
  scenario('kaveri circuits', 'Kaveri Circuits', 'SYNTH_IT', 'Information Technology', 'QUALIFIED', 'Bengaluru', 'Karnataka', '560001', 'sales', 2, { title: 'Campus network refresh', status: 'QUALIFIED', source: 'WEBSITE', category: 'PRODUCT', value: 640000 }, undefined, { name: 'Network closet survey', status: 'PLANNED' }),
  scenario('narmada care', 'Narmada Care', 'SYNTH_HEALTH', 'Healthcare', 'PROSPECT', 'Bhopal', 'Madhya Pradesh', '462001', 'manager', 2, { title: 'Ward backup power enquiry', status: 'NEW', source: 'CALL', category: 'PROJECT', value: 420000 }),
  scenario('deccan scholars', 'Deccan Scholars', 'SYNTH_EDU', 'Education', 'QUALIFIED', 'Pune', 'Maharashtra', '411001', 'sales', 2, { title: 'Laboratory fit-out enquiry', status: 'CONTACTED', source: 'EXHIBITION', category: 'PROJECT', value: 910000 }),
  scenario('godavari bazaar', 'Godavari Bazaar', 'SYNTH_RETAIL', 'Retail', 'CUSTOMER', 'Nashik', 'Maharashtra', '422001', 'sales', 3, { title: 'Store lighting renewal', status: 'CONVERTED', source: 'PARTNER', category: 'PRODUCT', value: 275000 }, { stage: 'NEGOTIATION' }, { name: 'Store lighting phase', status: 'ACTIVE' }, ['SENT'], { status: 'WAITING', priority: 'HIGH', category: 'DELIVERY', subject: 'Awaiting replacement luminaires' }),
  scenario('malabar residency', 'Malabar Residency', 'SYNTH_HOSP', 'Hospitality', 'PROSPECT', 'Kochi', 'Kerala', '682001', 'manager', 2, { title: 'Kitchen exhaust enquiry', status: 'ASSIGNED', source: 'EMAIL', category: 'SERVICE', value: 180000 }),
  scenario('aravalli bridgeworks', 'Aravalli Bridgeworks', 'SYNTH_INFRA', 'Infrastructure', 'CUSTOMER', 'Jaipur', 'Rajasthan', '302001', 'sales', 3, { title: 'Site utility package', status: 'CONVERTED', source: 'REFERRAL', category: 'PROJECT', value: 2400000 }, { stage: 'WON' }, { name: 'Bridge yard utilities', status: 'ACTIVE' }, ['EXPIRED', 'APPROVED'], { status: 'IN_PROGRESS', priority: 'HIGH', category: 'QUALITY', subject: 'Joint leak at the yard header' }),
  scenario('tapti freight', 'Tapti Freight', 'SYNTH_LOG', 'Logistics', 'QUALIFIED', 'Surat', 'Gujarat', '395001', 'sales', 2, { title: 'Yard lighting and safety', status: 'CONVERTED', source: 'SOCIAL', category: 'PRODUCT', value: 560000 }, { stage: 'PROPOSAL' }, { name: 'Dispatch yard lighting', status: 'PLANNED' }, ['SUBMITTED']),
  scenario('yamuna estates', 'Yamuna Estates', 'SYNTH_REAL', 'Real estate', 'PROSPECT', 'Noida', 'Uttar Pradesh', '201301', 'manager', 2, { title: 'Tower plumbing shortlist', status: 'CONTACTED', source: 'WEBSITE', category: 'PRICING', value: 730000 }),
  scenario('surya ridge power', 'Surya Ridge Power', 'SYNTH_ENERGY', 'Renewable energy', 'CUSTOMER', 'Jodhpur', 'Rajasthan', '342001', 'sales', 2, { title: 'Inverter yard package', status: 'CONVERTED', source: 'PARTNER', category: 'PROJECT', value: 3100000 }, { stage: 'WON' }, { name: 'Ridge inverter yard', status: 'ACTIVE' }, ['DRAFT'], { status: 'REOPENED', priority: 'URGENT', category: 'PRODUCT', subject: 'Inverter trip reopened after restart' }),
  scenario('chartered ledger', 'Chartered Ledger', 'SYNTH_PROF', 'Professional services', 'QUALIFIED', 'Ahmedabad', 'Gujarat', '380001', 'sales', 2, { title: 'Office fit-out pricing', status: 'NOT_QUALIFIED', source: 'CALL', category: 'PRICING', close: 'BUDGET', value: 150000 }),
  scenario('tungabhadra motors', 'Tungabhadra Motors', 'SYNTH_AUTO', 'Automotive', 'CUSTOMER', 'Hubballi', 'Karnataka', '580001', 'sales', 2, { title: 'Paint shop services', status: 'CONVERTED', source: 'EXHIBITION', category: 'SERVICE', value: 890000 }, { stage: 'NEEDS_ANALYSIS' }, { name: 'Paint shop services', status: 'PLANNED' }, ['REJECTED', 'APPROVED'], { status: 'NEW', priority: 'URGENT', category: 'SUPPORT', subject: 'Line stoppage after the last service' }),
  scenario('cauvery foods', 'Cauvery Foods', 'SYNTH_FOOD', 'Food processing', 'PROSPECT', 'Mysuru', 'Karnataka', '570001', 'sales', 2, { title: 'Process water enquiry', status: 'CONTACTED', source: 'REFERRAL', category: 'PRODUCT', value: 340000 }),
  scenario('hooghly warehouses', 'Hooghly Warehouses', 'SYNTH_WARE', 'Warehousing', 'QUALIFIED', 'Howrah', 'West Bengal', '711101', 'manager', 2, { title: 'Rack sprinkler survey', status: 'CONVERTED', source: 'EMAIL', category: 'PROJECT', value: 670000 }, { stage: 'QUALIFICATION' }, { name: 'Sprinkler survey', status: 'PLANNED' }, ['DRAFT']),
  scenario('doon telecom', 'Doon Telecom', 'SYNTH_TELE', 'Telecommunications', 'INACTIVE', 'Dehradun', 'Uttarakhand', '248001', 'sales', 1, { title: 'Shelter cooling enquiry', status: 'CLOSED', source: 'OTHER', category: 'SERVICE', close: 'NO_RESPONSE', value: 95000 }),
  scenario('brahmaputra mills', 'Brahmaputra Mills', 'SYNTH_MFG', 'Manufacturing', 'CUSTOMER', 'Guwahati', 'Assam', '781001', 'sales', 2, { title: 'Boiler house valves', status: 'CONVERTED', source: 'CALL', category: 'PRODUCT', value: 410000 }, { stage: 'LOST', loss: 'COMPETITOR', competitor: 'Example Valve Works' }, { name: 'Boiler house valves', status: 'ON_HOLD' }, undefined, { status: 'RESOLVED', priority: 'NORMAL', category: 'PRODUCT', subject: 'Valve seat replaced and tested' }),
  scenario('sabarmati clinics', 'Sabarmati Clinics', 'SYNTH_HEALTH', 'Healthcare', 'CUSTOMER', 'Ahmedabad', 'Gujarat', '380015', 'sales', 2, { title: 'Clinic gas piping', status: 'CONVERTED', source: 'REFERRAL', category: 'PROJECT', value: 520000 }, { stage: 'NEGOTIATION' }, { name: 'Clinic gas piping', status: 'ON_HOLD' }, ['DECLINED'], { status: 'CLOSURE_REQUESTED', priority: 'LOW', category: 'SUPPORT', subject: 'Nurse call point reset' }),
  scenario('nilgiri academy', 'Nilgiri Academy', 'SYNTH_EDU', 'Education', 'PROSPECT', 'Udhagamandalam', 'Tamil Nadu', '643001', 'sales', 1, { title: 'Hostel water enquiry', status: 'CLOSED', source: 'SOCIAL', category: 'OTHER', close: 'NO_REQUIREMENT', value: 80000 })
];

function scenario(
  key: string,
  name: string,
  industry: string,
  industryLabel: string,
  lifecycle: Lifecycle,
  city: string,
  state: string,
  pin: string,
  owner: 'sales' | 'manager',
  contactCount: number,
  enquiry: Scenario['enquiry'],
  opportunity?: Scenario['opportunity'],
  project?: Scenario['project'],
  quotes?: QuoteStatus[],
  complaint?: Scenario['complaint']
): Scenario {
  const people = [
    { name: 'Asha Menon', designation: 'Plant Head', role: 'DECISION_MAKER' as const },
    { name: 'Rakesh Iyer', designation: 'Purchase Manager', role: 'APPROVER' as const },
    { name: 'Neha Kulkarni', designation: 'Site Engineer', role: 'INFLUENCER' as const }
  ];
  return { key, name, industry, industryLabel, lifecycle, city, state, pin, owner, contacts: people.slice(0, contactCount), enquiry, opportunity, project, quotes, complaint };
}

const EXPECTED_KEYS = SCENARIOS.map((item) => `synth ${item.key}`);

function keyOf(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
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
  if (!row) throw new Error('Expected a database row.');
  return row;
}

async function seed(): Promise<void> {
  const url = assertLocalCrmDevUrl();
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await assertConnectedCrmDev(client);
    const existing = await client.query<{ display_name_key: string }>('SELECT display_name_key FROM accounts ORDER BY display_name_key');
    const keys = existing.rows.map((row) => row.display_name_key);
    const synth = keys.filter((item) => item.startsWith('synth '));
    if (synth.length === EXPECTED_KEYS.length && keys.length === EXPECTED_KEYS.length && EXPECTED_KEYS.every((item) => synth.includes(item))) {
      console.log('Synthetic business records already exist. No additional rows were inserted.');
      return;
    }
    if (keys.length > 0) {
      throw new Error('Synthetic seed stopped. crm_dev already has business accounts that do not match this dataset.');
    }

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
    const sales = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'sales1@swayam.com' AND is_active = TRUE`);
    const manager = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'manager@swayam.com' AND is_active = TRUE`);
    const engineer = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'engineer@swayam.com' AND is_active = TRUE`);
    const admin = await one<{ id: string }>(client, `SELECT id FROM users WHERE email = 'admin@swayam.com' AND is_active = TRUE`);
    if (!sales.team_id || !manager.team_id) throw new Error('Synthetic seed stopped. The sales users have no preserved team.');
    const currency = (await one<{ currency_code: string }>(client, 'SELECT currency_code FROM organization_profile LIMIT 1')).currency_code;
    const products = (await client.query<{ id: string; name: string; unit_id: string; price: string; rate: string }>(`
      SELECT p.id, p.name, p.unit_id, p.default_price::text AS price, t.rate::text AS rate
      FROM products p JOIN tax_categories t ON t.id = p.tax_category_id
      WHERE p.is_active = TRUE ORDER BY p.code
    `)).rows;
    if (!products.length) throw new Error('Synthetic seed stopped. The product catalogue is empty.');
    const terms = (await one<{ id: string }>(client, `SELECT id FROM quotation_terms WHERE code = 'STANDARD'`)).id;
    const typeId = async (code: string) => (await one<{ id: string; label: string }>(client, 'SELECT id, label FROM account_types WHERE code = $1', [code]));
    const prospectType = await typeId('PROSPECT');
    const customerType = await typeId('CUSTOMER');
    for (const item of SCENARIOS) {
      await client.query('INSERT INTO industries (code, label) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING', [item.industry, item.industryLabel]);
    }

    const accountIds: string[] = [];
    const contactIds: string[] = [];
    const projectIds: Array<string | null> = [];
    const enquiryIds: string[] = [];
    const opportunityIds: Array<string | null> = [];
    const quoteIds: string[] = [];
    let submittedQuoteId = '';
    const complaintIds: string[] = [];

    for (let index = 0; index < SCENARIOS.length; index += 1) {
      const item = SCENARIOS[index];
      const owner = item.owner === 'sales' ? sales : manager;
      const industry = await one<{ id: string; label: string }>(client, 'SELECT id, label FROM industries WHERE code = $1', [item.industry]);
      const accountType = item.lifecycle === 'CUSTOMER' || item.lifecycle === 'INACTIVE' ? customerType : prospectType;
      const email = `office@${item.key.replace(/\s+/g, '-')}.example`;
      const phone = `+91-00000${String(10000 + index).slice(-5)}`;
      const phoneKey = phone.replace(/\D/g, '');
      const account = await one<{ id: string }>(client, `
        INSERT INTO accounts (
          account_code, legal_name, display_name, account_type, industry, lifecycle_status, primary_email, primary_phone,
          billing_line1, city, state, postal_code, country_code, owner_user_id, team_id, notes,
          legal_name_key, display_name_key, email_key, phone_key, industry_id, account_type_id,
          is_active, deactivated_at, created_by, updated_by
        ) VALUES (
          'ACC-' || LPAD(nextval('account_code_seq')::text, 6, '0'),
          $1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'IN', $11, $12, $13,
          $14, $15, $16, $17, $18, $19, $20, CASE WHEN $20 THEN NULL ELSE CURRENT_TIMESTAMP END, $11, $11
        ) RETURNING id
      `, [
        item.name, accountType.label, industry.label, item.lifecycle, email, phone,
        '12 Example Industrial Estate', item.city, item.state, item.pin, owner.id, owner.team_id,
        'Synthetic fictional account for local development.',
        keyOf(item.name), `synth ${item.key}`, email.toLowerCase(), phoneKey, industry.id, accountType.id,
        item.lifecycle !== 'INACTIVE'
      ]);
      accountIds.push(account.id);
      await client.query(
        `INSERT INTO account_channels (account_id, channel_type, value, value_key, sort_order) VALUES ($1, 'EMAIL', $2, $3, 0), ($1, 'PHONE', $4, $5, 1)`,
        [account.id, email, email.toLowerCase(), phone, phoneKey]
      );

      let primaryId = '';
      for (let contactIndex = 0; contactIndex < item.contacts.length; contactIndex += 1) {
        const person = item.contacts[contactIndex];
        const local = person.name.toLowerCase().replace(/[^a-z]+/g, '.');
        const contactEmail = `${local}.${index + 1}@example.com`;
        const mobile = `+91-00000${String(20000 + index * 10 + contactIndex).slice(-5)}`;
        const created = await one<{ id: string }>(client, `
          INSERT INTO contacts (account_id, full_name, designation, email, mobile, buying_role, is_primary, email_key, mobile_key, notes, created_by, updated_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Synthetic fictional contact',$10,$10) RETURNING id
        `, [account.id, person.name, person.designation, contactEmail, mobile, person.role, contactIndex === 0, contactEmail, mobile.replace(/\D/g, ''), owner.id]);
        if (contactIndex === 0) primaryId = created.id;
      }
      contactIds.push(primaryId);

      let projectId: string | null = null;
      if (item.project) {
        const project = await one<{ id: string }>(client, `
          INSERT INTO projects (
            project_code, account_id, name, name_key, description, status, city, state, postal_code, country_code,
            start_date, expected_end_date, actual_end_date, primary_contact_id, owner_user_id, team_id, created_by, updated_by
          ) VALUES (
            'PRJ-' || LPAD(nextval('project_code_seq')::text, 6, '0'),
            $1,$2,$3,'Synthetic fictional project',$4::varchar,$5,$6,$7,'IN',
            CURRENT_DATE - 30, CURRENT_DATE + 90, CASE WHEN $4::text = 'COMPLETED' THEN CURRENT_DATE - 2 ELSE NULL END,
            $8,$9,$10,$9,$9
          ) RETURNING id
        `, [account.id, item.project.name, keyOf(item.project.name), item.project.status, item.city, item.state, item.pin, primaryId, owner.id, owner.team_id]);
        projectId = project.id;
      }
      projectIds.push(projectId);

      const openEnquiry = ['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED'].includes(item.enquiry.status);
      const enquiry = await one<{ id: string }>(client, `
        INSERT INTO enquiries (
          enquiry_no, account_id, contact_id, project_id, source_id, category_id, title, title_key, requirement,
          priority, owner_user_id, team_id, received_date, next_follow_up_at, status, close_reason_id,
          expected_value, currency_code, created_by, updated_by
        ) VALUES (
          'ENQ-' || LPAD(nextval('enquiry_no_seq')::text, 6, '0'),
          $1,$2,$3,
          (SELECT id FROM enquiry_sources WHERE code = $4),
          (SELECT id FROM enquiry_categories WHERE code = $5),
          $6,$7,'Synthetic fictional requirement for a site survey and supply.','MEDIUM',$8,$9,CURRENT_DATE - 14,
          CASE WHEN $10 THEN CURRENT_TIMESTAMP + INTERVAL '3 days' ELSE NULL END,
          CASE WHEN $11::text = 'CONVERTED' THEN 'QUALIFIED' ELSE $11::varchar END,
          CASE WHEN $12::text IS NULL THEN NULL ELSE (SELECT id FROM enquiry_close_reasons WHERE code = $12::text) END,
          $13,$14,$8,$8
        ) RETURNING id
      `, [
        account.id, primaryId, projectId, item.enquiry.source, item.enquiry.category, item.enquiry.title, keyOf(item.enquiry.title),
        owner.id, owner.team_id, openEnquiry || item.enquiry.status === 'CONVERTED', item.enquiry.status, item.enquiry.close ?? null,
        item.enquiry.value, currency
      ]);
      enquiryIds.push(enquiry.id);
    }

    for (let index = 0; index < SCENARIOS.length; index += 1) {
      const item = SCENARIOS[index];
      if (!item.opportunity) {
        opportunityIds.push(null);
        continue;
      }
      if (item.enquiry.status !== 'CONVERTED') throw new Error(`Opportunity on ${item.name} is not tied to a converted enquiry.`);
      const owner = item.owner === 'sales' ? sales : manager;
      const terminal = item.opportunity.stage === 'WON' || item.opportunity.stage === 'LOST';
      const opportunity = await one<{ id: string }>(client, `
        INSERT INTO opportunities (
          opportunity_no, enquiry_id, account_id, contact_id, project_id, title, title_key, description,
          expected_value, currency_code, probability, expected_close_date, stage_id, status, loss_reason_id,
          owner_user_id, team_id, next_follow_up_at, closed_at, closure_note, competitor_name, created_by, updated_by
        ) VALUES (
          'OPP-' || LPAD(nextval('opportunity_no_seq')::text, 6, '0'),
          $1,$2,$3,$4,$5,$6,'Synthetic fictional opportunity',$7,$8,
          (SELECT default_probability FROM opportunity_stages WHERE code = $9::text),
          CURRENT_DATE + 21,
          (SELECT id FROM opportunity_stages WHERE code = $9::text),
          CASE WHEN $9::text = 'WON' THEN 'WON' WHEN $9::text = 'LOST' THEN 'LOST' ELSE 'OPEN' END,
          CASE WHEN $10::text IS NULL THEN NULL ELSE (SELECT id FROM opportunity_loss_reasons WHERE code = $10::text) END,
          $11,$12,
          CASE WHEN $13 THEN NULL ELSE CURRENT_TIMESTAMP + INTERVAL '4 days' END,
          CASE WHEN $13 THEN CURRENT_TIMESTAMP - INTERVAL '5 days' ELSE NULL END,
          CASE WHEN $9::text = 'WON' THEN 'Order confirmed for the site package.' WHEN $9::text = 'LOST' THEN 'The buyer awarded the package to another supplier.' ELSE NULL END,
          $14,$11,$11
        ) RETURNING id
      `, [
        enquiryIds[index], accountIds[index], contactIds[index], projectIds[index], item.enquiry.title, keyOf(item.enquiry.title),
        item.enquiry.value, currency, item.opportunity.stage, item.opportunity.loss ?? null, owner.id, owner.team_id, terminal,
        item.opportunity.competitor ?? null
      ]);
      opportunityIds.push(opportunity.id);
      await client.query(
        `INSERT INTO opportunity_stage_events (opportunity_id, to_stage_id, actor_user_id)
         SELECT $1, id, $2 FROM opportunity_stages WHERE code = $3`,
        [opportunity.id, owner.id, item.opportunity.stage]
      );
      await client.query(
        `UPDATE enquiries SET status = 'CONVERTED', converted_at = CURRENT_TIMESTAMP - INTERVAL '6 days', opportunity_id = $2, next_follow_up_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [enquiryIds[index], opportunity.id]
      );
    }

    for (let index = 0; index < SCENARIOS.length; index += 1) {
      const quotes = SCENARIOS[index].quotes ?? [];
      if (!quotes.length || !opportunityIds[index]) continue;
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      let previous: string | null = null;
      let quotationNo: string | null = null;
      for (let revision = 0; revision < quotes.length; revision += 1) {
        const status = quotes[revision];
        const priced = price(products, status);
        const created: { id: string; quotation_no: string } = await one(client, `
          INSERT INTO quotations (
            quotation_no, revision, previous_quotation_id, account_id, contact_id, project_id, opportunity_id,
            quote_date, valid_until, currency_code, terms_id, status, subtotal, discount_total, tax_total, grand_total,
            owner_user_id, team_id, submitted_at, decided_at, decided_by, sent_at, response_channel, response_at, response_remarks,
            created_by, updated_by
          ) VALUES (
            COALESCE($1, 'QUO-' || LPAD(nextval('quotation_no_seq')::text, 6, '0')),
            $2,$3,$4,$5,$6,$7,
            CURRENT_DATE - CASE WHEN $8::text = 'EXPIRED' THEN 20 ELSE 8 END,
            CURRENT_DATE + CASE WHEN $8::text = 'EXPIRED' THEN -1 ELSE 30 END,
            $9,$10,$8::varchar,$11,$12,$13,$14,$15,$16,
            CASE WHEN $8::text = 'DRAFT' THEN NULL ELSE CURRENT_TIMESTAMP - INTERVAL '4 days' END,
            CASE WHEN $8::text IN ('APPROVED','REJECTED','SENT','ACCEPTED','DECLINED','EXPIRED') THEN CURRENT_TIMESTAMP - INTERVAL '3 days' ELSE NULL END,
            CASE WHEN $8::text IN ('APPROVED','REJECTED','SENT','ACCEPTED','DECLINED','EXPIRED') THEN $17::uuid ELSE NULL END,
            CASE WHEN $8::text IN ('SENT','ACCEPTED','DECLINED','EXPIRED') THEN CURRENT_TIMESTAMP - INTERVAL '2 days' ELSE NULL END,
            CASE WHEN $8::text IN ('ACCEPTED','DECLINED') THEN 'EMAIL' ELSE NULL END,
            CASE WHEN $8::text IN ('ACCEPTED','DECLINED') THEN CURRENT_TIMESTAMP - INTERVAL '1 day' ELSE NULL END,
            CASE WHEN $8::text = 'ACCEPTED' THEN 'Buyer accepted the current revision.' WHEN $8::text = 'DECLINED' THEN 'Buyer declined the current revision.' ELSE NULL END,
            $15,$15
          ) RETURNING id, quotation_no
        `, [
          quotationNo, revision + 1, previous, accountIds[index], contactIds[index], projectIds[index], opportunityIds[index],
          status, currency, terms, priced.subtotal, priced.discount, priced.tax, priced.total, owner.id, owner.team_id, admin.id
        ]);
        previous = created.id;
        quotationNo = created.quotation_no;
        quoteIds.push(created.id);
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
            `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1, 'SUBMITTED', $2, 'Submitted for review')`,
            [created.id, owner.id]
          );
        }
        if (['APPROVED', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED'].includes(status)) {
          await client.query(
            `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1, 'APPROVED', $2, 'Approved against the catalogue rates')`,
            [created.id, admin.id]
          );
        }
        if (status === 'REJECTED') {
          await client.query(
            `INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1, 'REJECTED', $2, 'Rejected pending a revised scope')`,
            [created.id, admin.id]
          );
        }
      }
    }

    for (let index = 0; index < SCENARIOS.length; index += 1) {
      const complaint = SCENARIOS[index].complaint;
      if (!complaint) {
        complaintIds.push('');
        continue;
      }
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      const resolved = ['RESOLVED', 'CLOSURE_REQUESTED', 'CLOSED'].includes(complaint.status);
      const responded = complaint.status !== 'NEW';
      const created = await one<{ id: string }>(client, `
        INSERT INTO complaints (
          complaint_no, account_id, contact_id, project_id, category_id, priority_id, subject, description,
          received_date, assignee_user_id, owner_user_id, team_id, status, waiting_reason, next_review_date,
          resolution_code_id, resolution_summary, waiting_started_at, sla_paused_seconds, closure_requested_at,
          closed_at, closed_by, first_response_at, first_resolved_at, pause_seconds_at_resolution,
          created_by, updated_by, created_at
        ) VALUES (
          'CMP-' || LPAD(nextval('complaint_no_seq')::text, 6, '0'),
          $1,$2,$3,
          (SELECT id FROM complaint_categories WHERE code = $4),
          (SELECT id FROM complaint_priorities WHERE code = $5),
          $6,'Synthetic fictional complaint. No real customer is involved.',
          CURRENT_DATE - CASE WHEN $7::text = 'NEW' THEN 2 ELSE 8 END,
          $8,$9,$10,$7::varchar,
          CASE WHEN $7::text = 'WAITING' THEN 'Waiting for a replacement part from the fictional supplier.' ELSE NULL END,
          CASE WHEN $7::text = 'WAITING' THEN CURRENT_DATE + 2 ELSE NULL END,
          CASE WHEN $11 THEN (SELECT id FROM complaint_resolution_codes WHERE code = 'FIXED') ELSE NULL END,
          CASE WHEN $11 THEN 'The reported fault was corrected on the fictional site.' ELSE NULL END,
          CASE WHEN $7::text = 'WAITING' THEN CURRENT_TIMESTAMP - INTERVAL '1 day' ELSE NULL END,
          CASE WHEN $7::text = 'WAITING' THEN 86400 ELSE 0 END,
          CASE WHEN $7::text IN ('CLOSURE_REQUESTED','CLOSED') THEN CURRENT_TIMESTAMP - INTERVAL '1 day' ELSE NULL END,
          CASE WHEN $7::text = 'CLOSED' THEN CURRENT_TIMESTAMP - INTERVAL '12 hours' ELSE NULL END,
          CASE WHEN $7::text = 'CLOSED' THEN $12::uuid ELSE NULL END,
          CASE WHEN $13 THEN CURRENT_TIMESTAMP - INTERVAL '7 days' ELSE NULL END,
          CASE WHEN $11 THEN CURRENT_TIMESTAMP - INTERVAL '2 days' ELSE NULL END,
          CASE WHEN $11 THEN 0 ELSE NULL END,
          $9,$9,
          CASE WHEN $7::text = 'NEW' THEN CURRENT_TIMESTAMP - INTERVAL '2 days' ELSE CURRENT_TIMESTAMP - INTERVAL '8 days' END
        ) RETURNING id
      `, [
        accountIds[index], contactIds[index], projectIds[index], complaint.category, complaint.priority, complaint.subject,
        complaint.status, engineer.id, owner.id, owner.team_id, resolved, admin.id, responded
      ]);
      complaintIds.push(created.id);
      await client.query(
        `INSERT INTO complaint_events (complaint_id, to_status, actor_user_id, note) VALUES ($1,$2,$3,'Synthetic status recorded for the local dataset')`,
        [created.id, complaint.status, complaint.status === 'CLOSED' ? admin.id : engineer.id]
      );
      if (complaint.status === 'NEW' && complaint.priority === 'URGENT') {
        await client.query(
          `INSERT INTO complaint_sla_notices (complaint_id, kind) VALUES ($1, 'response_breach')`,
          [created.id]
        );
      }
    }

    const activityPlan: Array<[number, string, string]> = [
      [0, 'CALL', 'Spoke with the plant head about the drive cabinet'],
      [1, 'EMAIL', 'Sent the network survey outline'],
      [2, 'CALL', 'Logged the first ward backup call'],
      [3, 'MEETING', 'Met the laboratory committee'],
      [4, 'NOTE', 'Noted the luminaire delivery hold'],
      [5, 'EMAIL', 'Sent the kitchen exhaust checklist'],
      [6, 'CALL', 'Confirmed the yard header visit'],
      [7, 'MEETING', 'Reviewed the yard lighting scope'],
      [8, 'EMAIL', 'Shared the tower plumbing shortlist'],
      [9, 'NOTE', 'Recorded the inverter restart observation'],
      [10, 'CALL', 'Confirmed the budget limitation'],
      [11, 'MEETING', 'Walked the paint shop with maintenance'],
      [12, 'CALL', 'Discussed process water demand'],
      [13, 'EMAIL', 'Sent the sprinkler survey agenda'],
      [14, 'NOTE', 'Recorded that the shelter enquiry went quiet'],
      [15, 'CALL', 'Closed the loop on the valve seat'],
      [16, 'MEETING', 'Reviewed the gas piping comments'],
      [17, 'NOTE', 'Recorded that the hostel enquiry was not required'],
      [0, 'MEETING', 'Reviewed installation photos with the plant head'],
      [4, 'CALL', 'Checked the replacement luminaire date'],
      [6, 'EMAIL', 'Sent the approved utility revision'],
      [9, 'CALL', 'Asked the site lead about the inverter trip'],
      [11, 'EMAIL', 'Sent the revised paint shop scope'],
      [1, 'NOTE', 'Noted the preferred closet location'],
      [7, 'NOTE', 'Noted the safety-gear quantities'],
      [12, 'EMAIL', 'Sent a process water questionnaire'],
      [16, 'CALL', 'Confirmed the nurse call follow-up'],
      [3, 'NOTE', 'Noted the laboratory access window']
    ];
    for (const [index, type, subject] of activityPlan) {
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      await client.query(`
        INSERT INTO activities (activity_type_id, subject, description, occurred_at, account_id, contact_id, project_id, enquiry_id, opportunity_id, owner_user_id, team_id, created_by)
        VALUES ((SELECT id FROM activity_types WHERE code = $1), $2, 'Synthetic fictional activity', CURRENT_TIMESTAMP - ($3 || ' days')::interval, $4,$5,$6,$7,$8,$9,$10,$9)
      `, [type, subject, String(index + 1), accountIds[index], contactIds[index], projectIds[index], enquiryIds[index], opportunityIds[index], owner.id, owner.team_id]);
    }

    const visitPlan: Array<[number, string, string, 'sales' | 'engineer' | 'manager']> = [
      [0, 'SITE', 'COMPLETED', 'sales'],
      [4, 'FOLLOW_UP', 'PLANNED', 'sales'],
      [6, 'TECHNICAL', 'COMPLETED', 'engineer'],
      [9, 'SITE', 'CHECKED_IN', 'sales'],
      [11, 'COMPLAINT', 'COMPLETED', 'engineer'],
      [13, 'OFFICE', 'PLANNED', 'manager'],
      [15, 'TECHNICAL', 'CANCELLED', 'engineer'],
      [16, 'FOLLOW_UP', 'COMPLETED', 'sales']
    ];
    for (const [index, type, status, who] of visitPlan) {
      const person = who === 'engineer' ? engineer : who === 'manager' ? manager : sales;
      const visit = await one<{ id: string }>(client, `
        INSERT INTO visits (
          account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, visit_type, status,
          assignee_user_id, owner_user_id, team_id, planned_at, checked_in_at, checked_out_at, location_label, notes, outcome, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7::varchar,$8::varchar,$9,$10,$11,
          CURRENT_TIMESTAMP + CASE WHEN $8::text = 'PLANNED' THEN INTERVAL '2 days' ELSE INTERVAL '-2 days' END,
          CASE WHEN $8::text IN ('CHECKED_IN','COMPLETED') THEN CURRENT_TIMESTAMP - INTERVAL '2 days' ELSE NULL END,
          CASE WHEN $8::text = 'COMPLETED' THEN CURRENT_TIMESTAMP - INTERVAL '2 days' + INTERVAL '90 minutes' ELSE NULL END,
          $12,'Synthetic fictional visit. This is not an activity copy.',
          CASE WHEN $8::text = 'COMPLETED' THEN 'Visit completed and recorded only as a visit.' ELSE NULL END,
          $10,$10
        ) RETURNING id
      `, [
        accountIds[index], contactIds[index], projectIds[index], enquiryIds[index], opportunityIds[index],
        type === 'COMPLAINT' ? complaintIds[index] : null, type, status, person.id, person.id, person.team_id, `${SCENARIOS[index].city} site`
      ]);
      if (!visit.id) throw new Error('Visit was not created.');
    }

    const priority = async (code: string) => (await one<{ id: string }>(client, 'SELECT id FROM task_priorities WHERE code = $1', [code])).id;
    const normal = await priority('NORMAL');
    const high = await priority('HIGH');
    const urgent = await priority('URGENT');
    const taskIds: Array<{ id: string; assignee: string; kind: string }> = [];
    const addTask = async (index: number, title: string, status: string, dueDays: number, source: string, assignee: { id: string; team_id: string | null }, priorityId: string, enquiry: boolean, opportunity: boolean) => {
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      const created = await one<{ id: string }>(client, `
        INSERT INTO tasks (
          title, description, priority_id, assignee_user_id, owner_user_id, team_id, due_at, status, completed_at,
          account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, source, created_by, updated_by
        ) VALUES (
          $1,'Synthetic fictional task',$2,$3,$4,$5,
          ((date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1)) + ($6 || ' days')::interval + INTERVAL '16 hours') AT TIME ZONE (SELECT timezone FROM organization_profile LIMIT 1)),
          $7::varchar, CASE WHEN $7::text = 'COMPLETED' THEN CURRENT_TIMESTAMP - INTERVAL '1 day' ELSE NULL END,
          $8,$9,$10,$11,$12,$13,$14,$4,$4
        ) RETURNING id
      `, [
        title, priorityId, assignee.id, owner.id, owner.team_id, String(dueDays), status, accountIds[index], contactIds[index], projectIds[index],
        enquiry ? enquiryIds[index] : null, opportunity ? opportunityIds[index] : null,
        source === 'MANUAL' && complaintIds[index] ? complaintIds[index] : null, source
      ]);
      taskIds.push({ id: created.id, assignee: assignee.id, kind: status === 'OPEN' && dueDays < 0 ? 'overdue' : status === 'OPEN' && dueDays > 0 ? 'upcoming' : 'other' });
      if (status !== 'OPEN') {
        await client.query(
          `INSERT INTO task_events (task_id, to_status, actor_user_id) VALUES ($1,$2,$3)`,
          [created.id, status, assignee.id]
        );
      }
    };

    for (let index = 0; index < SCENARIOS.length; index += 1) {
      const status = SCENARIOS[index].enquiry.status;
      if (['NEW', 'ASSIGNED', 'CONTACTED', 'QUALIFIED'].includes(status)) {
        const due = status === 'CONTACTED' ? -1 : status === 'NEW' ? 2 : 0;
        await addTask(index, `Follow up: ${SCENARIOS[index].enquiry.title}`, status === 'QUALIFIED' ? 'IN_PROGRESS' : 'OPEN', due, 'ENQUIRY_FOLLOW_UP', SCENARIOS[index].owner === 'sales' ? sales : manager, normal, true, false);
      }
      const stage = SCENARIOS[index].opportunity?.stage;
      if (stage && stage !== 'WON' && stage !== 'LOST') {
        const due = stage === 'QUALIFICATION' ? -3 : stage === 'PROPOSAL' ? 0 : 3;
        await addTask(index, `Opportunity follow-up: ${SCENARIOS[index].enquiry.title}`, stage === 'NEGOTIATION' && index === 16 ? 'IN_PROGRESS' : 'OPEN', due, 'OPPORTUNITY_FOLLOW_UP', SCENARIOS[index].owner === 'sales' ? sales : manager, high, false, true);
      }
    }
    await addTask(0, 'Confirm drive cabinet serials', 'COMPLETED', -4, 'MANUAL', sales, normal, false, true);
    await addTask(6, 'Photograph the yard header', 'COMPLETED', -3, 'MANUAL', sales, normal, false, true);
    await addTask(9, 'Collect inverter trip logs', 'COMPLETED', -2, 'MANUAL', engineer, high, false, false);
    await addTask(15, 'File the valve test sheet', 'COMPLETED', -6, 'MANUAL', engineer, normal, false, false);
    await addTask(4, 'Chase the luminaire dispatch', 'CANCELLED', -1, 'MANUAL', sales, normal, false, true);
    await addTask(11, 'Pause the paint shop quote', 'CANCELLED', 1, 'MANUAL', sales, normal, false, true);
    await addTask(1, 'Prepare the closet sketch', 'IN_PROGRESS', 0, 'MANUAL', sales, high, true, false);
    await addTask(7, 'Count the yard safety stock', 'IN_PROGRESS', 2, 'MANUAL', sales, normal, false, true);
    await addTask(12, 'Share the water questionnaire', 'OPEN', -2, 'MANUAL', sales, urgent, true, false);
    await addTask(13, 'Book the sprinkler survey', 'OPEN', 0, 'MANUAL', manager, normal, false, true);
    await addTask(8, 'Send the plumbing comparison', 'OPEN', 5, 'MANUAL', manager, normal, true, false);

    const interestPlan: Array<[number, string, string, string]> = [
      [0, 'PIPING', 'MS Pipes', 'HIGH'],
      [6, 'VALVES', 'Gate', 'HIGH'],
      [7, 'SAFETY', 'Helmets', 'MEDIUM'],
      [9, 'FITTINGS', 'Flanges', 'MEDIUM'],
      [12, 'PIPING', 'HDPE', 'LOW'],
      [16, 'PIPING', 'SS Pipes', 'HIGH']
    ];
    for (const [index, category, subcategory, level] of interestPlan) {
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      await client.query(`
        INSERT INTO product_interests (
          account_id, project_id, opportunity_id, category_id, subcategory_id, subcategory_key, interest_level,
          owner_user_id, team_id, created_by, updated_by
        ) VALUES (
          $1,$2,$3,
          (SELECT id FROM interest_categories WHERE code = $4::text),
          (SELECT s.id FROM interest_subcategories s JOIN interest_categories c ON c.id = s.category_id WHERE c.code = $4::text AND s.label = $5::text),
          lower($5::text), $6, $7, $8, $7, $7
        )
      `, [accountIds[index], projectIds[index], opportunityIds[index], category, subcategory, level, owner.id, owner.team_id]);
    }

    const competitors: Array<[number, string, string]> = [
      [6, 'Example Bridge Supplies', 'AT_PAR'],
      [11, 'Example Paint Systems', 'ABOVE'],
      [15, 'Example Valve Works', 'BELOW'],
      [4, 'Example Retail Lighting', 'UNKNOWN']
    ];
    for (const [index, name, position] of competitors) {
      const owner = SCENARIOS[index].owner === 'sales' ? sales : manager;
      await client.query(`
        INSERT INTO competitor_observations (
          competitor_name, competitor_key, pricing_position, account_id, project_id, observed_on, notes, owner_user_id, team_id, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5,CURRENT_DATE - 4,'Synthetic fictional competitor note',$6,$7,$6,$6)
      `, [name, keyOf(name), position, accountIds[index], projectIds[index], owner.id, owner.team_id]);
    }

    const documentParents: Array<['ACCOUNT' | 'QUOTATION' | 'COMPLAINT', string]> = [
      ['ACCOUNT', accountIds[0]],
      ['QUOTATION', quoteIds[0]],
      ['COMPLAINT', complaintIds[0]]
    ];
    for (const [parentType, parentId] of documentParents) {
      await client.query(`
        INSERT INTO documents (
          document_no, parent_type, parent_id, original_filename, normalized_filename, file_extension, mime_type, file_size,
          storage_provider, storage_status, storage_key, uploaded_by
        ) VALUES (
          'DOC-' || LPAD(nextval('document_no_seq')::text, 6, '0'),
          $1,$2,'site-note-not-stored.pdf','site-note-not-stored.pdf','pdf','application/pdf',12000,
          'MOCK','MOCK_NOT_PERSISTED',NULL,$3
        )
      `, [parentType, parentId, sales.id]);
    }

    const { insertNotification } = await import('../modules/pipeline/notifications.repository');
    const notificationClient = client as unknown as import('pg').PoolClient;
    const notify = async (userId: string, kind: string, body: string, entityType: string, entityId: string) => {
      await insertNotification({
        userId,
        kind,
        title: kind,
        body,
        entityType,
        entityId,
        dedupeKey: `synth:${kind}:${entityId}`
      }, notificationClient, true);
    };
    const overdue = taskIds.find((task) => task.kind === 'overdue');
    const upcoming = taskIds.find((task) => task.kind === 'upcoming');
    const enquiryTask = taskIds.find((task) => task.kind === 'other' || task.kind === 'upcoming');
    if (!overdue || !upcoming || !enquiryTask) throw new Error('Synthetic tasks did not include the expected due dates.');
    await notify(overdue.assignee, 'task.overdue', 'A synthetic task is overdue.', 'task', overdue.id);
    await notify(upcoming.assignee, 'task.due', 'A synthetic task is coming due.', 'task', upcoming.id);
    await notify(enquiryTask.assignee, 'task.assigned', 'A synthetic task was assigned.', 'task', enquiryTask.id);
    await notify(manager.id, 'enquiry.assigned', 'A new synthetic enquiry is waiting.', 'enquiry', enquiryIds[2]);
    const urgentComplaint = complaintIds[11];
    await notify(engineer.id, 'complaint.assigned', 'A synthetic complaint is assigned.', 'complaint', urgentComplaint);
    await notify(engineer.id, 'complaint.sla.response_breach', 'The synthetic urgent complaint is past its response window.', 'complaint', urgentComplaint);
    if (!submittedQuoteId) throw new Error('Synthetic seed did not create a submitted quotation.');
    await notify(admin.id, 'quotation.submitted', 'A synthetic quotation was submitted.', 'quotation', submittedQuoteId);

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata) VALUES ($1, 'business.seed', 'database', $2::jsonb)`,
      [admin.id, JSON.stringify({ database: 'crm_dev', accounts: SCENARIOS.length })]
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
      UNION ALL SELECT 'tasks', COUNT(*)::int FROM tasks
      UNION ALL SELECT 'activities', COUNT(*)::int FROM activities
      UNION ALL SELECT 'visits', COUNT(*)::int FROM visits
      UNION ALL SELECT 'complaints', COUNT(*)::int FROM complaints
      UNION ALL SELECT 'notifications', COUNT(*)::int FROM notifications
      UNION ALL SELECT 'documents', COUNT(*)::int FROM documents
    `);
    await client.query('COMMIT');
    console.log(JSON.stringify({ database: 'crm_dev', counts: counts.rows }));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

function price(products: Array<{ id: string; name: string; unit_id: string; price: string; rate: string }>, status: string) {
  const chosen = products.slice(0, Math.min(2, products.length));
  const lines = chosen.map((product, index) => {
    const quantity = index === 0 ? 2 : 1;
    const discountPct = status === 'REJECTED' ? 0 : 5;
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

if (require.main === module) {
  seed().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Synthetic seed failed.');
    process.exit(1);
  });
}

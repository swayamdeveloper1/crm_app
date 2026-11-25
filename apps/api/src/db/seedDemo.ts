import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const KEEPERS = ['admin@swayam.com', 'manager@swayam.com', 'sales1@swayam.com', 'engineer@swayam.com'];
const DEMO_TEAMS = ['DEMO North Sales', 'DEMO South Sales', 'DEMO West Sales', 'DEMO Service Desk'];

function databaseUrl(): string {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is not set');
  const url = new URL(raw);
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || !['5432', '5433'].includes(url.port)) {
    throw new Error('Demo seed is limited to local PostgreSQL on port 5432 or 5433');
  }
  url.pathname = '/crm_dev';
  return url.toString();
}

async function one<T extends pg.QueryResultRow>(client: pg.Client, sql: string, params: unknown[] = []): Promise<T> {
  const result = await client.query<T>(sql, params);
  if (!result.rows[0]) throw new Error('Expected a database row');
  return result.rows[0];
}

async function seedBusiness(client: pg.Client) {
  const existing = await client.query(`SELECT id FROM accounts WHERE display_name_key = 'demo harbour mills pvt ltd'`);
  if (existing.rowCount) {
    console.log('Demo business records already exist. No additional rows were inserted.');
    return;
  }
  for (const name of DEMO_TEAMS) {
    await client.query(`INSERT INTO teams (name) SELECT $1::varchar WHERE NOT EXISTS (SELECT 1 FROM teams WHERE name = $1::varchar)`, [name]);
  }
  const admin = await one<{ id: string }>(client, `SELECT id FROM users WHERE email = 'admin@swayam.com'`);
  const manager = await one<{ id: string }>(client, `SELECT id FROM users WHERE email = 'manager@swayam.com'`);
  const sales = await one<{ id: string; team_id: string }>(client, `SELECT id, team_id FROM users WHERE email = 'sales1@swayam.com'`);
  const engineer = await one<{ id: string }>(client, `SELECT id FROM users WHERE email = 'engineer@swayam.com'`);
  if (!sales.team_id) throw new Error('The sales executive has no team, so demo records were not created');
  const org = await one<{ currency_code: string }>(client, `SELECT currency_code FROM organization_profile LIMIT 1`);
  const currency = org.currency_code;
  const customerType = await one<{ id: string; label: string }>(client, `SELECT id, label FROM account_types WHERE code = 'CUSTOMER'`);
  const prospectType = await one<{ id: string; label: string }>(client, `SELECT id, label FROM account_types WHERE code = 'PROSPECT'`);
  const industries = [
    ['DEMO_TEXTILE', 'Textiles'],
    ['DEMO_HEALTH', 'Healthcare'],
    ['DEMO_LOGISTICS', 'Logistics'],
    ['DEMO_MANUFACTURING', 'Manufacturing']
  ];
  for (const [code, label] of industries) {
    await client.query(`INSERT INTO industries (code, label) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`, [code, label]);
  }
  const industry = async (code: string) => one<{ id: string; label: string }>(client, `SELECT id, label FROM industries WHERE code = $1`, [code]);
  const textile = await industry('DEMO_TEXTILE');
  const health = await industry('DEMO_HEALTH');
  const logistics = await industry('DEMO_LOGISTICS');
  const manufacturing = await industry('DEMO_MANUFACTURING');
  const source = async (code: string) => (await one<{ id: string }>(client, `SELECT id FROM enquiry_sources WHERE code = $1`, [code])).id;
  const category = async (code: string) => (await one<{ id: string }>(client, `SELECT id FROM enquiry_categories WHERE code = $1`, [code])).id;
  const budgetReason = (await one<{ id: string }>(client, `SELECT id FROM enquiry_close_reasons WHERE code = 'BUDGET'`)).id;
  const stage = async (code: string) => one<{ id: string; default_probability: number }>(client, `SELECT id, default_probability FROM opportunity_stages WHERE code = $1`, [code]);
  const qualification = await stage('QUALIFICATION');
  const needs = await stage('NEEDS_ANALYSIS');
  const proposal = await stage('PROPOSAL');
  const negotiation = await stage('NEGOTIATION');
  const unit = (await one<{ id: string }>(client, `SELECT id FROM units WHERE code = 'EA'`)).id;
  const hour = (await one<{ id: string }>(client, `SELECT id FROM units WHERE code = 'HR'`)).id;
  const tax = await one<{ id: string; rate: string }>(client, `SELECT id, rate::text FROM tax_categories WHERE code = 'STANDARD'`);
  const productCategory = (await one<{ id: string }>(client, `SELECT id FROM product_categories WHERE code = 'PRODUCT'`)).id;
  const serviceCategory = (await one<{ id: string }>(client, `SELECT id FROM product_categories WHERE code = 'SERVICE'`)).id;
  const terms = (await one<{ id: string }>(client, `SELECT id FROM quotation_terms WHERE code = 'STANDARD'`)).id;
  const taskPriority = (await one<{ id: string }>(client, `SELECT id FROM task_priorities WHERE code = 'NORMAL'`)).id;
  const complaintCategory = async (code: string) => (await one<{ id: string }>(client, `SELECT id FROM complaint_categories WHERE code = $1`, [code])).id;
  const complaintPriority = async (code: string) => (await one<{ id: string }>(client, `SELECT id FROM complaint_priorities WHERE code = $1`, [code])).id;
  const fixed = (await one<{ id: string }>(client, `SELECT id FROM complaint_resolution_codes WHERE code = 'FIXED'`)).id;
  const activityType = async (code: string) => (await one<{ id: string }>(client, `SELECT id FROM activity_types WHERE code = $1`, [code])).id;

  const accounts = [
    ['DEMO Harbour Mills Pvt Ltd', 'demo harbour mills pvt ltd', customerType, manufacturing, 'CUSTOMER', 'Kochi', 'Kerala', 'accounts@harbour-mills.example'],
    ['DEMO Sagar Textiles', 'demo sagar textiles', customerType, textile, 'CUSTOMER', 'Surat', 'Gujarat', 'office@sagar-textiles.example'],
    ['DEMO Nilgiri Clinics', 'demo nilgiri clinics', prospectType, health, 'PROSPECT', 'Coimbatore', 'Tamil Nadu', 'admin@nilgiri-clinics.example'],
    ['DEMO Deccan Logistics', 'demo deccan logistics', prospectType, logistics, 'PROSPECT', 'Hyderabad', 'Telangana', 'desk@deccan-logistics.example']
  ] as const;
  const accountIds: string[] = [];
  for (const row of accounts) {
    const created = await one<{ id: string }>(client, `
      INSERT INTO accounts (
        account_code, legal_name, display_name, account_type, industry, lifecycle_status, primary_email,
        city, state, country_code, owner_user_id, team_id, notes, legal_name_key, display_name_key, email_key,
        industry_id, account_type_id, created_by, updated_by
      ) VALUES (
        'ACC-' || LPAD(nextval('account_code_seq')::text, 6, '0'),
        $1, $1, $2, $3, $4, $5, $6, $7, 'IN', $8, $9, 'DEMO fictional account', $10, $10, $11, $12, $13, $8, $8
      ) RETURNING id`, [row[0], row[2].label, row[3].label, row[4], row[7], row[5], row[6], sales.id, sales.team_id, row[1], row[7].toLowerCase(), row[3].id, row[2].id]);
    accountIds.push(created.id);
  }

  const contacts = [
    ['Meera Nair', 'Plant Head', 'DECISION_MAKER'],
    ['Arjun Shah', 'Purchase Manager', 'APPROVER'],
    ['Lakshmi Iyer', 'Administrator', 'INFLUENCER'],
    ['Farhan Qureshi', 'Operations Lead', 'END_USER']
  ];
  const contactIds: string[] = [];
  for (let index = 0; index < contacts.length; index += 1) {
    const created = await one<{ id: string }>(client, `
      INSERT INTO contacts (account_id, full_name, designation, buying_role, is_primary, notes, created_by, updated_by)
      VALUES ($1, $2, $3, $4, TRUE, 'DEMO fictional contact', $5, $5) RETURNING id`,
      [accountIds[index], contacts[index][0], contacts[index][1], contacts[index][2], sales.id]);
    contactIds.push(created.id);
  }

  const projects = [
    ['DEMO Rooftop Array', 'demo rooftop array', 'ACTIVE', '2026-10-01', '2026-12-20'],
    ['DEMO Dye House Power', 'demo dye house power', 'ON_HOLD', '2026-09-15', '2027-01-15'],
    ['DEMO Clinic Backup', 'demo clinic backup', 'PLANNED', '2026-11-20', '2027-02-01'],
    ['DEMO Yard Lighting', 'demo yard lighting', 'COMPLETED', '2026-06-01', '2026-09-30']
  ];
  const projectIds: string[] = [];
  for (let index = 0; index < projects.length; index += 1) {
    const created = await one<{ id: string }>(client, `
      INSERT INTO projects (
        project_code, account_id, name, name_key, description, status, city, state, country_code,
        start_date, expected_end_date, primary_contact_id, owner_user_id, team_id, created_by, updated_by
      ) VALUES (
        'PRJ-' || LPAD(nextval('project_code_seq')::text, 6, '0'),
        $1, $2, $3, 'DEMO fictional project', $4, $5, $6, 'IN', $7, $8, $9, $10, $11, $10, $10
      ) RETURNING id`, [accountIds[index], projects[index][0], projects[index][1], projects[index][2], accounts[index][5], accounts[index][6], projects[index][3], projects[index][4], contactIds[index], sales.id, sales.team_id]);
    projectIds.push(created.id);
  }

  const enquiries = [
    ['DEMO Panel enquiry', 'demo panel enquiry', 'NEW', 48000, 'WEBSITE', 'PRODUCT', null],
    ['DEMO Dye house service', 'demo dye house service', 'CONTACTED', 125000, 'CALL', 'SERVICE', null],
    ['DEMO Clinic qualification', 'demo clinic qualification', 'QUALIFIED', 76000, 'REFERRAL', 'PROJECT', null],
    ['DEMO Yard budget close', 'demo yard budget close', 'CLOSED', 34000, 'EMAIL', 'PRICING', budgetReason]
  ] as const;
  const enquiryIds: string[] = [];
  for (let index = 0; index < enquiries.length; index += 1) {
    const created = await one<{ id: string }>(client, `
      INSERT INTO enquiries (
        enquiry_no, account_id, contact_id, project_id, source_id, category_id, title, title_key, requirement,
        priority, owner_user_id, team_id, received_date, next_follow_up_at, status, close_reason_id,
        expected_value, currency_code, created_by, updated_by
      ) VALUES (
        'ENQ-' || LPAD(nextval('enquiry_no_seq')::text, 6, '0'),
        $1, $2, $3, $4, $5, $6, $7, 'DEMO fictional requirement for a site survey and supply.',
        'MEDIUM', $8, $9, CURRENT_DATE - 12, CASE WHEN $10 = 'CLOSED' THEN NULL ELSE CURRENT_TIMESTAMP + INTERVAL '3 days' END,
        $10, $11, $12, $13, $8, $8
      ) RETURNING id`, [
      accountIds[index], contactIds[index], projectIds[index], await source(enquiries[index][4]), await category(enquiries[index][5]),
      enquiries[index][0], enquiries[index][1], sales.id, sales.team_id, enquiries[index][2], enquiries[index][6], enquiries[index][3], currency
    ]);
    enquiryIds.push(created.id);
  }

  const opportunities = [
    ['DEMO Harbour supply', 'demo harbour supply', qualification, 48000, null],
    ['DEMO Sagar retrofit', 'demo sagar retrofit', needs, 125000, null],
    ['DEMO Nilgiri backup', 'demo nilgiri backup', proposal, 76000, enquiryIds[2]],
    ['DEMO Deccan lighting', 'demo deccan lighting', negotiation, 34000, null]
  ] as const;
  const opportunityIds: string[] = [];
  for (let index = 0; index < opportunities.length; index += 1) {
    const target = opportunities[index][2];
    const created = await one<{ id: string }>(client, `
      INSERT INTO opportunities (
        opportunity_no, enquiry_id, account_id, contact_id, project_id, title, title_key, description,
        expected_value, currency_code, probability, expected_close_date, stage_id, owner_user_id, team_id,
        next_follow_up_at, created_by, updated_by
      ) VALUES (
        'OPP-' || LPAD(nextval('opportunity_no_seq')::text, 6, '0'),
        $1, $2, $3, $4, $5, $6, 'DEMO fictional opportunity', $7, $8, $9, CURRENT_DATE + 30, $10, $11, $12,
        CURRENT_TIMESTAMP + INTERVAL '4 days', $11, $11
      ) RETURNING id`, [
      opportunities[index][4], accountIds[index], contactIds[index], projectIds[index], opportunities[index][0], opportunities[index][1],
      opportunities[index][3], currency, target.default_probability, target.id, sales.id, sales.team_id
    ]);
    opportunityIds.push(created.id);
    await client.query(`INSERT INTO opportunity_stage_events (opportunity_id, to_stage_id, actor_user_id) VALUES ($1, $2, $3)`, [created.id, qualification.id, sales.id]);
    if (target.id !== qualification.id) {
      await client.query(`INSERT INTO opportunity_stage_events (opportunity_id, from_stage_id, to_stage_id, actor_user_id) VALUES ($1, $2, $3, $4)`, [created.id, qualification.id, target.id, sales.id]);
    }
  }
  await client.query(`UPDATE enquiries SET status = 'CONVERTED', opportunity_id = $2, converted_at = CURRENT_TIMESTAMP, updated_by = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [enquiryIds[2], opportunityIds[2], sales.id]);

  const products = [
    ['DEMO-PANEL', 'DEMO Solar panel 540W', productCategory, unit, 1000],
    ['DEMO-INVERTER', 'DEMO String inverter 50kW', productCategory, unit, 4500],
    ['DEMO-CABLE', 'DEMO DC cable set', productCategory, unit, 180],
    ['DEMO-INSTALL', 'DEMO Installation visit', serviceCategory, hour, 2500]
  ] as const;
  const productIds: string[] = [];
  for (const product of products) {
    const created = await one<{ id: string }>(client, `
      INSERT INTO products (code, name, description, category_id, unit_id, tax_category_id, default_price, created_by, updated_by)
      VALUES ($1, $2, 'DEMO catalogue item', $3, $4, $5, $6, $7, $7) RETURNING id`,
      [product[0], product[1], product[2], product[3], tax.id, product[4], admin.id]);
    productIds.push(created.id);
  }

  const quoteStatuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'SENT'] as const;
  for (let index = 0; index < quoteStatuses.length; index += 1) {
    const status = quoteStatuses[index];
    const subtotal = 2000;
    const discount = 200;
    const taxAmount = 90;
    const total = 1890;
    const created = await one<{ id: string }>(client, `
      INSERT INTO quotations (
        quotation_no, revision, account_id, contact_id, project_id, opportunity_id, quote_date, valid_until,
        currency_code, terms_id, status, subtotal, discount_total, tax_total, grand_total, owner_user_id, team_id,
        submitted_at, decided_at, decided_by, sent_at, created_by, updated_by
      ) VALUES (
        'QUO-' || LPAD(nextval('quotation_no_seq')::text, 6, '0'), 1, $1, $2, $3, $4, CURRENT_DATE, CURRENT_DATE + 21,
        $5, $6, $7, $8, $9, $10, $11, $12, $13,
        CASE WHEN $7::varchar = 'DRAFT' THEN NULL ELSE CURRENT_TIMESTAMP END,
        CASE WHEN $7::varchar IN ('APPROVED', 'SENT') THEN CURRENT_TIMESTAMP ELSE NULL END,
        CASE WHEN $7::varchar IN ('APPROVED', 'SENT') THEN $14::uuid ELSE NULL END,
        CASE WHEN $7::varchar = 'SENT' THEN CURRENT_TIMESTAMP ELSE NULL END,
        $12, $12
      ) RETURNING id`, [
      accountIds[index], contactIds[index], projectIds[index], opportunityIds[index], currency, terms, status,
      subtotal, discount, taxAmount, total, sales.id, sales.team_id, manager.id
    ]);
    await client.query(`
      INSERT INTO quotation_lines (
        quotation_id, line_no, product_id, description, quantity, unit_id, rate, discount_pct, tax_rate,
        line_subtotal, discount_amount, tax_amount, line_total
      ) VALUES ($1, 1, $2, $3, 2, $4, 1000, 10, $5, 2000, 200, 90, 1890)`,
      [created.id, productIds[0], products[0][1], unit, tax.rate]);
    if (status !== 'DRAFT') {
      await client.query(`INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1, 'SUBMITTED', $2, 'DEMO submitted for review')`, [created.id, sales.id]);
    }
    if (status === 'APPROVED' || status === 'SENT') {
      await client.query(`INSERT INTO quotation_decisions (quotation_id, action, actor_user_id, remarks) VALUES ($1, 'APPROVED', $2, 'DEMO approved by the sales manager')`, [created.id, manager.id]);
    }
  }

  const call = await activityType('CALL');
  const email = await activityType('EMAIL');
  const meeting = await activityType('MEETING');
  const note = await activityType('NOTE');
  const activities = [
    [call, 'DEMO Discovery call', sales.id, sales.team_id, null],
    [email, 'DEMO Proposal email', sales.id, sales.team_id, null],
    [meeting, 'DEMO Site meeting', sales.id, sales.team_id, null],
    [note, 'DEMO Service note', engineer.id, null, null]
  ] as const;
  for (let index = 0; index < activities.length; index += 1) {
    await client.query(`
      INSERT INTO activities (activity_type_id, subject, description, occurred_at, account_id, contact_id, project_id, owner_user_id, team_id, created_by)
      VALUES ($1, $2, 'DEMO fictional activity', CURRENT_TIMESTAMP - ($3 || ' days')::interval, $4, $5, $6, $7, $8, $7)`,
      [activities[index][0], activities[index][1], String(index + 1), accountIds[index], contactIds[index], projectIds[index], activities[index][2], activities[index][3]]);
  }

  await client.query(`
    INSERT INTO tasks (title, priority_id, assignee_user_id, owner_user_id, team_id, due_at, status, completed_at, account_id, contact_id, enquiry_id, source, created_by, updated_by)
    VALUES
      ('DEMO Follow up: dye house service', $1, $2, $2, $3, CURRENT_TIMESTAMP + INTERVAL '3 days', 'OPEN', NULL, $4, $5, $6, 'ENQUIRY_FOLLOW_UP', $2, $2),
      ('DEMO Follow up: clinic qualification', $1, $2, $2, $3, CURRENT_TIMESTAMP - INTERVAL '2 days', 'OPEN', NULL, $7, $8, $9, 'ENQUIRY_FOLLOW_UP', $2, $2)`,
    [taskPriority, sales.id, sales.team_id, accountIds[1], contactIds[1], enquiryIds[1], accountIds[2], contactIds[2], enquiryIds[2]]);
  await client.query(`
    INSERT INTO tasks (title, priority_id, assignee_user_id, owner_user_id, team_id, due_at, status, completed_at, account_id, contact_id, source, created_by, updated_by)
    VALUES ('DEMO Prepare yard recap', $1, $2, $2, $3, CURRENT_TIMESTAMP - INTERVAL '5 days', 'COMPLETED', CURRENT_TIMESTAMP - INTERVAL '1 day', $4, $5, 'MANUAL', $2, $2)`,
    [taskPriority, sales.id, sales.team_id, accountIds[3], contactIds[3]]);
  const serviceTask = await one<{ id: string }>(client, `
    INSERT INTO tasks (title, priority_id, assignee_user_id, owner_user_id, due_at, status, account_id, contact_id, source, created_by, updated_by)
    VALUES ('DEMO Confirm panel serial', $1, $2, $2, CURRENT_TIMESTAMP + INTERVAL '2 days', 'OPEN', $3, $4, 'MANUAL', $2, $2) RETURNING id`,
    [taskPriority, engineer.id, accountIds[0], contactIds[0]]);
  await client.query(`INSERT INTO task_events (task_id, to_status, actor_user_id) VALUES ($1, 'OPEN', $2)`, [serviceTask.id, engineer.id]);

  const complaints = [
    ['DEMO Inverter alarm', 'ASSIGNED', 'PRODUCT', 'HIGH', null, null],
    ['DEMO Cable delivery', 'IN_PROGRESS', 'DELIVERY', 'NORMAL', null, null],
    ['DEMO Site access wait', 'WAITING', 'INSTALLATION', 'NORMAL', 'Waiting for the site engineer to confirm the panel serial number.', 7],
    ['DEMO Billing query', 'RESOLVED', 'BILLING', 'LOW', null, null]
  ] as const;
  for (let index = 0; index < complaints.length; index += 1) {
    const row = complaints[index];
    const created = await one<{ id: string }>(client, `
      INSERT INTO complaints (
        complaint_no, account_id, contact_id, project_id, category_id, priority_id, subject, description,
        received_date, assignee_user_id, owner_user_id, status, waiting_reason, next_review_date,
        waiting_started_at, resolution_code_id, resolution_summary, created_by, updated_by
      ) VALUES (
        'TCK-' || LPAD(nextval('complaint_no_seq')::text, 6, '0'),
        $1, $2, $3, $4, $5, $6, 'DEMO fictional service request.', CURRENT_DATE - 4, $7, $7, $8, $9,
        CASE WHEN $8::varchar = 'WAITING' THEN CURRENT_DATE + $10::int ELSE NULL END,
        CASE WHEN $8::varchar = 'WAITING' THEN CURRENT_TIMESTAMP ELSE NULL END,
        CASE WHEN $8::varchar = 'RESOLVED' THEN $11::uuid ELSE NULL END,
        CASE WHEN $8::varchar = 'RESOLVED' THEN 'DEMO the billing reference was explained to the account contact.' ELSE NULL END,
        $7, $7
      ) RETURNING id`, [
      accountIds[index], contactIds[index], projectIds[index], await complaintCategory(row[2]), await complaintPriority(row[3]),
      row[0], engineer.id, row[1], row[4], row[5] ?? 0, fixed
    ]);
    await client.query(`INSERT INTO complaint_events (complaint_id, to_status, actor_user_id, note) VALUES ($1, $2, $3, 'DEMO status recorded')`, [created.id, row[1], engineer.id]);
    if (index === 0) {
      await client.query(`UPDATE tasks SET complaint_id = $1 WHERE id = $2`, [created.id, serviceTask.id]);
    }
  }
  await client.query(`UPDATE activities SET complaint_id = (SELECT id FROM complaints WHERE subject = 'DEMO Billing query') WHERE subject = 'DEMO Service note'`);

  const notices = [
    [admin.id, 'enquiry.assigned', 'DEMO records are ready', 'DEMO sample accounts and enquiries are available in the local workspace.', 'demo:admin'],
    [manager.id, 'quotation.submitted', 'DEMO quotation is waiting', 'DEMO a quotation has been submitted for approval.', 'demo:manager'],
    [sales.id, 'task.assigned', 'DEMO follow-up is due', 'DEMO a follow-up task is assigned to you.', 'demo:sales'],
    [engineer.id, 'complaint.assigned', 'DEMO service request assigned', 'DEMO a service request is assigned to you.', 'demo:engineer']
  ];
  for (const notice of notices) {
    await client.query(`
      INSERT INTO notifications (user_id, kind, title, body, dedupe_key)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (dedupe_key) DO NOTHING`, notice);
  }
  await client.query(`
    INSERT INTO audit_logs (actor_user_id, action, entity_type, metadata)
    VALUES
      ($1, 'demo.seeded', 'account', '{"marker":"DEMO"}'),
      ($1, 'demo.seeded', 'enquiry', '{"marker":"DEMO"}'),
      ($1, 'demo.seeded', 'quotation', '{"marker":"DEMO"}'),
      ($1, 'demo.seeded', 'complaint', '{"marker":"DEMO"}')`, [admin.id]);
  console.log('Demo business records created.');
}

async function seedField(client: pg.Client) {
  const existing = await client.query(`SELECT id FROM visits WHERE notes = 'DEMO site visit at Harbour Mills'`);
  if (existing.rowCount) {
    console.log('Demo visits, product interest, and competitor observations already exist.');
    return;
  }
  const account = await client.query<{ id: string; display_name_key: string }>(`
    SELECT id, display_name_key FROM accounts
    WHERE display_name_key IN ('demo harbour mills pvt ltd', 'demo sagar textiles', 'demo nilgiri clinics', 'demo deccan logistics')`);
  if (account.rowCount !== 4) {
    console.log('Demo accounts are missing, so visits, product interest, and competitor observations were not added.');
    return;
  }
  const byName = new Map(account.rows.map((row) => [row.display_name_key, row.id]));
  const sales = await one<{ id: string; team_id: string }>(client, `SELECT id, team_id FROM users WHERE email = 'sales1@swayam.com'`);
  const engineer = await one<{ id: string; team_id: string | null }>(client, `SELECT id, team_id FROM users WHERE email = 'engineer@swayam.com'`);
  const linked = async (table: 'contacts' | 'projects' | 'opportunities' | 'complaints', accountId: string, extra?: string) => {
    const result = await client.query<{ id: string }>(`SELECT id FROM ${table} WHERE account_id = $1 ${extra ?? ''} ORDER BY created_at LIMIT 1`, [accountId]);
    return result.rows[0]?.id ?? null;
  };
  const harbour = byName.get('demo harbour mills pvt ltd')!;
  const sagar = byName.get('demo sagar textiles')!;
  const nilgiri = byName.get('demo nilgiri clinics')!;
  const deccan = byName.get('demo deccan logistics')!;
  const insertVisit = async (row: unknown[]) => (await one<{ id: string }>(client, `
    INSERT INTO visits (
      account_id, contact_id, project_id, enquiry_id, opportunity_id, complaint_id, visit_type, status,
      assignee_user_id, owner_user_id, team_id, planned_at, checked_in_at, checked_out_at,
      latitude, longitude, location_label, notes, discussion_summary, outcome, next_action, created_by, updated_by
    ) VALUES (
      $1, $2, $3, NULL, $4, $5, $6, $7, $8, $8, $9, $10::timestamptz, $11::timestamptz, $12::timestamptz,
      $13, $14, $15, $16, $17, $18, $19, $8, $8
    ) RETURNING id`, row)).id;

  const harbourVisit = await insertVisit([
    harbour, await linked('contacts', harbour), await linked('projects', harbour), await linked('opportunities', harbour), null,
    'SITE', 'COMPLETED', sales.id, sales.team_id,
    '2026-11-16 10:00+05:30', '2026-11-16 10:12+05:30', '2026-11-16 11:05+05:30',
    9.931233, 76.267304, 'Kochi plant gate',
    'DEMO site visit at Harbour Mills',
    'Reviewed the rooftop pipe route and valve positions for the array.',
    'Customer asked for a CPVC and valve comparison.',
    'Send the piping schedule with the quotation.'
  ]);
  const sagarVisit = await insertVisit([
    sagar, await linked('contacts', sagar), await linked('projects', sagar), await linked('opportunities', sagar), null,
    'OFFICE', 'PLANNED', sales.id, sales.team_id,
    '2026-11-21 15:00+05:30', null, null,
    null, null, 'Surat purchase office',
    'DEMO office visit planned with Sagar Textiles',
    null, null, 'Confirm the dye-house fitting list before the meeting.'
  ]);
  await insertVisit([
    nilgiri, await linked('contacts', nilgiri), await linked('projects', nilgiri), await linked('opportunities', nilgiri), null,
    'FOLLOW_UP', 'COMPLETED', sales.id, sales.team_id,
    '2026-11-12 09:30+05:30', '2026-11-12 09:40+05:30', '2026-11-12 10:15+05:30',
    null, null, 'Coimbatore clinic office',
    'DEMO follow-up visit at Nilgiri Clinics',
    'Discussed washroom fixtures for the backup block. Location was not captured.',
    'Interest is limited to selected fixtures.',
    'Share the fixture shortlist.'
  ]);
  const complaint = await linked('complaints', harbour, `AND subject = 'DEMO Inverter alarm'`);
  const serviceVisit = await insertVisit([
    harbour, await linked('contacts', harbour), await linked('projects', harbour), null, complaint,
    'COMPLAINT', 'COMPLETED', engineer.id, engineer.team_id,
    '2026-11-17 14:00+05:30', '2026-11-17 14:08+05:30', '2026-11-17 15:20+05:30',
    null, null, 'Harbour Mills inverter room',
    'DEMO complaint visit for the inverter alarm',
    'Checked the alarm panel and the nearby safety gear store.',
    'Alarm cleared after the serial check. Safety stock is low.',
    'Record the replacement helmet and glove requirement.'
  ]);

  const interest = async (accountId: string, category: string, subcategory: string, level: string, project: boolean, opportunity: boolean, visitId: string | null, owner: { id: string; team_id: string | null }) => {
    const categoryRow = await one<{ id: string }>(client, `SELECT id FROM interest_categories WHERE code = $1`, [category]);
    const sub = await one<{ id: string }>(client, `SELECT id FROM interest_subcategories WHERE category_id = $1 AND label = $2`, [categoryRow.id, subcategory]);
    await client.query(`
      INSERT INTO product_interests (
        account_id, project_id, opportunity_id, category_id, subcategory_id, subcategory_key, interest_level, visit_id,
        owner_user_id, team_id, created_by, updated_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $9, $9)`, [
      accountId,
      project ? await linked('projects', accountId) : null,
      opportunity ? await linked('opportunities', accountId) : null,
      categoryRow.id, sub.id, subcategory.toLowerCase(), level, visitId, owner.id, owner.team_id
    ]);
  };
  await interest(harbour, 'PIPING', 'CPVC', 'HIGH', true, true, harbourVisit, sales);
  await interest(sagar, 'FITTINGS', 'Flanges', 'MEDIUM', true, true, sagarVisit, sales);
  await interest(nilgiri, 'PLUMBING_FIXTURES', 'Wash Basins', 'LOW', true, true, null, sales);
  await interest(deccan, 'VALVES', 'Butterfly', 'HIGH', true, true, null, sales);

  const observe = async (row: unknown[]) => {
    await client.query(`
      INSERT INTO competitor_observations (
        competitor_name, competitor_key, brand_range, pricing_position, pricing_note, lead_time, strengths, weaknesses,
        account_id, project_id, visit_id, observed_on, notes, owner_user_id, team_id, created_by, updated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13,$14,$15,$14,$14)`, row);
  };
  await observe([
    'DEMO Flowline Industries', 'demo flowline industries', 'CPVC and UPVC pipe', 'BELOW', 'About 8% under our list', '2 weeks',
    'Ready stock in Kochi', 'Limited pressure rating on larger diameters',
    harbour, await linked('projects', harbour), harbourVisit, '2026-11-16', 'Seen on the rooftop store rack.', sales.id, sales.team_id
  ]);
  await observe([
    'DEMO Meridian Valves', 'demo meridian valves', 'Butterfly and gate valves', 'AT_PAR', 'Matches our current list', '4 weeks',
    'Local service engineer', 'Spare kits are slow to arrive',
    sagar, await linked('projects', sagar), sagarVisit, '2026-11-10', 'Purchase manager named this range for the dye house.', sales.id, sales.team_id
  ]);
  await observe([
    'DEMO Narmada Fixtures', 'demo narmada fixtures', 'Wash basins and faucets', 'ABOVE', 'Higher than our fixture list', '3 weeks',
    'Showroom finish', 'Clinic sizes are not stocked',
    nilgiri, await linked('projects', nilgiri), null, '2026-11-12', 'Noted during the clinic follow-up.', sales.id, sales.team_id
  ]);
  await observe([
    'DEMO Kaveri Safety', 'demo kaveri safety', 'Helmets, vests, and gloves', 'BELOW', 'Lower unit price on helmets', '1 week',
    'Fast local delivery', 'No size range for larger gloves',
    harbour, await linked('projects', harbour), serviceVisit, '2026-11-17', 'Recorded during the inverter alarm visit.', engineer.id, engineer.team_id
  ]);
  console.log('Demo visits, product interest, and competitor observations created.');
}

async function main() {
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const name = await one<{ current: string }>(client, 'SELECT current_database() AS current');
    if (name.current !== 'crm_dev') throw new Error('Refusing to seed because the database is not crm_dev');
    await client.query('BEGIN');
    const deactivatedUsers = await client.query<{ email: string }>(`
      UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
      WHERE is_active = TRUE AND email LIKE 'phase1.%' AND NOT (email = ANY($1::text[]))
      RETURNING email`, [KEEPERS]);
    const deactivatedTeams = await client.query<{ name: string }>(`
      UPDATE teams SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
      WHERE is_active = TRUE AND name LIKE 'Other Team %'
      RETURNING name`);
    const roles = await client.query<{ code: string }>(`SELECT code FROM roles ORDER BY code`);
    await seedBusiness(client);
    await seedField(client);
    await client.query('COMMIT');
    const counts = await one<Record<string, number>>(client, `
      SELECT
        (SELECT COUNT(*)::int FROM users WHERE is_active) AS active_users,
        (SELECT COUNT(*)::int FROM users WHERE NOT is_active) AS inactive_users,
        (SELECT COUNT(*)::int FROM teams WHERE is_active) AS active_teams,
        (SELECT COUNT(*)::int FROM accounts) AS accounts,
        (SELECT COUNT(*)::int FROM contacts) AS contacts,
        (SELECT COUNT(*)::int FROM projects) AS projects,
        (SELECT COUNT(*)::int FROM enquiries) AS enquiries,
        (SELECT COUNT(*)::int FROM opportunities) AS opportunities,
        (SELECT COUNT(*)::int FROM activities) AS activities,
        (SELECT COUNT(*)::int FROM tasks) AS tasks,
        (SELECT COUNT(*)::int FROM quotations) AS quotations,
        (SELECT COUNT(*)::int FROM products) AS products,
        (SELECT COUNT(*)::int FROM complaints) AS complaints,
        (SELECT COUNT(*)::int FROM notifications) AS notifications,
        (SELECT COUNT(*)::int FROM visits) AS visits,
        (SELECT COUNT(*)::int FROM product_interests) AS product_interests,
        (SELECT COUNT(*)::int FROM competitor_observations) AS competitor_observations`);
    console.log('Retained users: ' + KEEPERS.join(', '));
    console.log('Deactivated users this run: ' + deactivatedUsers.rows.map((row) => row.email).join(', '));
    console.log('Deactivated teams this run: ' + deactivatedTeams.rows.map((row) => row.name).join(', '));
    console.log('Roles: ' + roles.rows.map((row) => row.code).join(', '));
    console.log(JSON.stringify(counts));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Demo seed failed');
  process.exit(1);
});

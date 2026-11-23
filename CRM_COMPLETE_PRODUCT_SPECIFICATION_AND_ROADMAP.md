# Swayam CRM — Complete product specification and roadmap

Date: 2026-11-20

This document is an inspection of the repository as it exists. It does not change application code, migrations, database rows, or deployments.

Evidence is the source under `apps/`, `packages/`, `docs/`, `infra/`, and `memory.md`. Statuses that depend on a running database or browser session in this audit are marked **NOT VERIFIED**. The last recorded local test run, in `memory.md`, is 37 API tests passing on `crm_test`. That run was not repeated for this document.

Older audits (`CRM_PHASE_3_WORKFLOW_GAP_ANALYSIS.md`, `CRM_PHASE_G_BUSINESS_PROCESS_AUDIT.md`) describe earlier snapshots. Where they disagree with current source, this document follows the source. `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, and the root `README.md` still describe the starter integer identity model and are behind the UUID CRM schema.

## How to read statuses

| Status | Meaning |
| --- | --- |
| COMPLETE | API, database, authorization, workflow, and validation exist for the described behavior, and an API test covers the main path. |
| PARTIALLY COMPLETE | A usable path exists, and a required rule, screen, page, or connection is missing. |
| MISSING | No table, route, and screen perform this job. |
| DEFECTIVE | The path exists and does not match its own permission or workflow rules. |
| NOT VERIFIED | Present in source or in an earlier session note, and not re-executed in this audit. |

A page route alone is not enough for COMPLETE.

---

## 1. Executive product vision

Swayam CRM is a single-organization sales and service system for one company. Staff sign in, work accounts through quotations and complaints, and see only the records their role scope allows.

The long-term product is a multi-industry, multi-tenant SaaS platform that keeps that CRM and adds finance, inventory, procurement, deeper projects, service contracts, automation, a customer portal, and business intelligence. The current database has one organization row and no tenant key. Those future modules are specified here and are not implemented.

The safe path is to finish and correct the existing CRM, then add a tenant boundary before money, stock, or customer logins share the same database.

---

## 2. Current architecture

Confirmed in the repository:

| Layer | What is in the repo |
| --- | --- |
| Monorepo | pnpm 9 workspaces: `apps/*`, `packages/*`. Root scripts build shared and validation packages, then API, web, and worker. |
| Frontend | `apps/web`: React 18, Vite 5, TypeScript, React Router 6, Tailwind. No frontend test runner. |
| API | `apps/api`: Express 4, TypeScript, `pg` pool, JWT, Zod-style validators in `@packages/validation`. Controllers call services. SQL stays in repositories or service queries. |
| Worker | `apps/worker`: Cloudflare Worker fetch adapter. It sets `DATABASE_URL` from the Hyperdrive binding, forces pool size 1, and serves the same Express app. A cron entry calls `dispatchDueReminders`. |
| Database | PostgreSQL. Migrations `001` through `025` in `apps/api/migrations`. Applied files are recorded in `schema_migrations`. Migrations are additive after `002`. |
| Identity | UUID users, roles, permissions, teams. Integer starter tables are renamed to `starter_*` by migration `002` and are not the live model. |
| Authorization | Each request loads grants from `role_permissions`. Scopes are `ALL`, `TEAM`, `OWN`, `ASSIGNED`, `LINKED`, and `NONE`. |
| Documents | Metadata in `documents`. Bytes are discarded by `MockDocumentStorageProvider`. `R2DocumentStorageProvider` throws and is not selected. |
| Hyperdrive | Declared in `apps/worker/wrangler.jsonc` with placeholder binding id `replace-with-hyperdrive-id`. Local connection string points at local `crm_dev`. The id is not a secret; the placeholder means production Hyperdrive is not configured in this file. |
| Rate limit | PostgreSQL `rate_limit_counters`. The Worker KV binding is declared and unused. |
| Jobs | API process runs reminders about every 60 seconds and once at startup. Worker cron is `*/15 * * * *` and has not been deployed, per `memory.md`. |
| Deploy docs | `docs/DEPLOYMENT.md` and `infra/cloudflare/README.md` describe Docker and `wrangler deploy`. No production deploy is approved by this audit. |
| CI | `.github/workflows/ci.yml` lints and builds. `.github/workflows/test.yml` runs API tests against ephemeral Postgres. `.github/workflows/deploy.yml` exists and must not be treated as approval to deploy. |

Preserved constraints that the code still enforces:

- Express remains the API. The Worker adapts it.
- PostgreSQL is reached with `pg`, including from the Worker.
- The four built-in role codes cannot be renamed, edited, or deactivated.
- Users and business masters are deactivated, not hard-deleted.
- Audit log updates, deletes, and truncates are rejected by triggers. A database superuser can still disable those triggers.
- Quotation revisions copy an approved or sent document into a new draft. The prior revision is not edited in place.
- Row Level Security is not used. Scope is applied in SQL by the API.

Architecture changes are not recommended until the owner approves a phase. The one structural change that later modules depend on is a tenant key, and it belongs in Phase 3, not in a silent rewrite.

---

## 3. Current functionality inventory

| Area | Status | Evidence |
| --- | --- | --- |
| Sign-in, logout, current user, password change | COMPLETE | `apps/api/src/modules/auth`. Failed logins are counted. Five failures lock the client for 15 minutes. Disabled users cannot sign in. |
| Self-service forgot password | DEFECTIVE | `requestPasswordReset` stores a hash and writes an audit row. No email, SMS, or other delivery exists. The caller cannot receive the token. |
| Admin-issued password reset | PARTIALLY COMPLETE | `POST /api/users/:id/password-reset` returns the token to the administrator. There is no outbound message. |
| User administration | COMPLETE | Create, edit, activate, deactivate. Last active ADMIN cannot be removed. Users are not hard-deleted. |
| Teams | PARTIALLY COMPLETE | Single-level teams, one team per user, one manager. List scope is forced by role code. See defects. |
| Custom RBAC | PARTIALLY COMPLETE | Migration `025`. Custom roles, copy, and assignment exist. Built-in roles stay fixed. Team list and team-scope registry do not follow the same grant model. |
| Organization profile | COMPLETE | One row. Currency and timezone. Logo file is not stored. |
| Accounts, contacts, projects | COMPLETE | Codes assigned by sequences. Soft deactivate. Server pagination (default 20, max 100). LINKED service access is implemented. |
| Enquiries and conversion | COMPLETE | Status machine. Qualified conversion is one transaction. Open follow-up moves to the opportunity. Repeated conversion returns 409. Same-account open-title duplicates block create and edit unless an audited override reason is supplied. |
| Opportunities and closure | COMPLETE | Stage machine. Won needs negotiation plus an accepted quotation or an exception of at least 8 characters. Optional project link or create. Lost needs a reason and a note. Won and lost cannot reopen. Winning does not change account lifecycle. |
| Products | PARTIALLY COMPLETE | Create and list. List is capped at 100. No update or deactivate route. |
| Product interest and competitors | PARTIALLY COMPLETE | Create, edit, scoped read. Lists capped at 300 and 200. Service executive is `NONE`. |
| Quotations | PARTIALLY COMPLETE | Draft, submit, approve or reject, mark sent, customer response, revise, server totals, PDF download. Creator cannot approve their own quotation. "Send" changes status only. |
| Tasks and follow-ups | COMPLETE | Server pagination. One open follow-up per parent. Outcome text stays on the task. Reminder stops on complete, cancel, or reassignment. |
| Activities | COMPLETE | Append-only log. Server pagination. |
| Visits | PARTIALLY COMPLETE | Plan, check-in, check-out, outcome. List capped at 200. Photos are not stored. |
| Complaints and SLA | PARTIALLY COMPLETE | Assignment, waiting pause, response and resolution clocks, one notice per warning or breach, admin closure. No business-hours calendar and no customer confirmation. |
| Notifications | COMPLETE | In-app rows, SSE, 25-second poll, snooze, acknowledge. Own scope only. |
| Reports and dashboard | PARTIALLY COMPLETE | Scoped counts, pipeline age, weighted forecast from opportunity probability, conversion, complaint timing, task and visit figures. No quota table and no export permission. |
| Documents | PARTIALLY COMPLETE | Metadata, type and size checks, soft removal, parent scope. Content is not stored. Download refuses mock files. |
| Masters | COMPLETE | Enquiry, opportunity, activity, task, complaint, tax, unit, industry, account type, discount policy, notification templates. |
| Audit | PARTIALLY COMPLETE | Append-only writes for business mutations. Reads are not logged. |
| Customer portal, finance, inventory, procurement, automation rules, WhatsApp, email, SMS, webhooks, multi-tenant admin | MISSING | No tables or routes. Contact WhatsApp is a phone field, not a Business API. |

---

## 4. Complete 15-module functionality specification

Each module lists the target behavior. Current status is in section 5.

### 4.1 CRM and Customer 360

One account is the customer record. It holds legal and display names, lifecycle, owner, team, addresses, channels, industry, account type, contacts, projects, enquiries, opportunities, quotations, activities, visits, tasks, complaints, interests, competitor notes, and documents. Lifecycle is PROSPECT, QUALIFIED, CUSTOMER, INACTIVE. Deactivation keeps history. Customer 360 is the account detail page assembling those related lists inside the caller's scope.

### 4.2 Enquiry and lead management

An enquiry is a numbered request on an account. Status moves NEW, ASSIGNED, CONTACTED, QUALIFIED, NOT_QUALIFIED, CLOSED, or CONVERTED. CONVERTED is only produced by opportunity conversion. Each open enquiry has at most one open follow-up task. Sources, categories, and close reasons are masters.

### 4.3 Advanced sales pipeline

An opportunity is a numbered deal with stage, probability, expected value, expected close date, owner, and team. Stages are qualification, needs analysis, proposal, negotiation, won, and lost. Stage history is kept. Won and lost are terminal. Forecast weight is expected value times probability. Targets and quotas are not in the current product.

### 4.4 Quotation and commercial management

A quotation belongs to an opportunity and an account. Lines carry quantity, price, discount, tax, and unit. Totals are calculated on the server. Status is DRAFT, SUBMITTED, APPROVED, REJECTED, SENT, ACCEPTED, DECLINED, or EXPIRED. Approval is a different user from the creator. A revision is a new draft copied from a locked revision. A line discount above the organization threshold is flagged. Approval is still required for every quotation. Currency is the organization currency stored on the amount.

### 4.5 Finance and billing

Target, not built: invoices from accepted quotations, payments and allocations, credit notes, receivables, dunning, tax and currency configuration beyond the single organization currency, and a ledger only as a separately approved scope. Historical quotations must not be rewritten into invoices.

### 4.6 Product, inventory, and procurement

Current catalogue: units, tax categories, product categories, products, interest categories, product interests. Target, not built: warehouses, stock movements, valuation, suppliers, purchase requisitions, purchase orders, and goods receipt. The catalogue must remain the item master for both sales and later stock.

### 4.7 Project and resource management

Current projects: optional records on an account, with a primary contact, owner, team, and active flag. Target, not built: milestones, dependencies, budgets, timesheets, and resource allocation. A won opportunity may link or create one project and must not create a second project for the same name.

### 4.8 Service, AMC, and warranty

Current service is complaints with categories, priorities, resolution codes, assignment, waiting, SLA notices, and admin closure. Target, not built: AMC contracts, warranty entitlements, scheduled service visits tied to a contract, and customer confirmation of closure.

### 4.9 Rule-based automation engine

Target, not built: trigger, condition, action rules; idempotency keys; retries; execution logs. Current behavior that must not be replaced blindly: enquiry conversion, quotation transitions, reminder dedupe keys, and SLA notice uniqueness.

### 4.10 WhatsApp, email, and external integrations

Target, not built: WhatsApp Business, transactional email, SMS, and signed inbound webhooks. Current contact WhatsApp numbers and account email or phone channels are CRM fields only. Quotation PDF is generated on demand inside the API.

### 4.11 Customer portal

Target, not built: a separate customer identity, account isolation, and read or respond access to quotations, invoices, payments, projects, complaints, and documents. Staff JWT must not become the customer credential.

### 4.12 Advanced task and resource management

Current tasks cover follow-ups and general work with assignee, priority, due time, and status. Target additions: dependencies between tasks, capacity by user, and workload that does not double-count enquiry and opportunity follow-ups.

### 4.13 Business intelligence and reporting

Current reports are one scoped summary endpoint and a dashboard. Target: saved report definitions, exports, quotas, and tenant-safe aggregates. Grouped results stay unpaged. Line lists stay paged.

### 4.14 Multi-tenant SaaS administration

Target, not built: tenant lifecycle, tenant-scoped queries, tenant masters, tenant documents, tenant jobs, and a platform operator that is not a tenant admin. The current organization becomes the default tenant only under an approved migration.

### 4.15 Security, compliance, and platform administration

Current: JWT with token version, bcrypt password hashes, parameterized SQL, helmet, CORS, auth rate limits, append-only audit, permission checks on routes, no public registration. Target: tenant isolation tests, secret handling for R2 and mail, backup runbooks, and retention rules. Secrets must stay out of logs, docs, and audit metadata. Audit metadata already omits contact emails, phones, and document bytes.

---

## 5. Functionality matrix

| Module | Feature | Status |
| --- | --- | --- |
| CRM | Account create, edit, duplicate warning with override, deactivate | COMPLETE |
| CRM | Account channels and classification | COMPLETE |
| CRM | Contacts on an account, primary contact, deactivate | COMPLETE |
| CRM | Customer 360 related lists on the account page | PARTIALLY COMPLETE |
| CRM | Account becomes CUSTOMER when a deal is won | MISSING |
| Leads | Enquiry status machine and server paging | COMPLETE |
| Leads | Convert qualified enquiry and move the open follow-up | COMPLETE |
| Leads | Block duplicate open titles unless an override reason is audited | COMPLETE |
| Pipeline | Stage changes, history, won and lost rules | COMPLETE |
| Pipeline | Visual pipeline board | NOT VERIFIED |
| Pipeline | Quotas and employee scorecards | MISSING |
| Commercial | Quotation workflow, revisions, PDF, discount flag | PARTIALLY COMPLETE |
| Commercial | Email the quotation to the customer | MISSING |
| Finance | Invoices, payments, credit notes, ledger | MISSING |
| Catalogue | Masters and product create | PARTIALLY COMPLETE |
| Catalogue | Product edit and deactivate | MISSING |
| Inventory | Warehouses, stock, purchasing | MISSING |
| Projects | Project CRUD and deactivate | COMPLETE |
| Projects | Milestones, budgets, dependencies, allocation | MISSING |
| Service | Complaint workflow and elapsed SLA | PARTIALLY COMPLETE |
| Service | AMC, warranty, customer closure confirmation | MISSING |
| Automation | Configurable rules engine | MISSING |
| Automation | Built-in reminders and SLA notices | COMPLETE |
| Integrations | Email, SMS, WhatsApp Business, webhooks | MISSING |
| Portal | Customer login and account isolation | MISSING |
| Tasks | Paged tasks, reminders, outcomes | COMPLETE |
| Tasks | Dependencies and capacity | MISSING |
| BI | Scoped dashboard and management summary | PARTIALLY COMPLETE |
| BI | Export files and saved reports | MISSING |
| SaaS | Tenants, billing plans, tenant admin | MISSING |
| Security | Four built-in roles plus custom roles | PARTIALLY COMPLETE |
| Security | Team list honors the stored grant | DEFECTIVE |
| Security | Self-service password reset delivery | DEFECTIVE |
| Documents | Metadata and validation | PARTIALLY COMPLETE |
| Documents | Stored file bytes and download | DEFECTIVE |
| Platform | Worker cron in production | NOT VERIFIED |
| Platform | Migrations 001–025 on local `crm_dev` and `crm_test` | NOT VERIFIED |

Customer 360 is partial because related data is available through separate modules and the account page, while documents have no bytes and there is no single commercial and service timeline that includes invoices.

The pipeline board status is NOT VERIFIED as a distinct board. Routes exist for list, form, and detail. This audit did not open the UI.

---

## 6. Existing database entity inventory

Live CRM tables created or altered by migrations `002`–`025`:

Identity and control: `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `teams`, `team_members`, `audit_logs`, `rate_limit_counters`, `organization_profile`, `schema_migrations`.

Customers: `accounts`, `account_channels`, `contacts`, `industries`, `account_types`.

Work: `projects`, `enquiries`, `enquiry_sources`, `enquiry_categories`, `enquiry_close_reasons`, `opportunities`, `opportunity_stages`, `opportunity_stage_events`, `opportunity_loss_reasons`.

Commercial catalogue: `products`, `product_categories`, `units`, `tax_categories`, `quotations`, `quotation_lines`, `quotation_decisions`, `quotation_terms`, `discount_policies`.

Activity: `activities`, `activity_types`, `tasks`, `task_events`, `task_priorities`, `visits`, `notifications`, `notification_templates`.

Field: `interest_categories`, `interest_subcategories`, `product_interests`, `competitor_observations`.

Service: `complaints`, `complaint_events`, `complaint_categories`, `complaint_priorities`, `complaint_resolution_codes`, `complaint_sla_notices`.

Files: `documents`.

Sequences: `account_code_seq`, `project_code_seq`, `enquiry_no_seq`, `opportunity_no_seq`, `quotation_no_seq`, `complaint_no_seq`, `document_no_seq`.

Preserved and unused by the CRM API: `starter_users`, `starter_roles`, `starter_permissions`, `starter_user_roles`, `starter_role_permissions`.

There is no `tenant_id` column.

---

## 7. Proposed new database entities

Do not create these until the matching phase is approved. Names are planning labels. Migrations must be new files after `025`.

| Phase | Entities |
| --- | --- |
| 3 | `tenants`, `tenant_memberships`, `tenant_settings`. Nullable `tenant_id` backfilled to one default tenant, then enforced. |
| 4 | `invoices`, `invoice_lines`, `payments`, `payment_allocations`, `credit_notes`, `credit_note_lines`, `tax_rates` if the single `tax_categories` rate is not enough. Ledger tables only if that scope is approved: `journals`, `journal_lines`, `accounts_ledger`. |
| 5 | `warehouses`, `stock_balances`, `stock_movements`, `suppliers`, `purchase_requisitions`, `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines`. |
| 6 | `project_milestones`, `project_dependencies`, `project_budgets`, `resource_allocations`. |
| 7 | `amc_contracts`, `warranty_entitlements`, `service_visits`. |
| 8 | `automation_rules`, `automation_runs`, `automation_attempts`. |
| 9 | `integration_accounts`, `outbound_messages`, `webhook_endpoints`, `webhook_deliveries`. |
| 10 | `customer_users`, `customer_user_accounts`, `customer_sessions`. |
| 11 | `report_definitions`, `sales_targets`. |
| 12 | `platform_operators`, `tenant_subscriptions`. |

Every new business table carries `tenant_id` once Phase 3 exists. Until then, new CRM tables must still be additive and compatible with one organization.

---

## 8. Existing role and permission model

Built-in roles, system-locked:

| Code | Intent |
| --- | --- |
| ADMIN | All granted modules, including role administration. |
| SALES_MANAGER | Team scope on sales records. |
| SALES_EXECUTIVE | Own scope on sales records. Complaint read is linked through account ownership. |
| SERVICE_EXECUTIVE | Assigned complaints and visits. Linked read of accounts, contacts, and projects. No enquiries, opportunities, quotations, product interest, or competitor intelligence. |

Custom roles use a generated code, a unique active name, and grants limited to the permission registry. A custom role with users cannot be deactivated. Roles are not deleted. An administrator cannot grant a wider scope than they hold. Permission changes apply on the next request. Role assignment bumps `token_version`.

The registry lists 48 permission codes covering accounts, contacts, projects, enquiries, opportunities, quotations, tasks, activities, visits, complaints, reports, notifications, products, product interest, competitor intelligence, masters, users, roles, teams, audit, profile, and password.

Documents have no permission of their own. They use the parent record scope.

Captured built-in grants before migration `025` are in `apps/api/tests/fixtures/builtin-role-grants.json`. That file is the regression baseline. `025` adds only `roles.read` and `roles.write` at ALL for ADMIN.

Known mismatch, treated as defective:

- `teams.view` in the registry allows only `ALL` and `NONE`.
- Built-in sales manager grant is `TEAM`. Built-in sales and service grants are `OWN`.
- Copying those grants into a custom role and saving them is rejected by `validateGrants`.
- `teams.controller` ignores the stored scope unless the JWT role list contains `ADMIN`. A sales manager code is forced to `TEAM`. Every other code is forced to `OWN`.

---

## 9. Future permission matrix by module

Scopes stay the existing six values. New permissions are added in the phase that introduces the module. Built-in role rows are not rewritten in place. New grants for built-in roles require an additive migration and an updated fixture, with owner approval.

| Module | Proposed permissions | Default built-in posture |
| --- | --- | --- |
| Finance | `invoices.read`, `invoices.write`, `payments.write`, `credit_notes.write` | Admin all. Sales manager team read. Sales executive own read. Service none. |
| Inventory | `stock.read`, `stock.write`, `purchasing.read`, `purchasing.write` | Admin all. Other built-in roles none until a job function is approved. |
| Projects advanced | `milestones.write`, `allocations.write` | Follow `projects.read` and `projects.write`. |
| Service contracts | `amc.read`, `amc.write`, `warranty.read` | Service assigned or linked. Sales read linked. Admin all. |
| Automation | `automation.read`, `automation.write` | Admin only. |
| Integrations | `integrations.read`, `integrations.write` | Admin only. Secrets are not returned on read. |
| Portal admin | `portal_users.read`, `portal_users.write` | Admin only. Customer users are not staff roles. |
| Reports | `reports.export` | Same scope as `reports.read`. |
| Tenants | `tenants.read`, `tenants.write` | Platform operator only. Not granted to tenant ADMIN. |

`teams.view` should accept `ALL`, `TEAM`, `OWN`, and `NONE` before custom roles are copied from sales roles. That correction is Phase 0 and does not add a permission code.

---

## 10. Multi-tenant architecture recommendation

Do not start this until Phase 0 defects that change authorization are fixed and Phase 1 and 2 do not require a tenant key. If the owner wants SaaS before more CRM depth, Phase 3 may move ahead of Phase 2 only by written approval. The recommended order keeps Phase 3 before finance and inventory so those tables are born with `tenant_id`.

Recommended shape:

1. A `tenants` row. Status: provisioning, active, suspended, closed. Closed keeps rows.
2. Staff users remain global identities. `tenant_memberships` binds a user to a tenant and a role in that tenant.
3. The request tenant comes from the authenticated membership, not from an unchecked client header.
4. Every business query adds `tenant_id` from the server context. A missing predicate is a test failure.
5. Masters, documents, notifications, and jobs carry `tenant_id`.
6. Sequences for document numbers are per tenant, or numbers include a tenant prefix. Global sequences would collide or leak volume across tenants.
7. The current organization profile becomes tenant settings for one default tenant. Existing rows are backfilled in one reviewed migration. Users, password hashes, role grants, and business rows are updated by adding the foreign key, not by copying into a new database and deleting the old rows.
8. Cross-tenant tests must prove that a token for tenant A receives 404 for tenant B identifiers.
9. PostgreSQL Row Level Security can be added later as a second barrier. The API predicate remains mandatory. Turning on RLS against existing queries without a policy for every table would break the current app, so it is not part of the first tenant migration.
10. A platform operator is a separate principal. Tenant ADMIN must not list other tenants.

This audit does not implement that migration.

---

## 11. API architecture recommendations

Keep the current module layout: route, thin controller, service, repository, shared validator.

Rules for later phases:

- New modules get their own folder under `apps/api/src/modules`. They are mounted from `apps/api/src/routes/index.ts`.
- List endpoints use `page`, `pageSize`, `total`, and `totalPages`. Default 25, maximum 100, unless an existing endpoint already uses 20.
- Writes that touch more than one business row use a transaction.
- SQL parameters stay bound. Identifiers from the client are never concatenated.
- Authorization uses `authorize` plus the stored scope. Role-code branches are removed when the grant already expresses the scope.
- Errors stay generic. Database text and stack traces stay off the client.
- Versioned `/api/v1` already aliases some master routes. New public contracts should use `/api/v1` once a consumer outside this web app exists. Internal web calls may keep `/api` until a deliberate cutover.

---

## 12. Frontend module structure recommendations

Keep `apps/web/src/features` and the existing visual language in `crm.css`. New modules get a feature folder and routes guarded by the same permission code the API checks.

Do not replace the shell, landing page, or form patterns in a platform phase. Customer portal UI, when approved, is a separate route tree with its own session, not extra links inside `CrmShell`.

Server lists already use `ListPager` for several modules. Visits, interests, competitors, and products need the same pager when their APIs gain pages.

---

## 13. Background job and automation architecture

Current scheduler:

- `dispatchDueReminders` creates task, enquiry, and opportunity reminders and complaint SLA notices.
- A database lock prevents overlapping runs from inserting a second notice.
- Dedupe keys stop repeat reminders.
- The API calls this on an interval. The Worker `scheduled` handler calls the same function. Only one of those should be active in a deployed environment, or the lock must remain the sole guard. The lock already exists and should stay.

Future automation should record a run row before side effects, retry with a ceiling, and refuse a second success for the same idempotency key. It must not send mail or WhatsApp until Phase 9 credentials and templates are approved.

---

## 14. Security and data protection requirements

- Password hashes and reset token hashes stay in `users`. Reset tokens are not written to audit metadata.
- Forgot-password must not reveal whether an email exists. The current function already returns void. Delivery, when added, stays on that behavior.
- Admin reset tokens in JSON responses are a hand-off secret. Logs and this document must not record them.
- Document audit rows store action, parent, extension, and size, not bytes.
- Permission tests and the built-in grant fixture are not weakened to pass.
- `reset:dev` and `seed:synthetic` are local-only commands guarded for `crm_dev`. They are not part of startup. They must not be pointed at staging or production.
- No migration runs against staging or production without a separate approval that names the database target.
- No Cloudflare deploy without approval.
- Health responses do not include database names or driver errors.

---

## 15. Testing strategy

API integration tests live in `apps/api/tests` and run one file at a time against the database named by the test guard. They cover health, auth, access, identity, security, organization, rate limit, audit protection, accounts, contacts, projects, enquiries, pipeline, field, notifications, opportunity closure, complaint SLA, management reports, documents, linked access, and dynamic roles.

Gaps:

- No web component or browser tests in the repo.
- This audit did not re-run the API suite.
- CI backend tests use a disposable database. They do not touch `crm_dev`.
- Tenant work needs a dedicated cross-tenant suite before any finance table is added.
- Permission changes must assert the built-in fixture still matches, plus the two ADMIN role grants from `025`.

A workflow is not complete without an API test for success, a forbidden caller, and the scope boundary.

---

## 16. Phase-wise implementation roadmap

| Phase | Name | Outcome |
| --- | --- | --- |
| 0 | Stabilization and verification | Re-run tests. Fix authorization and list defects that misstate current CRM behavior. No new modules. |
| 1 | Core CRM and Customer 360 | Finish account timeline, product maintenance, and approved lifecycle rules. |
| 2 | Sales pipeline and commercial management | Quotation send policy, pipeline presentation, commercial edge cases. Still no invoices. |
| 3 | Multi-tenant foundation | Default tenant, scoped queries, isolation tests. No tenant screen beyond what is required to prove isolation. |
| 4 | Finance and billing | Invoices through receivables. Ledger is a separate approval inside this phase. |
| 5 | Inventory and procurement | Warehouses through goods receipt. |
| 6 | Project and resource management | Milestones, dependencies, budgets, allocation. |
| 7 | Service, AMC, and warranty | Contracts and warranty on top of complaints. |
| 8 | Rule-based automation | Rules and execution logs. |
| 9 | Communication and integrations | Email, then WhatsApp, SMS, and webhooks as separately enabled connectors. |
| 10 | Customer portal | Customer identity and isolated documents. |
| 11 | Analytics and reporting | Targets, exports, saved reports. |
| 12 | SaaS administration and production readiness | Operator tools, backups, monitoring, release checks. |

Phase 1 does not start until Phase 0 is accepted.

---

## 17. Dependencies between phases

```text
Phase 0
  -> Phase 1
      -> Phase 2
          -> Phase 3
              -> Phase 4
              -> Phase 5
              -> Phase 6
                  -> Phase 7
              -> Phase 10
Phase 3 -> Phase 8 -> Phase 9
Phase 4 -> Phase 11
Phase 9 -> Phase 10
Phase 3, Phase 4, Phase 10, Phase 11 -> Phase 12
```

Phase 4 and Phase 5 both depend on Phase 3 and can proceed in either order after that. Phase 7 depends on Phase 6 only for contract-linked projects. Complaint improvements that do not need milestones can stay inside Phase 1 or 2 if the owner pulls them forward.

Phase 9 depends on Phase 8 so outbound messages have retries and logs. A single approved email path for password reset or quotation send may be pulled into an earlier phase only as a narrow connector, not as the full integration module.

---

## 18. Risks and migration considerations

| Risk | Why it matters | Control |
| --- | --- | --- |
| Tenant backfill | A wrong default tenant or a query without `tenant_id` exposes every customer. | One default tenant, NOT NULL only after backfill, cross-tenant tests, no table rewrites that drop rows. |
| Built-in grant drift | Editing migration `002` or `025` changes history. | New migration only. Compare to `builtin-role-grants.json`. |
| Team scope bug | Custom roles see the wrong teams. | Fix in Phase 0 before more roles are created. |
| Mock documents | Users can believe a file was stored. | UI already says the upload is a simulation. R2 waits for approval. |
| Reset script | `reset:dev` deletes local business rows. | Guard stays. Never run it for this program unless the owner asks and names `crm_dev`. |
| Reminder double run | API interval and Worker cron can both fire. | Keep the existing lock. Deploy only one scheduler until that is proven. |
| Sequence numbers | Global sequences leak counts across tenants. | Per-tenant numbering in Phase 3 before finance numbers exist. |
| Won deal vs account lifecycle | Automatic CUSTOMER promotion was explicitly not approved. | Leave it until the owner approves the rule in Phase 1. |
| Docs drift | README still describes starter RBAC. | Correct docs in Phase 0 without changing behavior. |
| Superuser audit bypass | Local Postgres owner can disable triggers. | Application role in deployed databases must not own the audit table. |

Existing migrations stay immutable. Rollback `apps/api/rollback/002_crm_identity_down.sql` must not be run while later migrations exist.

---

## 19. Acceptance criteria for every phase

A phase is accepted only when all of the following hold:

- The phase file list in the tracker matches the diff.
- New migrations are additive, numbered after the latest file, and were applied only to databases the owner named.
- Built-in role codes and their prior grants still match the fixture, plus any grants that phase explicitly adds.
- No user password hash was rewritten except by a password-change or reset the user or admin performed.
- No business row was deleted except by an existing deactivate or soft-remove rule.
- API tests cover the new workflow, a forbidden caller, and scope.
- Web typecheck and production build pass when the UI changes.
- `memory.md` records what changed, which local database was used, and that nothing was deployed unless deployment was approved.
- The owner marks the tracker approval column.

Phase-specific outcomes are in `CRM_PHASE_IMPLEMENTATION_TRACKER.md`.

---

## 20. Deployment and release approval checkpoints

Each checkpoint requires a written owner approval that names the environment. Silence is not approval.

1. End of Phase 0: local tests green. No deploy.
2. Before any staging migration: migration id list, backup confirmation, and the statement that production is excluded.
3. Before Hyperdrive or R2 ids are placed in Wrangler: binding names only in git, secret values in the Cloudflare dashboard.
4. Before the first Worker deploy: confirm whether reminders run on the API, the cron, or both, and that the lock is in the deployed database.
5. Before Phase 3 runs outside local databases: tenant backfill reviewed on a copy.
6. Before Phase 4: ledger in or out of scope.
7. Before Phase 9: which connectors are enabled and where credentials live.
8. Before Phase 10: customer password policy and account isolation test results.
9. Before production traffic: health check, rate limit, audit trigger, and a restore drill that does not use production as the restore target.

---

## Defects that need attention before new modules

1. Team listing uses role codes instead of the permission scope (`apps/api/src/modules/teams/teams.controller.ts`).
2. The permission registry rejects the built-in `teams.view` scopes, so copying a sales role into a custom role cannot save that grant (`permissionRegistry.ts`, `roles.service.ts`).
3. Self-service password reset stores a token and does not deliver it (`auth.service.ts`).
4. Document bytes are not persisted, and download is refused (`documentStorage.ts`).
5. Visits, product interests, competitor notes, and products return a hard cap and no page total (`field.service.ts`, `pipeline.service.ts`).

Items 1 and 2 change who can see teams. They are the first implementation work after approval. Items 3 and 4 need a product decision (email delivery, R2) and are not code-only fixes. Item 5 is a correctness limit and can be fixed without a new module.

## What this audit did not do

- Did not re-run tests, open the browser, or query a database.
- Did not apply migrations or deploy.
- Did not change users, roles, grants, or business rows.
- Did not start Phase 1.

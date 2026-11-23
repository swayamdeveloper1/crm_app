# Swayam CRM — Phase implementation tracker

Date: 2026-11-22

Status values: Not started, Audit complete, In progress, Blocked, Accepted.

Phase 0 was approved for implementation and is accepted locally. Phase 1 is in progress and is not accepted. Later phases stay **Waiting** until the project owner writes an approval for that phase.

Shared rules for every phase: inspect first, additive migrations only, no staging or production migration, no Cloudflare deploy, no database reset, no weakening of permission tests, and an update to `memory.md` when the phase changes code.

---

## Phase 0 — Existing application stabilization and verification

| Field | Value |
| --- | --- |
| Status | Accepted |
| Approval | Owner approved implementation on 2026-11-20. Local acceptance recorded the same day. Phase 1 remains waiting. |
| Dependencies | None |

Features included:

- Confirm migrations `001`–`025` and re-run the API suite on the local test database only.
- Make team listing use the stored `teams.view` scope.
- Allow `teams.view` scopes `ALL`, `TEAM`, `OWN`, and `NONE` in the registry so a copied sales role can be saved.
- Add server pagination for visits, product interests, competitor observations, and products.
- Correct `README.md`, `docs/ARCHITECTURE.md`, and `docs/DATABASE.md` so they describe the UUID CRM schema.
- Leave password delivery and R2 storage as explicit decisions, not silent implementations.

Implemented files:

- `apps/api/src/modules/teams/teams.controller.ts`
- `apps/api/src/modules/teams/teams.repository.ts`
- `apps/api/src/modules/access/permissionRegistry.ts`
- `apps/api/src/utils/pagination.ts`
- `apps/api/src/modules/field/field.service.ts`
- `apps/api/src/modules/field/field.controller.ts`
- `apps/api/src/modules/pipeline/pipeline.service.ts`
- `apps/api/src/modules/pipeline/pipeline.controller.ts`
- `apps/web/src/features/field/FieldPages.tsx`
- `apps/web/src/features/pipeline/WorkPages.tsx`
- `apps/web/src/features/pipeline/SalesScreens.tsx`
- `apps/api/tests/phase-0.test.ts`
- `apps/api/tests/auditProtection.test.ts`
- `README.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `memory.md`

Migration numbers: none. Scope and paging do not need new tables.

Tests: `apps/api/tests/phase-0.test.ts` covers ALL, TEAM, OWN, and NONE, a custom role, a copied Sales Manager grant, rejected LINKED, and pagination boundaries. The built-in grant assertion is limited to system roles. Sequential API suite: 38 passed, 0 failed.

Acceptance criteria:

- Built-in role codes and prior grants are unchanged.
- A custom role copied from Sales Manager can store team visibility and the API enforces it.
- Lists that were capped return `total` and further pages.
- API suite passes on the local test database.
- Nothing is deployed and no business rows are edited except test fixtures the suite creates and removes.

Outstanding risks: forgot-password still cannot deliver a token. Document bytes remain mock until a later approval. Worker cron remains undeployed.

---

## Phase 1 — Core CRM workflow completion and Customer 360

| Field | Value |
| --- | --- |
| Status | In progress. Not accepted. |
| Approval | Owner approved implementation on 2026-11-20, then approved continuing from the current source. Local acceptance was not granted on 2026-11-22. |
| Dependencies | Phase 0 accepted locally |
| Acceptance report | `CRM_PHASE_1_FINAL_ACCEPTANCE_REPORT.md` |

Plan: `CRM_PHASE_1_IMPLEMENTATION_PLAN.md`. Tests: `CRM_PHASE_1_TEST_MATRIX.md`.

The 2026-11-20 default plan did not promote an account when an opportunity is won and did not block duplicate enquiry titles. On 2026-11-22 the owner approved a controlled override: same-account open-title matches now block enquiry create and edit unless a reason is supplied and audited. Account lifecycle stays manual. Quotation email stays out of this phase. No migration is required unless a later review proves a unique index is necessary, and that index must be explained before it is added.

Source reconciliation on 2026-11-20, before the remaining edits. These are implemented in source and are not fully verified until tests pass:

- Enquiry conversion transfers every open `ENQUIRY_FOLLOW_UP` in due-time and id order, with one audit row per task.
- Won and lost closure cancels open `OPPORTUNITY_FOLLOW_UP` tasks, stops pending and snoozed reminders, clears `next_follow_up_at`, and stops opportunity reminders.
- Quotation acceptance locks the opportunity and returns 409 when another quotation is already accepted.
- `PATCH /api/products/:id` edits catalogue fields and `is_active`, rejects a code change, and does not rewrite `quotation_lines`.

Cleanup inspection: `pipeline.routes.ts` registers `PATCH /api/products/:id` once. Nothing was removed.

Duplicate override implemented on 2026-11-22: `findTitleMatches` is account-wide and deterministic; preview checks account access; create and edit checks run inside their write transaction; HTTP 409 returns `data.matches`; a reason of 8–300 trimmed characters permits the save and writes `enquiry.duplicate_override` with the reason and matched ids. Files changed: `packages/validation/src/enquiry.schema.ts`, `apps/api/src/modules/enquiries/enquiries.repository.ts`, `apps/api/src/modules/enquiries/enquiries.service.ts`, `apps/api/src/modules/enquiries/enquiries.controller.ts`, `apps/web/src/features/enquiries/types.ts`, `apps/web/src/features/enquiries/EnquiryForm.tsx`, and `apps/api/tests/enquiries.test.ts`.

Schema limit: `tasks_one_open_enquiry_follow_up` and `tasks_one_open_opportunity_follow_up` reject a second open follow-up. No migration is approved to change that.

| Slice | Scope | Status |
| --- | --- | --- |
| 1A | Account 360 sections, scoped counts, and a read-only timeline | Implemented in source, tests not yet run |
| 1B | Convert every open enquiry follow-up, and reject a second conversion | Implemented in source, tests not yet run |
| 1C | Close won and lost opportunities, cancel their follow-up, and leave lifecycle manual | Implemented in source, tests not yet run |
| 1D | Keep quotation revisions immutable and label “Mark sent” as a status change | Implemented in source, tests not yet run |
| 1E | Stop reminders for converted and closed parents in the same transaction | Implemented in source, tests not yet run |
| 1F | Page the remaining lists and add product edit and deactivate | Implemented in source. Pickers walk pages and show the cap error. API suite passed on `crm_accept_phase1`. |
| 1H | Account-wide duplicate enquiry override with an audited reason | Implemented and covered by `apps/api/tests/enquiries.test.ts`. Full API suite passed on `crm_accept_phase1`. |
| 1G | API regression and a read-only browser pass | API suite passed on `crm_accept_phase1`: 43 tests, 0 failed, on 2026-11-22. API, worker, and web typechecks passed. Web production build passed. Browser pass and live login remain not verified. Phase 1 is not accepted. |

Acceptance criteria from the 2026-11-22 audit. Detail and evidence are in `CRM_PHASE_1_FINAL_ACCEPTANCE_REPORT.md`.

| Criterion | Result |
| --- | --- |
| Migrations `001`–`025` on `crm_dev` and `crm_test` | PASS |
| Foreign keys, orphans, and account relationships | PASS |
| Quotation revisions, historical lines, and the accepted quotation link | PASS |
| Append-only audit triggers | PASS |
| `crm_dev` roles, users, grants, and team memberships against the dump | PASS |
| Synthetic business counts and DEMO-CABLE product plus 10 lines | PASS |
| Notification and audit row preservation against a stored snapshot | NOT VERIFIED |
| Admin login, Sales Executive login, Service Executive access, OWN quotation scope | NOT VERIFIED |
| HTTP 401 while the database is available, and HTTP 503 when the connection fails | NOT VERIFIED |
| Current API suite on `crm_accept_phase1`, and API typecheck | PASS — 43 tests, 0 failed. API `tsc --noEmit`, Worker typecheck/build, web typecheck, and Vite production build passed. Browser pass remains NOT VERIFIED. |
| Controlled duplicate enquiry override | PASS — account-wide preview, out-of-scope 404, blocked create/edit 409, short reason 400, valid override 201/200, and `enquiry.duplicate_override` audit metadata. Browser modal remains NOT VERIFIED. |
| Phase 1 fully accepted | FAIL |

Existing account, contact, and enquiry rows remain. No reseed was run. Customer 360 does not invent invoice or stock panels. Deployment waits for owner review.

Outstanding risks: the API suite now passes on disposable `crm_accept_phase1`, which has one organization profile with currency AED. Login, authorization, and the duplicate override modal were not completed in the browser, so Phase 1 is not accepted. Root `pnpm lint` cannot run in this shell because nested `pnpm` is not on PATH, and direct ESLint commands fail because `eslint.config.js` has no TypeScript file patterns. `crm_dev` notifications are 32 against a last recorded count of 30. `crm_test` still holds leftover test users and roles; foreign keys there are clean. Document panels still show metadata without bytes. “Mark sent” does not deliver a quotation. The complaint assignee list still requires the built-in Service Executive role.

---

## Phase 2 — Advanced sales pipeline and commercial management

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 1 accepted |

Features included:

- Pipeline presentation of open stages using existing opportunity data.
- Quotation sent state stays a status change until email is approved. If email is approved early, it is a single template send with an execution note, not the full Phase 9 connector set.
- Commercial reports keep using opportunity expected value for wins and quotation totals for accepted quotes.

Implementation files, when approved:

- `apps/web/src/features/pipeline/SalesScreens.tsx`
- `apps/web/src/features/pipeline/WorkPages.tsx`
- `apps/api/src/modules/pipeline/pipeline.service.ts` only for gaps found in review

Migration numbers: none expected.

Tests: existing `opportunity-closure.test.ts` and `pipeline.test.ts` still pass. A sent quotation does not claim an email was delivered unless the send path exists.

Acceptance criteria: won and lost rules stay as they are. Revisions stay immutable. No invoice table.

Outstanding risks: marking a quotation sent without a customer message can be mistaken for delivery.

---

## Phase 3 — Multi-tenant architecture foundation

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 2 accepted, unless the owner explicitly moves this phase earlier |

Features included:

- Tenant row, membership, and settings.
- Backfill of the current organization to one default tenant.
- `tenant_id` on business tables, added as nullable, filled, then enforced.
- Request context supplies the tenant. Queries include it.
- Cross-tenant tests.

Implementation files, when approved:

- New migration after `025`
- `apps/api/src/middleware/authMiddleware.ts`
- `apps/api/src/modules/access/accessControl.ts`
- Each repository that reads business tables
- `apps/api/tests` cross-tenant suite

Migration numbers: assigned when the phase starts. Not written in this audit.

Tests: tenant A cannot read tenant B by id. Built-in grants remain. Password hashes remain. Default tenant contains every pre-migration business row.

Acceptance criteria: no second tenant is required for the current company to keep working. RLS is not switched on in this phase.

Outstanding risks: a missed query predicate. Number sequences are still global until numbering is moved per tenant before finance.

---

## Phase 4 — Finance and billing

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3 accepted. Ledger is a separate approval inside this phase. |

Features included:

- Invoices and lines created from an accepted quotation without editing that quotation.
- Payments and allocations.
- Credit notes.
- Receivables and collections lists.
- Tax and currency taken from tenant settings.
- Ledger journals only if the owner approves that scope.

Implementation files, when approved:

- `apps/api/src/modules/finance/`
- `apps/web/src/features/finance/`
- `packages/validation` finance schemas
- New migration for the approved tables

Migration numbers: assigned at implementation.

Tests: allocation cannot exceed the invoice balance. A user outside the account scope receives 404. Historical quotation totals stay unchanged.

Acceptance criteria: no silent rewrite of won opportunities or accepted quotations.

Outstanding risks: ledger scope creep. Tax rules differ by industry and need a tenant setting, not hardcoded GST.

---

## Phase 5 — Inventory and procurement

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3 accepted. Can follow or precede Phase 4. |

Features included:

- Warehouses, stock movements, balances, suppliers, requisitions, purchase orders, goods receipts, valuation method recorded on the movement.

Implementation files, when approved:

- `apps/api/src/modules/inventory/`
- `apps/web/src/features/inventory/`
- New migration

Migration numbers: assigned at implementation.

Tests: stock cannot go negative unless a tenant setting allows it. Receipt posts a movement in the same transaction as the receipt lines.

Acceptance criteria: the existing product catalogue remains the item master. Products are not duplicated into a second item table.

Outstanding risks: valuation method changes must not rewrite historical movements.

---

## Phase 6 — Project and resource management

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3 accepted. Current project records from Phase 1 remain the parent. |

Features included:

- Milestones, dependencies, budgets, resource allocations.

Implementation files, when approved:

- `apps/api/src/modules/projects/`
- `apps/web/src/features/projects/`
- New migration

Migration numbers: assigned at implementation.

Tests: a dependency cycle is rejected. Allocation stays inside the caller’s project scope.

Acceptance criteria: existing projects stay optional on enquiries and opportunities. Deactivate still keeps the row.

Outstanding risks: none beyond scope leaks on new child tables.

---

## Phase 7 — Service, AMC, and warranty

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 6 accepted for contract-linked projects. Complaint behavior from the current app stays. |

Features included:

- AMC contracts, warranty entitlements, planned service visits.
- Customer confirmation of complaint closure only if the portal or an approved token flow exists. Otherwise closure stays admin confirm.

Implementation files, when approved:

- `apps/api/src/modules/service/`
- `apps/web/src/features/pipeline/ServiceScreens.tsx`
- New migration

Migration numbers: assigned at implementation.

Tests: a service executive sees assigned contracts. A sales executive does not gain enquiry access through this module.

Acceptance criteria: SLA history on existing complaints is not cleared.

Outstanding risks: business-hours calendars are still absent on the current SLA and should be a named change if introduced here.

---

## Phase 8 — Rule-based automation

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3 accepted. Reminder lock from the current scheduler stays. |

Features included:

- Trigger, condition, action definitions.
- Execution logs, retry ceiling, idempotency keys.

Implementation files, when approved:

- `apps/api/src/modules/automation/`
- Worker `scheduled` handler only to call the same dispatcher
- New migration

Migration numbers: assigned at implementation.

Tests: two overlapping runs do not double-apply an action. A forbidden user cannot edit rules.

Acceptance criteria: built-in reminder and SLA jobs keep their current dedupe behavior.

Outstanding risks: a rule that writes business rows must use the same services as the API, not raw SQL that skips scope.

---

## Phase 9 — Communication and integrations

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 8 accepted |

Features included:

- Outbound email, WhatsApp Business, SMS, and signed webhooks as separate connectors.
- Credential storage outside git and outside audit metadata.

Implementation files, when approved:

- `apps/api/src/modules/integrations/`
- New migration for endpoints and delivery logs
- Wrangler bindings only after deployment approval

Migration numbers: assigned at implementation.

Tests: a failed send retries and then stops. The message body is not written to the audit log. Webhook signatures reject a tampered body.

Acceptance criteria: quotation "sent" is updated only after the connector accepts the message, if this phase owns delivery.

Outstanding risks: provider credentials and template approval.

---

## Phase 10 — Customer portal

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3 accepted. Phase 4 for invoices. Phase 9 if portal messages are required. |

Features included:

- Customer users bound to one or more accounts inside one tenant.
- Views for quotations, invoices, payments, projects, complaints, and documents the account is allowed to see.

Implementation files, when approved:

- `apps/api/src/modules/portal/`
- A portal route tree separate from `CrmShell`
- New migration for customer users

Migration numbers: assigned at implementation.

Tests: customer A cannot open customer B’s quotation by id. Staff permissions are not granted by a customer token.

Acceptance criteria: staff password hashes are untouched. Customer passwords use their own store.

Outstanding risks: document download still depends on real storage from an approved R2 phase.

---

## Phase 11 — Advanced analytics and reporting

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 4 accepted for financial measures. Earlier CRM measures can be extended after Phase 2. |

Features included:

- Sales targets, export, saved report definitions.
- Existing summary figures remain scoped.

Implementation files, when approved:

- `apps/api/src/modules/pipeline/pipeline.service.ts` report section or `apps/api/src/modules/reports/`
- `apps/web/src/features/pipeline/WorkPages.tsx` reports page
- New migration for targets and saved reports

Migration numbers: assigned at implementation.

Tests: export uses the same scope as the summary. A team user does not export another team.

Acceptance criteria: forecast remains probability times open expected value unless the owner defines a new formula.

Outstanding risks: large exports need a row ceiling.

---

## Phase 12 — SaaS administration and production readiness

| Field | Value |
| --- | --- |
| Status | Not started |
| Approval | Waiting |
| Dependencies | Phase 3, Phase 4, Phase 10, and Phase 11 accepted for a full SaaS release. A smaller production release can stop at the phases the owner has accepted. |

Features included:

- Platform operator separate from tenant admin.
- Tenant suspend and close without deleting rows.
- Backup and restore drill documented and executed against a non-production target.
- Monitoring and health checks that do not leak secrets.
- Release checklist from the specification section 20.

Implementation files, when approved:

- `apps/api/src/modules/platform/`
- `infra/cloudflare/`
- `docs/DEPLOYMENT.md`
- Wrangler configuration without secret values

Migration numbers: assigned at implementation.

Tests: a tenant admin receives 403 for platform routes. Suspended tenant logins fail closed.

Acceptance criteria: production deploy happens only after the named checkpoint approval. Hyperdrive id in git is a binding id, not a connection string password.

Outstanding risks: placeholder Hyperdrive and KV ids in `apps/worker/wrangler.jsonc` are not a production configuration.

---

## Decision log

| Date | Decision | Result |
| --- | --- | --- |
| 2026-11-20 | Repository audit for the 15-module target | Documents written. No code, migration, or data change. |
| 2026-11-20 | Next implementation phase | Phase 0, after owner approval. Phase 1 does not start automatically. |
| 2026-11-20 | Phase 0 implementation | Accepted locally. Team listing uses the stored `teams.view` scope. Registry allows ALL, TEAM, OWN, and NONE. Visits, products, product interests, and competitor notes page on the server. No migration and no deploy. |
| 2026-11-20 | Phase 1 planning | Plan and test matrix written. Phase 1 remains not started. No code, migration, or data change. |
| 2026-11-20 | Phase 1 source reconciliation | Follow-up transfer, closure cancellation, single quotation acceptance, and product PATCH are in source. Account 360, Mark Sent wording, catalogue edit, and server pages for audit, users, and teams are in source. The product PATCH route is registered once. A second open follow-up is rejected by the existing unique indexes. Pickers that load a full list stop at 20 pages and show the cap error. Account typeaheads say when only the first 20 matches are shown. No migration. |
| 2026-11-20 | Phase 1 local verification | API and Worker typechecks passed. Web production build passed. The API suite and browser pass did not run. Local Postgres on port 5433 timed out on queries, and Docker restart and kill did not return. No reset and no deploy. |
| 2026-11-22 | Phase 1 final local audit | Read-only inspection of `crm_dev` and `crm_test`. No migration, reset, reseed, restore, or data change. Integrity and `crm_dev` identity preservation passed. Authentication, the current suite, and the browser pass are NOT VERIFIED. Phase 1 is not accepted. Phase 2 stays waiting. |
| 2026-11-22 | Acceptance database currency | `crm_accept_phase1` has one organization profile, currency AED. The API suite passed 43 tests with 0 failures. API typecheck passed. `crm_dev` and `crm_test` were not changed. Phase 1 is not accepted. |
| 2026-11-22 | Controlled duplicate enquiry override | Owner changed the earlier warning-only decision. Same-account open-title matches block create and edit unless a reason of 8–300 trimmed characters is supplied and audited. Account-wide matching, no merge/delete, no unique index, no migration. Full API suite passed 43 tests with 0 failures. Web and Worker builds passed. Browser pass and Phase 1 acceptance remain outstanding. |

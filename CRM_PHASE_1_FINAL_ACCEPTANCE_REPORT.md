# Swayam CRM — Phase 1 final acceptance report

Date: 2026-11-22

Verdict: **Phase 1 is not accepted.**

This audit was read-only. It did not migrate, reset, reseed, restore, update, or delete rows in `crm_dev` or `crm_test`. It did not change roles, permissions, users, credentials, or application code, and it did not deploy.

Local Postgres was not accepting connections when the audit started. The existing `crm-postgres` container was already defined and came up healthy on `localhost:5433`. Inspection used `SELECT` only. The backup was read with `pg_restore` writing SQL to standard output. That output was not applied to either database.

## 2026-11-22 implementation update

After this read-only audit, the owner approved a controlled duplicate enquiry override. Same-account open-title matches now block enquiry create and edit unless a reason of 8–300 trimmed characters is supplied and audited as `enquiry.duplicate_override`. No migration, merge, delete, or unique index was added.

Verification after that change: focused enquiry/access tests 10 passed, 0 failed; full API suite 43 passed, 0 failed on `crm_accept_phase1`; API typecheck passed; Worker typecheck and build passed; web typecheck and Vite production build passed. Root `pnpm lint` could not run in this shell because nested `pnpm` is not on PATH, and direct ESLint commands failed because `eslint.config.js` has no TypeScript file patterns. The browser pass still did not run, so the verdict remains **Phase 1 is not accepted**. The older NOT VERIFIED rows below are historical and are superseded only for build and test status by this section.

## Overall result

| Area | Result |
| --- | --- |
| Database integrity, `crm_dev` | PASS |
| Database integrity, `crm_test` | PASS |
| `crm_dev` identity preservation against `backups/crm_dev-20261120-g3.dump` | PASS |
| `crm_dev` synthetic business counts against the 2026-11-20 recorded baseline | PASS |
| DEMO-CABLE product and its 10 quotation lines | PASS against the seed formula and the 2026-11-21 quotation inventory |
| Notification and audit row-level preservation | NOT VERIFIED |
| Authentication and access on a live database | NOT VERIFIED |
| Current-tree API suite, typechecks, and web build | PASS after the 2026-11-22 implementation update |
| Browser pass | NOT VERIFIED |

Critical security and functionality checks remain unverified, so Phase 1 is not fully accepted. Phase 2 stays waiting.

## 1. Database integrity

Checked at 2026-11-22T07:45:29Z. Both databases have migrations `001_starter_identity.sql` through `025_dynamic_roles.sql`, in filename order, with no missing file and no extra applied id. Each database has 154 foreign keys. None are unvalidated. A `NOT EXISTS` check of every foreign key found 0 violating rows.

Explicit relationship checks were also 0 on both databases: contacts, projects, enquiries, quotations, quotation lines, tasks, and activities pointing at a missing account; a contact or project on a different account from its parent enquiry, project, or quotation; an enquiry whose opportunity points at a different account or a different enquiry; a quotation whose opportunity is on another account; an accepted quotation with no opportunity; an accepted quotation whose opportunity is neither `WON` nor `OPEN`; a quotation grand total that does not equal the sum of its line totals; and a revision chain that does not point at the previous revision of the same quotation number.

| Criterion | crm_dev | crm_test | Evidence |
| --- | --- | --- | --- |
| Migrations `001`–`025` present, ordered, and consistent with the files on disk | PASS | PASS | `schema_migrations` matches the 25 files in `apps/api/migrations`. No extras. |
| Foreign keys have no violations | PASS | PASS | 154 constraints, 0 unvalidated, 0 orphan rows. |
| No orphaned contacts, projects, quotations, quotation lines, tasks, or activities | PASS | PASS | Those tables are empty on `crm_test`. On `crm_dev` the foreign-key scan and the explicit parent checks are 0. |
| Account, contact, project, and enquiry relationships are valid | PASS | PASS | Cross-account mismatches: 0. |
| Quotation revisions and historical lines are intact | PASS | PASS | `crm_dev` has 10 quotations and 20 lines. Revision links for `QUO-000011` and `QUO-000014` point at revision 1 of the same number. Line totals match every quotation grand total. `crm_test` has no quotation rows to break. |
| Accepted quotations stay linked to the correct opportunity | PASS | PASS | `crm_dev` has one accepted quotation: `QUO-000009` revision 1, account Vindhya Steel Works, opportunity `OPP-000022`, opportunity status `WON`. No opportunity has two accepted quotations. `crm_test` has none. |
| Audit history remains append-only | PASS | PASS | Both databases have `audit_logs_reject_update_delete` and `audit_logs_reject_truncate`. `crm_dev` still contains `business.reset` (1) and `business.seed` (1). |
| Four built-in roles, grants, assignments, and team memberships are preserved | PASS | PASS | See section 2. `crm_test` uses different role UUIDs from `crm_dev`. That is a separate database, not a broken `crm_dev` identity. |
| No unexpected duplicate natural keys | PASS | PASS | Duplicate groups are 0 for user email, role code, permission code, product code, `(quotation_no, revision)`, user-role pair, and team member. |
| Sequences will not collide with an existing number | PASS | PASS | For every business sequence, the next value is greater than the highest stored number. |

`crm_dev` quotation numbers are reused across revisions. `quotation_no_seq` has last value 16, 10 quotation rows, and 8 distinct numbers. The unique key is `(quotation_no, revision)`, and that key has no duplicate group. The shared numbers are the revision chain, not a broken sequence.

`crm_dev` sequences sit above the current row counts because earlier numbers were consumed before the business reset. Examples: accounts max number 50 with 18 rows; enquiries max 48 with 18 rows. The next value is still above the maximum, so the next insert does not collide.

`crm_test` business tables for accounts, contacts, projects, enquiries, opportunities, quotations, tasks, activities, visits, complaints, documents, and products are empty. Its sequences are ahead of those empty tables (account sequence last value 1433). Tests call `nextval`, and a rolled-back transaction does not return that value. The next value does not collide with a stored number. `crm_test` also holds leftover test identity: 651 users (393 active), 214 roles, 61 teams, 343 notifications, and 17,784 audit rows. The four built-in roles are still system roles and active, and their grants match the same matrix as `crm_dev`. This residue is not a foreign-key failure. It was not cleaned, because this audit does not delete data.

## 2. Data preservation

The valid identity baseline is `backups/crm_dev-20261120-g3.dump` (263,690 bytes, PostgreSQL custom format, written 2026-11-20). It was read, not restored. The synthetic business baseline is the count recorded in `memory.md` after `seed:synthetic` on 2026-11-20. Where no row snapshot exists, this report does not treat the current row as unchanged.

| Criterion | Result | Evidence |
| --- | --- | --- |
| Four built-in roles | PASS | Dump and live `crm_dev` have the same four ids: Admin `e207363c-d3f1-4713-a926-b6f1e0e20112`, Sales Manager `b185a774-48cc-48cf-b212-3718e0c596fb`, Sales Executive `7321f065-c5b4-41ad-8358-82d29bdb3833`, Service Executive `bd2260ab-63b7-4514-ba63-edc9e410a2d1`. All are system roles and active. |
| Users, password hashes, role assignments, and team memberships | PASS | 28 users, 28 role assignments, and 9 team memberships. Sorted signatures of id, email, active flag, password hash, and team match the dump. Role pairs match. Team pairs match. No email was added or removed. The four active accounts remain `admin@swayam.com` (ADMIN), `manager@swayam.com` (SALES_MANAGER), `sales1@swayam.com` (SALES_EXECUTIVE), and `engineer@swayam.com` (SERVICE_EXECUTIVE). 24 users are inactive. |
| Built-in permission grants | PASS | Live system grants equal every row in `apps/api/tests/fixtures/builtin-role-grants.json` (180) plus `roles.read` ALL and `roles.write` ALL for ADMIN. Total 182, the same count as the dump. No fixture row is missing. |
| Synthetic business counts | PASS | Live `crm_dev` matches the recorded seed counts: 18 accounts, 37 contacts, 10 projects, 18 enquiries, 9 opportunities, 10 quotations, 22 tasks, 28 activities, 8 visits, 7 complaints, 3 documents. This is a count baseline, not a stored hash of every business column. |
| DEMO-CABLE product values | PASS | One row: code `DEMO-CABLE`, name `DEMO DC cable set`, description `DEMO catalogue item`, price `180.00`, active, unit Each, tax Standard rate at `5.000`. That matches the catalogue seed and the description restored on 2026-11-21. |
| All 10 DEMO-CABLE quotation lines | PASS | 10 lines, one on each quotation revision below. Quantity `2.000`, rate `180.00`, tax `5.000`, description `DEMO DC cable set`. Discount is `0.00` and line total `378.00` on rejected `QUO-000014` revision 1. Every other line has discount `5.00` and line total `359.10`. Those amounts are the synthetic pricing rule. Quotation numbers match the inventory recorded on 2026-11-21. No separate file of line ids was kept, so the ids themselves were not compared with an older snapshot. |
| Synthetic quotations and revisions | PASS | `QUO-000009` ACCEPTED; `QUO-000010` SENT; `QUO-000011` revisions 1 EXPIRED and 2 APPROVED; `QUO-000012` SUBMITTED; `QUO-000013` DRAFT; `QUO-000014` revisions 1 REJECTED and 2 APPROVED; `QUO-000015` DRAFT; `QUO-000016` DECLINED. Every row has an opportunity. Grand totals are `2852.85`, except rejected `QUO-000014` revision 1 at `3003.00`. |
| Notifications unchanged since the last recorded count | NOT VERIFIED | The last recorded count is 30, after the Phase 0 browser pass on 2026-11-20. The table now has 32: 12 `PENDING`, 5 `STOPPED`, and 15 with no reminder status. The two newest rows are `task.due`, `PENDING`, entity type `task`, created `2026-11-21T12:55:28.300Z`. No row snapshot of the earlier 30 was stored, so this audit cannot prove those 30 rows are the same rows. |
| Audit rows unchanged since a recorded count | NOT VERIFIED | `crm_dev` has 358 audit rows, including `business.reset`, `business.seed`, and 4 `product.updated`. No earlier audit count or row hash was stored, so equality with a prior snapshot is not verified. The append-only triggers are present. |

`crm_test` was not part of the synthetic seed baseline. Its empty business tables and large identity residue are reported above. They are not compared with the `crm_dev` dump.

## 3. Authentication and access

This audit did not log in and did not send API requests. Doing so would write rate-limit rows. The statuses below use the latest completed evidence already recorded.

| Criterion | Result | Evidence |
| --- | --- | --- |
| Admin login | NOT VERIFIED | On 2026-11-21 an existing Admin session loaded the catalogue and quotations and received HTTP 200. This audit did not repeat `POST /api/auth/login` for Admin. That earlier session is not a login test of the current process. |
| Sales Executive login | NOT VERIFIED | On 2026-11-22, `POST /api/auth/login` for `sales1@swayam.com` returned HTTP 500, `{"success":false,"message":"Internal server error"}`, after about 5 seconds. The database on port 5433 was not accepting queries. No token was stored. A successful Sales Executive login was not completed. |
| Service Executive access | NOT VERIFIED | On 2026-11-21 the Service Executive check in a separate browser profile never received an HTTP login response. `/dashboard/quotations` redirected to the login page because no token was stored. The backend denial was not observed. |
| Sales Executive OWN quotation scope | NOT VERIFIED | The same incomplete login blocked the OWN-scope comparison. No completed list or detail response for `sales1@swayam.com` was recorded. |
| Unauthenticated requests return 401 while the database is available | NOT VERIFIED | Before the error-mapping change, unauthenticated `GET /api/auth/me` and quotation reads returned HTTP 500 while the database was down. `apps/api/tests/security.test.ts` asserts 401 for those routes. That file was reported as 8 passed on 2026-11-22 while port 5433 was still refusing connections, and the TAP output was not saved. It does not show the 401 path with the database available. |
| Database connection failure returns 503 | NOT VERIFIED | The same security file maps a connection timeout and `ECONNREFUSED` to HTTP 503 and `The service is temporarily unavailable`. The run was reported passed, without a retained TAP log, and the database was down. A live request was not repeated after that change, so a live 503 was not observed. The observed live failure remains the earlier HTTP 500. |

## 4. Build and test status

This audit did not run the suite, the typechecks, or the web build. The API suite writes fixtures to `crm_test`, which this audit was not allowed to change.

| Check | Result | Latest evidence |
| --- | --- | --- |
| API tests | NOT VERIFIED | Retained TAP in `tmp-suite.txt` and `tmp-suite2.txt`: 37 tests, 0 failed, on 2026-11-20. That log does not contain the Phase 1 test. A later session reported 39 passed and then stopped a following run because Postgres stopped answering. No TAP for 39 tests was saved. The current tree was not run. |
| Security tests | NOT VERIFIED | `npx tsx --test tests/security.test.ts` was started on 2026-11-22 and reported as 8 passed. The TAP log was not retained. This audit did not re-run it. |
| API TypeScript check | NOT VERIFIED | The same 2026-11-22 session reported `tsc -p tsconfig.json --noEmit` passed for `apps/api`. This audit did not re-run it. |
| Worker TypeScript check | NOT VERIFIED | The last report is from the Phase 1 verification session that also reported the web build. No command output was retained. This audit did not re-run it. |
| Web production build | NOT VERIFIED | Reported passed in that same Phase 1 verification session, before the later database stall. No build log was retained. This audit did not re-run it. |
| Browser verification | NOT VERIFIED | Partial read-only Admin checks on 2026-11-21 covered the catalogue and the quotation list, including Mark Sent wording and the recorded quotation numbers. Service Executive access and Sales Executive OWN scope did not complete. No browser pass was run in this audit. |

## Phase 1 acceptance matrix

The matrix is `CRM_PHASE_1_TEST_MATRIX.md`. A source implementation is not a pass. Rows without a completed test run are NOT VERIFIED.

| Id | Result | Why |
| --- | --- | --- |
| A1 | NOT VERIFIED | 401 while the database is available was not observed. |
| A2–A10 | NOT VERIFIED | Covered by `apps/api/tests/phase-1.test.ts` in source. No retained passing TAP includes that test. |
| A11 | NOT VERIFIED | Sales Executive OWN quotation scope was not completed. |
| A12 | NOT VERIFIED | Browser checks for every built-in role were not completed. |
| C1–C5 | NOT VERIFIED | Account 360 API cases were not run in a retained log. |
| C6–C8 | NOT VERIFIED | Admin Account 360 was viewed on 2026-11-21. Narrow layout, both themes, and return navigation were not recorded as a completed pass. |
| E1–E9 | NOT VERIFIED | Conversion cases were not run in a retained log. |
| E10 | NOT VERIFIED | Browser conversion is forbidden on `crm_dev` and was not run on `crm_test`. |
| O1–O12, O14 | NOT VERIFIED | Opportunity API cases were not run in a retained log. |
| O13 | NOT VERIFIED | A win plus a separate lifecycle change was not performed. |
| Q1–Q7 | NOT VERIFIED | Quotation API cases were not run in a retained log. |
| Q8 | NOT VERIFIED | Admin read-only detail on 2026-11-21 saw Mark Sent wording. A PDF download was not recorded as completed in this audit. |
| T1–T6 | NOT VERIFIED | Reminder cases were not run in a retained log. |
| P1–P6 | NOT VERIFIED | Pagination and catalogue API cases were not run in a retained log. |
| P7–P8 | NOT VERIFIED | Full pager and picker browser checks were not completed. |
| Section 8 browser regression | NOT VERIFIED | The required Admin and non-admin screen pass was not completed. |
| Section 9 `crm_dev` signatures | PASS for identity and business counts | Users, roles, grants, and team memberships match the dump. Business counts match the synthetic baseline. Notifications do not match the last recorded count of 30. |
| Section 10 commands | NOT VERIFIED | Not run in this audit. |

## Unresolved issues

- Phase 1 cannot be accepted until Admin login, Sales Executive login, Service Executive access, and Sales Executive OWN quotation scope succeed against a database that is accepting queries.
- Live HTTP 401 with the database available, and live HTTP 503 when the connection fails, have not been observed after the error-mapping change.
- The API suite and typechecks passed after the 2026-11-22 implementation update, and the web production build passed. The browser pass still has no retained completed log for the current source.
- `crm_dev` notifications are 32, two above the last recorded count of 30. The two newest rows are pending task reminders from 2026-11-21. The other 30 were not snapshotted.
- `crm_dev` audit history has no stored count to compare. The append-only triggers are in place.
- `crm_test` contains hundreds of leftover users, roles, teams, notifications, and audit rows from earlier suites. Business tables are empty and foreign keys are clean. Cleaning that database needs a separate owner decision. This audit did not delete those rows.
- Document bytes are still mock. Mark Sent does not send a message. Forgot-password still cannot deliver a token. The complaint assignee list still depends on the built-in Service Executive role. None of these were in the Phase 1 data change.

## Recommended next phase

Stay on Phase 1. Do not start Phase 2.

When the owner wants the verification run, with Postgres healthy and writes limited to `crm_test` fixtures:

1. Run `corepack pnpm --filter @apps/api test` and keep the TAP summary.
2. Run the API and Worker typechecks and the web production build, and keep the exit codes.
3. Repeat Admin login, Sales Executive login, Service Executive quotation denial, and Sales Executive OWN scope on the local app.
4. Confirm an unauthenticated request returns 401 while the database is up, and that a failed database connection returns 503.
5. Record `crm_dev` notification and audit counts before and after that pass.

Phase 2 remains waiting until those checks pass and the owner accepts Phase 1.

# Execution notes

## 2026-11-18 — Phase 0 toolchain

Converted the existing monorepo from JavaScript to TypeScript and added the approved safety controls. CRM domain modules are not started.

What changed and why:

- API, web, shared, and validation packages now compile as TypeScript.
- Global API rate limiting and a 5-failure / 15-minute authentication limiter are enforced in the API. The Worker can store those counters in KV when `RATE_LIMIT` is bound.
- Client error responses no longer include stack traces or raw database messages. The health check no longer returns the database name or driver error.
- SQL migrations live in `apps/api/migrations`. `pnpm run db:seed` inserts development data only when `NODE_ENV=development` and does not create tables.
- Public self-registration is removed. Disabled users cannot sign in.
- The Worker entry adapts the Express app for Cloudflare, reads Hyperdrive into `DATABASE_URL`, and uses a pool size of 1.
- The web shell has a light/dark toggle stored in `localStorage` under `materialtrack.theme`, and the dashboard navigation collapses on small screens.

Constraints to preserve:

- Four roles only: ADMIN, SALES_MANAGER, SALES_EXECUTIVE, SERVICE_EXECUTIVE. The starter seed still uses the temporary `admin` / `manager` / `user` rows until Phase 1 replaces the identity schema.
- Express stays the API. Workers reach it through the fetch adapter. PostgreSQL access stays on the backend through `pg`.
- Production uses separate Supabase projects and Hyperdrive. Seeds never run outside development.
- Approved quotation revisions stay immutable once that module exists.
- In-app notifications only for release 1. Attachments go to R2. Teams are single-level. Projects stay optional. RLS stays off.
- Complaint closure, when built, is requested by the Service Executive and confirmed by Admin.
- Do not build CRM screens until the MaterialTrack HTML prototype is in the repo. The current UI is the converted starter shell.

Files touched:

- `apps/api` TypeScript sources, `apps/api/migrations/001_starter_identity.sql`, API tests, Dockerfile, `.env.example`
- `apps/web` TypeScript sources, theme toggle, `index.html`, Tailwind dark mode
- `apps/worker/src/index.ts`, `wrangler.jsonc`
- `packages/shared`, `packages/validation`
- Root `package.json`, `.gitignore`, `README.md`, `docs/DATABASE.md`

Verification:

- API tests: 7 passed.
- API `tsc` build passed.
- Web `tsc` and Vite production build passed.
- Worker `tsc --noEmit` passed.
- Migrations were not applied to a running database in this session.

## 2026-11-18 — Phase 1 identity migration

Applied `001_starter_identity.sql` and `002_crm_identity.sql` to the local development database `pern_monorepo_dev` on localhost:5433. No staging or production database was used.

The integer tables were renamed to `starter_users`, `starter_roles`, `starter_permissions`, `starter_user_roles`, and `starter_role_permissions`. Their rows were not dropped or updated. This database had no starter rows before the migration. The new UUID tables are `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `teams`, `team_members`, and `audit_logs`. The four role codes and permission matrix were inserted. No user passwords were inserted by the migration.

Manual rollback is `apps/api/rollback/002_crm_identity_down.sql`. It was not run.

## 2026-11-18 — Phase 1 authentication and access

Connected the API and shell to the UUID identity schema. Login, logout, current user, password change, and password reset now use the four CRM roles. Authorization checks module, action, and record scope from the database. User administration is Admin-only. Users are deactivated, not deleted. Teams are single-level, with one team per user.

Development accounts are created only by `pnpm run db:seed` when `NODE_ENV=development`. Their passwords live in gitignored `apps/api/.dev-credentials.json`. The migration does not insert users. Staging and production were not seeded or deployed.

The local database now has the preserved integer `starter_*` tables and the UUID CRM tables. API tests: 12 passed. API, web, and Worker TypeScript checks passed. Admin login, dashboard counts, and the user list were exercised in the browser at `http://localhost:5174`.

Constraints:

- Roles remain ADMIN, SALES_MANAGER, SALES_EXECUTIVE, and SERVICE_EXECUTIVE.
- Do not hard-delete users.
- Do not run the rollback while later migrations exist.
- Do not put development passwords in source control or in this file.

## 2026-11-18 — Workbook passwords on the local accounts

The four CRM account passwords were changed to the password column in DemoID-Data.xlsx. The update ran only against localhost:5433. Existing sign-in tokens for those accounts were invalidated. No remote or production database was changed.

## 2026-11-18 — Phase 1 verification fixes

Authentication failures are counted before the login handler runs, and a response other than 401 releases that count. Five failed attempts still lock the client. The team list returns every team only for Admin. A sales manager sees the team they belong to or manage. Sales and service users see only their own team.

`apps/api/migrations/003_team_view_own_scope.sql` records that sales and service `teams.view` should be OWN. It was not applied in that session. The API enforces the narrower list without it. The rollback script was not run. No users, teams, or audit rows were deleted.

## 2026-11-18 — Phase 1 security remediation

Applied these migrations only to local `crm_dev` on localhost:5433:

- `003_team_view_own_scope.sql`: `teams.view` is OWN for SALES_EXECUTIVE and SERVICE_EXECUTIVE. ADMIN remains ALL. SALES_MANAGER remains TEAM.
- `004_audit_logs_append_only.sql`: before-triggers reject UPDATE, DELETE, and TRUNCATE. Inserts and reads still work. The local application user is the table owner and a superuser, so privilege revocation alone does not stop it.
- `005_rate_limit_counters.sql`: atomic counter table used by the API process and the Worker.

The Worker no longer counts in KV. KV read-then-write can lose concurrent increments. Both the running API and the Worker use one PostgreSQL upsert, so the five-failure and 15-minute policy is shared. Eight concurrent database connections produced counts 1 through 8. A synthetic client stayed blocked for the full stored window (about 899 seconds), then a failed login returned 401 again. A successful login did not clear an active lock or reset the failure count to zero.

Verification: API tests 19 passed, plus the separate concurrent counter test. API build, frontend typecheck, frontend production build, Worker typecheck, and Worker dry-run bundle passed. Nothing was deployed. Phase 2 was not started. Test users and teams created by the suite were left in place. A superuser can still disable the audit triggers deliberately.

## 2026-11-18 — Organization profile

Added `006_organization_profile.sql` on local `crm_dev` only. The table allows one row, enforced by a unique singleton flag. Admin has `masters.read` and `masters.write` at ALL. The other three roles can read and cannot write. Routes are `GET`, `POST`, and `PUT` `/api/masters/organization` and the same paths under `/api/v1`. Creation and updates are audited. Logo upload is not available because file storage is not implemented. Users, teams, and migrations 001–005 were not changed. Nothing was deployed.

## 2026-11-18 — Reference workspace screens

The signed-in app now follows the screen inventory in `docs/reference/02-Design` and the sales walkthrough in `docs/reference/05-Sales-Marketing`. Navigation is Overview, Customers, Sales, and Service & insight, plus the existing Users, Teams, and Organization links. Dashboard, accounts, contacts, projects, visits, log visit, pipeline, quotations, follow-ups, complaints, product interest, competitor intel, and the field-app reference are sample views in the browser. Roles, sign-in, and the API stack were not changed. Sample rows are not stored in the database. Nothing was deployed.

## 2026-11-18 — Slice 1, demo screens removed

The fictional reference records and static CRM screens were removed from the web app. They were never stored in the database. The sidebar is Overview, Customers, Sales, Service, Insights, and Administration. It collapses to icons on desktop and opens as a drawer on a narrow screen. Field app, competitor intel, the heat map, fake metrics, and the extra Log visit button are gone. The dashboard reads `/api/dashboard/stats` and shows only user and role counts. Account, sales, and service pages are empty states. Audit logs read the existing audit API. Users, teams, organization, authentication, roles, and migrations were not changed by this slice. Nothing was deployed.

## 2026-11-18 — Slice 2A, accounts

Migration `007_accounts.sql` adds the accounts table, an `account_code_seq` sequence, and `accounts.read`, `accounts.write`, and `accounts.deactivate`. Admin is ALL. The sales manager is TEAM. The sales executive can read and write OWN accounts and cannot deactivate them. The service executive can read LINKED accounts only; no service link exists yet, so that list is empty, and they cannot write. Account codes are `ACC-` plus a six-digit sequence value and are not accepted from the client. Duplicate legal name, display name, email, phone, and GST are blocked unless the caller supplies an override reason, which is audited. Lifecycle moves PROSPECT to QUALIFIED to CUSTOMER on the same row. Deactivation keeps the row and marks it INACTIVE. Migrations 001–006 were not edited. API tests run only against local `crm_test`. `crm_dev` has the new empty accounts table and was not given test accounts. Nothing was deployed.

## 2026-11-18 — Slice 2B, contacts

Migration `008_contacts.sql` adds contacts that belong to an account. There is no contact owner or team column. Access uses the parent account scope. Admin is ALL. The sales manager is TEAM. The sales executive can read and write OWN contacts and cannot deactivate them. The service executive can read LINKED contacts only; no service link exists, so that list is empty, and they cannot write or deactivate. One active primary contact per account is enforced by a partial unique index and an account-row lock inside the write transaction. The same email on the same account is blocked unless an override reason is audited. A shared mobile or WhatsApp number is reported and does not block creation. Deactivation keeps the contact and clears the primary flag. Audit metadata does not include email, phone, WhatsApp, or notes. Migrations 001–007 were not edited. Tests ran on local `crm_test`. `crm_dev` received the empty contacts table only. Nothing was deployed.

## 2026-11-18 — Slice 2C, projects

Migration `009_projects.sql` adds projects, `project_code_seq`, and `projects.read`, `projects.write`, and `projects.deactivate`. It also adds `UNIQUE (account_id, id)` on contacts so a project can reference `(account_id, primary_contact_id)` with `ON DELETE RESTRICT` and `ON UPDATE RESTRICT`. Admin is ALL. The sales manager is TEAM. The sales executive can read and write OWN projects and cannot deactivate them. The service executive can read LINKED projects only; no service link exists, so that list is empty. A project is visible only when both the project and its account are in scope. Codes are `PRJ-` plus a six-digit sequence value. Writes lock accounts in ascending id order, then the contact, then the project. A same-account name match warns and does not block. Deactivation keeps the row. Audit metadata does not include the description. Migrations 001–008 were not edited. Tests ran on local `crm_test` and deleted only the fixture ids they created. `crm_dev` has the empty projects table and no project rows. Nothing was deployed.

## 2026-11-18 — Slice 2D, enquiries

Migration `010_enquiries.sql` adds enquiry sources, categories, close reasons, `enquiry_no_seq`, and enquiries. It also adds `UNIQUE (account_id, id)` on projects so an enquiry can reference a contact or project on the same account. Permissions are `enquiries.read` and `enquiries.write` only. Admin is ALL. The sales manager is TEAM. The sales executive is OWN. The service executive is NONE, so the routes return 403. Numbers are `ENQ-` plus six digits and are assigned by the database. A new enquiry starts as NEW. Status moves follow NEW to ASSIGNED, CONTACTED, NOT_QUALIFIED, or CLOSED; ASSIGNED to CONTACTED, NOT_QUALIFIED, or CLOSED; CONTACTED to QUALIFIED, NOT_QUALIFIED, or CLOSED; and QUALIFIED to CLOSED. NOT_QUALIFIED, CONVERTED, and CLOSED have no onward move. The status API rejects CONVERTED. A database trigger allows CONVERTED only from QUALIFIED, for a future opportunity conversion that does not exist yet. An expected amount stores the organization currency at the moment the amount is saved or changed. The same title on the same open account warns and still saves. Audit metadata does not include the requirement text. Migrations 001–009 were not edited. The API suite on local `crm_test` passed 24 tests with no failures. `crm_dev` has the empty enquiries table, the seeded reference lists, 28 users, and no account, contact, project, or enquiry rows. Nothing was deployed. Opportunities, quotations, activities, tasks, and notifications were not started.

## 2026-11-18 — Remaining modules, migrations 011–016

Migrations 011–016 add the catalogue, opportunities, activities and tasks, quotations, notifications, and complaints. Migrations 001–010 were not edited. Both local `crm_dev` and `crm_test` have 001 through 016 applied. Tests ran only on local `crm_test`. The sequential API suite passed 25 tests with no failures, including the new pipeline test. API and worker typechecks passed. The web production build passed after unused route symbols were removed. Nothing was deployed.

Opportunity numbers are `OPP-` plus six digits. A qualified enquiry converts to an opportunity in one transaction and becomes CONVERTED. A second conversion is rejected. Lost requires a loss reason. Won requires an accepted quotation or a written exception. Quotation numbers are `QUO-` plus six digits, with a revision. Totals are calculated on the server. A submitted quotation cannot be edited in place; a revision copies it to a new draft. The creator cannot approve their own quotation. Complaint numbers are `TCK-` plus six digits. A service executive can work assigned complaints and cannot read enquiries or opportunities. Closing a complaint requires an administrator. Sales executive complaint access stays empty because there is no sales-to-complaint link. Enquiry and opportunity follow-ups are tasks, one open follow-up per parent. Notifications are in-app rows for the recipient only. Reminders use a dedupe key.

`crm_dev` still has 28 users and the four roles ADMIN, SALES_MANAGER, SALES_EXECUTIVE, and SERVICE_EXECUTIVE. Accounts, contacts, projects, enquiries, opportunities, quotations, products, complaints, tasks, activities, and notifications are 0. Seeded master counts are enquiry sources 8, categories 5, close reasons 7, opportunity stages 6, loss reasons 7, activity types 7, task priorities 4, and complaint categories 7. No test business rows were inserted.

Not implemented, because the approved store or a frozen module does not support it: file attachments, industry and account type on the existing account form, discount-threshold policy, notification templates, and country masters. Waiting time is subtracted from elapsed SLA time; there is no business calendar. The next review date while waiting is seven days ahead. Opportunity stage codes are fixed in application transitions and are not an editable master. The new screens list records and show empty states. They do not yet provide a pipeline board, quotation or opportunity forms, a task form, activity timelines on existing record pages, or a formatted report. The complaint form asks for an account and does not save without one. Reports currently show the authorized JSON summary, and the dashboard cards use the same counts.

## 2026-11-18 — Remaining screens and classification masters

Migration `017_classification_and_policies.sql` adds industries, account types, a single discount-policy row, and notification templates. Migrations 001–016 were not edited. It is applied on local `crm_dev` and `crm_test`. Account types seeded are Prospect and Customer. Industries start empty so an administrator can add real values. Accounts keep the existing text fields and gain optional foreign keys. `crm_dev` still has 0 accounts, 0 opportunities, and 0 other business rows.

The web app now has an opportunity pipeline and create/edit/detail flow, quotation draft, approval, revision, customer response, and PDF download, task create/edit/completion, activity history on account, enquiry, opportunity, and complaint pages, a complaint form that searches accounts and selects contact, project, category, priority, and assignee, and formatted reports. A line discount above the optional admin threshold is flagged. Approval is still required for every quotation. Notification text comes from the template table and still inserts the record title through `{{body}}`.

Complaint SLA remains elapsed clock time minus waiting time. Entering Waiting requires a note and sets the next review date seven days ahead. There is no business-hours calendar. File attachments were not added: the worker has no R2 bucket configured, and local file storage was not introduced. Country, state, and city stay free-text address fields because the SRS marks a geographic catalogue as recommended and no approved list was supplied.

The sequential API suite on `crm_test` passed 25 tests with no failures. API, web, and worker typechecks passed. The web production build passed. Nothing was deployed.

## 2026-11-18 — Compact UI, demo data, and inactive test users

The web layout is tighter: content padding, cards, tables, forms, and the sidebar use the existing CRM styles, with short CSS transitions and a reduced-motion override. The dashboard counts accounts, contacts, active projects, open enquiries, open opportunities, pipeline value, pending and overdue tasks, quotations awaiting approval, and open complaints from the signed-in user's scopes. It also lists recent activities and upcoming follow-ups. Users and teams use the same cards, badges, and compact tables. The active user list shows the four retained accounts. Inactive users remain available from the directory filter.

Local `crm_dev` only: 24 phase1 test users and 7 "Other Team" rows were marked inactive. They were not deleted. Retained active users are admin@swayam.com, manager@swayam.com, sales1@swayam.com, and engineer@swayam.com. Role rows are still ADMIN, SALES_MANAGER, SALES_EXECUTIVE, and SERVICE_EXECUTIVE. Credentials were not changed.

`apps/api/src/db/seedDemo.ts` (`pnpm seed:demo` from `apps/api`) inserts fictional DEMO records only when the database is local `crm_dev` on port 5433. A second run does not add rows. Counts: 4 accounts, 4 contacts, 4 projects, 4 enquiries, 4 opportunities, 4 activities, 4 tasks, 4 quotations, 4 products, 4 complaints, and 4 notifications. Active teams are Development Sales plus four unstaffed DEMO teams. Four staffed teams were not created because a person can belong to only one team and the retained users already have their assignments. Currency is the organization currency, AED. `crm_test` was not seeded. Nothing was deployed.

## 2026-11-18 — Visits, product interest, and competitor intelligence

Migration `018_visits_interest_competitors.sql` adds visits, interest categories and subcategories, product interests, and competitor observations. Migrations 001–017 were not edited. It is applied on local `crm_dev` and `crm_test`. Interest categories are Piping, Fittings, Valves, Safety, and Plumbing Fixtures. The sidebar and page title say Product Catalogue. Local `crm_dev` has four DEMO visits, four product-interest rows, and four competitor observations linked to the existing DEMO accounts. A second `pnpm seed:demo` does not add those rows again. Account contact rows are labeled Contact details and include a name, type, and email or phone. Names are stored on `account_channels.contact_name` (migration `020_account_channel_names.sql`). The public root URL opens a Swayam CRM landing page with the login form on the same screen. The landing page uses its own light and dark color tokens on `.land`, driven by the existing `crm.theme` value, so the page, cards, login panel, inputs, and footer switch together. On desktop the landing page is sized to `100svh` and fits without a scrollbar at 1920×1080, 1366×768, and 1280×720. Narrower screens can scroll, with the scrollbar hidden. The Swayam logo is the favicon, the sidebar mark, and the footer mark. Privacy Policy is linked from the footer.

Admin is ALL. The sales manager is TEAM. The sales executive is OWN. The service executive can read and write assigned visits only. Product interest and competitor intelligence are NONE for the service executive. Existing permissions were not changed. Photos are not stored because R2 is not configured. The sequential API suite on `crm_test` passed 26 tests with no failures. Nothing was deployed.

## 2026-11-19 — Live notifications and reminders

Migration `021_notification_reminders.sql` adds due time, snooze time, reminder status, stop reason, and acknowledged time to the existing `notifications` table. Migrations 001–020 were not edited. It is applied on local `crm_dev` and `crm_test`. Both databases already had migrations 001–020. `notifications.read` remains OWN for ADMIN, SALES_MANAGER, SALES_EXECUTIVE, and SERVICE_EXECUTIVE.

The header bell reads the signed-in user's rows. Reminders are created by the API process every 60 seconds and once at startup, and by the Worker `scheduled` handler. `apps/worker/wrangler.jsonc` has a 15-minute cron trigger and was not deployed. Due and overdue reminders cover open tasks, enquiry follow-ups, and opportunity follow-ups for the responsible active user. A submitted quotation notifies users who can approve it, excluding the owner. Snooze choices are 10 minutes, 30 minutes, 1 hour, and 09:00 the next day in the organization timezone, Asia/Dubai. Live updates use an authenticated server-sent events stream, with a 25-second poll when the stream drops. Logout closes that user's streams. Browser push is not implemented.

The sequential API suite on `crm_test` passed 28 tests with no failures. API, web, and worker typechecks passed. The web production build passed. After the API started, `crm_dev` notifications went from 5 to 6 because the scheduler added a reminder for an existing overdue task. Accounts stayed at 5 and users at 28. No test accounts, enquiries, or tasks were inserted into `crm_dev`. Nothing was deployed.

## 2026-11-19 — LINKED record access

No new migration. Accounts, contacts, projects, and complaints already store the relationships. `scopeClause` now applies LINKED instead of returning no rows.

A service executive can read an account when they are the assignee or owner of a complaint, visit, or task on that account. Contacts follow that account. A project is readable only when one of those assigned records also points at that project, and the account check still applies. A sales executive can read a complaint when they own its account. Service complaint access stays ASSIGNED. Write and deactivate permissions were not added. Admin stays ALL. The sales manager stays TEAM. Sales account, contact, and project access stays OWN.

`apps/api/tests/linked-access.test.ts` passed on `crm_test`. The accounts, contacts, projects, and pipeline tests also passed. API typecheck passed. `crm_dev` stayed at 28 users, 5 accounts, 4 contacts, 4 projects, and 4 complaints. Nothing was deployed.

## 2026-11-20 — Opportunity won and lost closure

Migration `022_opportunity_closure.sql` adds `closed_at`, `closure_note`, and `competitor_name` to `opportunities`, plus the `opportunity.handoff` notification template. Migrations 001–021 were not edited. It is applied on local `crm_dev` and `crm_test`. Existing open opportunities were not closed.

A win still requires negotiation, and either an accepted quotation or an exception of at least 8 characters. The user can link an in-scope project on the same account or create one through the existing project owner and account rules. A second project is not created when that name already exists or the opportunity already has a project. Project ownership is not changed. The project owner is notified when they are not the person closing the opportunity. A loss requires an active loss reason and a closure note of at least 8 characters. Competitor text is optional and is stored only on a loss. Won and lost opportunities cannot be reopened. The expected value stays on the opportunity. An accepted quotation total stays on the quotation and is shown beside it. Account lifecycle is not changed by a win.

The reports page groups lost opportunities by reason, owner, team, month, and competitor. The figures use the caller’s opportunity scope. `crm_dev` has no lost opportunities, so those sections are empty. The sequential API suite on `crm_test` passed 30 tests with no failures. API, web, and worker typechecks passed. The web production build passed. `crm_dev` stayed at 28 users, 5 accounts, and 4 open opportunities. Channel Check Works stayed active. Nothing was deployed.

## 2026-11-20 — Complaint SLA alerts

Migration `023_complaint_sla.sql` adds `first_response_at`, `first_resolved_at`, and `pause_seconds_at_resolution` to `complaints`, plus `complaint_sla_notices` and four notification templates. Migrations 001–022 were not edited. It is applied on local `crm_dev` and `crm_test`. Existing complaint rows were kept. The first response and resolution times were filled from existing status history.

Both clocks start at `complaints.created_at`. Response hours and resolution hours come from the complaint priority. The response clock ends at the first move to `IN_PROGRESS` and is not restarted. The resolution clock ends at the first move to `RESOLVED`. Waiting pauses both clocks and adds the interval to `sla_paused_seconds`. A response warning is one hour before the response deadline, and a resolution warning is four hours before the resolution deadline. A warning is not sent after its deadline. Each warning and each breach is recorded once. The current assignee is notified, and the active team manager is notified when the complaint has a team. One person is not notified twice. Reopening does not clear the historical timestamps and does not start another SLA cycle. Closure is still requested by the service executive and confirmed only by an administrator. There is no customer confirmation.

The scheduler uses the existing reminder lock, so overlapping runs cannot insert a second notice. The sequential API suite on `crm_test` passed 31 tests with no failures. API, web, and worker typechecks passed. The web production build passed. The local scheduler recorded one response-breach notice for the existing assigned demo complaint TCK-000001 because its response deadline had already passed. The four demo complaints remain. Nothing was deployed.

## 2026-11-20 — Management reports

No new migration. Migrations 001–023 were not edited. There is no target or quota table, and none was created.

The existing dashboard and `/api/reports/summary` now add pipeline age, expected closure month, open pipeline by owner and team, won and lost expected value, conversion, average closure time, a probability-weighted forecast, quarterly lost results, enquiry and activity counts, completed visits, overdue follow-ups, and average complaint response time. Accepted quotation totals stay in the quotation section. Won value is the opportunity expected value. A date filter uses the organization timezone. Owner, team, status, assignee, and priority filters are applied with the caller’s record scope. Grouped report results are not a paged line list.

Conversion is won divided by won plus lost for opportunities closed in the selected period. It is blank when nothing closed. The weighted forecast is open expected value multiplied by probability, grouped by the expected close date. It is not a quotation total. Complaint overdue means the complaint is still unresolved and past the live resolution deadline. A historical breach remains after the complaint is resolved.

The sequential API suite on `crm_test` passed 32 tests with no failures. API, web, and worker typechecks passed. The web production build passed. `crm_dev` still showed 5 accounts, 4 open opportunities, and 4 complaints. Nothing was deployed.

## 2026-11-20 — Document metadata with mock storage

Migration `024_documents.sql` adds document metadata only. Migrations 001–023 were not edited. It is applied on local `crm_dev` and `crm_test`. No file bytes are stored. No sample documents were inserted into `crm_dev`.

Uploads are recorded through `MockDocumentStorageProvider`. Every row is `storage_provider = MOCK` and `storage_status = MOCK_NOT_PERSISTED`, with no storage key. The download route refuses mock files. The page says the upload is a development simulation and that the file content is not stored. `R2DocumentStorageProvider` exists only as a later integration point and is not connected.

Documents can belong to an account, contact, project, opportunity, quotation, or complaint. List, detail, upload, and removal use the parent record’s existing read or write scope, including LINKED access. A guessed document id returns not found. Files must be PDF, JPG, JPEG, PNG, DOCX, or XLSX, at most 20 MB, with a matching extension, MIME type, and file signature. Removal sets `deleted_at`. Audit rows record the action, parent, extension, and size, not the file content.

The sequential API suite on `crm_test` passed 33 tests with no failures. API, web, and worker typechecks passed. The web production build passed. Nothing was deployed.

## 2026-11-20 — Tasks, follow-ups, and activity timeline

No new migration. Migrations 001–024 were not edited. Tasks, activities, visits, and notifications stay in their existing tables.

A completed task can store an outcome as one Note activity on the same account, contact, project, enquiry, opportunity, or complaint. Completing or cancelling a task stops its pending reminder. Reassignment stops the former assignee’s pending task reminder and frees its dedupe key so the new assignee can receive the next one. A lost or won opportunity does not get a new follow-up reminder. Completed visits appear on the activity timeline as the same visit, labeled “same visit record”, and are not copied into activities. Contact and project pages show that timeline. Enquiry and opportunity pages list follow-up tasks. The dashboard adds my open tasks, my overdue tasks, tasks due today, and upcoming visits, using the caller’s scope. Reports add task status, assignee, team, follow-up completion, and activity type, account, and project counts. A service executive sees those task figures without the sales pipeline.

The sequential API suite on `crm_test` passed 34 tests with no failures. API, web, and worker typechecks passed. The web production build passed. Browser checks used existing `crm_dev` records and did not create tasks, activities, or visits. Nothing was deployed.

## 2026-11-20 — Task pagination and timeline checks

No new migration. Migrations 001–024 were not edited. No Follow-up activity type was added. A follow-up remains one task. Typing an outcome on completion stores that text on the task. It does not create a second activity. A call or meeting is still logged only when someone records that activity.

`GET /api/tasks` now pages on the server. The default page size is 25 and the maximum is 100. The response includes the page, page size, total, and total pages. Search, status, priority, assignee, due today, and the existing record filters stay on the query, and the total is counted inside the caller’s scope. Dashboard and report totals do not use this page. The task page has Previous and Next, and it returns to page 1 when the filter changes.

The sequential API suite on `crm_test` passed 35 tests with no failures. That includes page boundaries, scoped totals, contact and project timelines, one visit row, reminder reassignment, a snoozed reminder, two overlapping scheduler runs, cancellation, and the Asia/Dubai day boundary. API, web, and worker typechecks passed. The web production build passed. Browser checks used existing demo contacts and projects and did not create records. Nothing was deployed.

## 2026-11-20 — Enquiry follow-up handoff and list pagination

No new migration. Migrations 001–024 were not edited. No rows were inserted into `crm_dev`. Nothing was deployed.

Converting a qualified enquiry keeps the enquiry, its activities, and its completed or cancelled tasks. An open enquiry follow-up task is relinked to the new opportunity and keeps its id, due date, assignee, description, account, and enquiry link. Its source becomes `OPPORTUNITY_FOLLOW_UP`. If there is no open follow-up but a next follow-up date exists, the conversion creates one opportunity follow-up. It does not create both. A waived enquiry with no date gets no opportunity follow-up. Pending or snoozed enquiry reminders are stopped. A snoozed reminder on the transferred task stays on that same task. Converted, closed, and not-qualified enquiries do not receive a new enquiry follow-up when edited, and their stored next follow-up date is left as it was. A repeated conversion returns 409. The conversion runs in one transaction. Winning an opportunity does not change the account lifecycle. Duplicate enquiry titles are still warned about and can still be saved. That blocking rule is not approved. Automatic promotion to CUSTOMER is not approved.

Opportunities, quotations, complaints, and activities use server pages: `page`, `pageSize`, `total`, and `totalPages`. The default page size is 25 and the maximum is 100. Totals are counted after scope and filters. Ordering uses the existing time column and then id.

The sequential API suite on `crm_test` passed 36 tests with no failures. API, worker, and web typechecks passed. The web production build passed. Browser sign-in could not be completed: PostgreSQL was not accepting connections on port 5433, and login returned 500. No `crm_dev` business rows were created or edited for this check.

## 2026-11-20 — Dynamic roles and permissions

Migration `025_dynamic_roles.sql` is additive. Migrations 001–024 were not edited. It was applied only to local `crm_dev` and `crm_test`. Nothing was deployed.

The four built-in roles stay system roles. Their codes are unchanged. They cannot be edited, renamed, or deactivated. Custom roles use a generated code and a database id. Active role names are unique after trimming and lowercasing. A custom role with assigned users cannot be deactivated until those users are moved. There is no role delete.

`roles.read` and `roles.write` were added and granted only to ADMIN at ALL. The captured pre-migration grant matrix is in `apps/api/tests/fixtures/builtin-role-grants.json`. After migration, every previous grant row is still present at the same scope. The only additions are those two ADMIN grants.

Permissions are evaluated from the database on each authenticated request. Changing a role’s permissions applies to the existing token on the next request. Changing a user’s role still increments `token_version`, so the old token is rejected. Inactive roles do not grant permissions and cannot be assigned. An administrator cannot assign a role that grants a permission or a wider scope than they hold. The last active user with the ADMIN role cannot be removed. The authorization token is the only value stored in browser storage.

The role page lists built-in and custom roles, copies permissions from a base role, and saves only the actions and scopes the registry allows. The user page assigns any active role and can filter by role. Sidebar and route guards use the signed-in user’s grants. Direct API calls use the same grants.

The sequential API suite on `crm_test` passed 37 tests with no failures. API, worker, and web typechecks passed. The web production build passed. Browser checks used a temporary API on port 5010 against `crm_test` and Vite on port 5176. An administrator created a custom view role, assigned it, and the signed-in user saw only Dashboard and Accounts. Opening quotations redirected to the dashboard. The quotations API returned 403. After the account view permission was removed, the same session received 403 for accounts and 200 for the current user, and Accounts left the sidebar. The role showed one assigned user. Dark theme and a narrow layout were checked. That user was then moved off the role and deactivated, and the role was deactivated. No sample role was inserted into `crm_dev`. The temporary servers were stopped.

## 2026-11-20 — Local crm_dev reset and synthetic data

Only local `crm_dev` on `localhost:5433` was changed. The server is the local Docker container `crm-postgres`. `crm_test` was not reset or seeded. Nothing was deployed.

Backup before the reset: `backups/crm_dev-20261120-g3.dump` (263,690 bytes, PostgreSQL custom format). Restore with `docker cp` into `crm-postgres` and `pg_restore -U postgres -d crm_dev --clean --if-exists`. Do not point that restore at another database.

`crm_dev` had four roles, not five. Their ids were kept: Admin `e207363c-d3f1-4713-a926-b6f1e0e20112`, Sales Executive `7321f065-c5b4-41ad-8358-82d29bdb3833`, Sales Manager `b185a774-48cc-48cf-b212-3718e0c596fb`, Service Executive `bd2260ab-63b7-4514-ba63-edc9e410a2d1`. All stayed system roles and active. Permission grants stayed 182. Users stayed 28, with the same role assignments and password hashes. Teams stayed. Migrations stayed at 25. Audit history stayed. The reset appended `business.reset`, and the seed appended `business.seed`.

The reset removed business rows only, in foreign-key order, inside a transaction. It did not drop tables or disable the audit trigger. The explicit commands are `pnpm --filter @apps/api reset:dev -- --backup <dump>` and `pnpm --filter @apps/api seed:synthetic`. Neither runs at startup. A second seed finds the same 18 accounts and inserts nothing.

The synthetic set is 18 fictional accounts, 37 contacts, 10 projects, 18 enquiries, 9 opportunities, 10 quotations, 22 tasks, 28 activities, 8 visits, 7 complaints, 6 product interests, 4 competitor notes, and 3 mock documents with no storage key. The seed itself wrote 7 notifications. The already-running local API then added task and complaint SLA reminders, so the notification table later held 25. Admin API totals match the database. The activity list also includes the 4 completed visits, so that list total is 32. Sales Executive sees 14 owned accounts. Sales Manager sees the Development Sales team. Service Executive sees the 7 complaint-linked accounts and cannot open enquiries. No login users were created.

## 2026-11-20 — Product audit and roadmap

Inspection only. No application code, migrations, database commands, or deploys.

Wrote `CRM_COMPLETE_PRODUCT_SPECIFICATION_AND_ROADMAP.md` and `CRM_PHASE_IMPLEMENTATION_TRACKER.md`. The app is still one organization: React, Vite, Express, PostgreSQL, Worker adapter, migrations `001`–`025`, four locked built-in roles plus custom roles. Finance, inventory, procurement, AMC, automation rules, messaging connectors, the customer portal, and tenants are absent. Document storage is still mock. Next implementation is Phase 0 after owner approval. Phase 1 does not start automatically.

## 2026-11-20 — Phase 0 team scope, registry, and pagination

No new migration. Migrations 001–025 were not edited. Nothing was deployed. No `crm_dev` user, role, grant, password, or business row was edited by the change.

Team listing no longer branches on role code. `GET /api/teams` uses the stored `teams.view` scope. ALL returns every team. TEAM returns the actor’s team, teams they manage, and teams they belong to. OWN returns the actor’s team and memberships only. Any other scope, including NONE, returns no rows; `authorize()` still rejects NONE before the controller. The registry now allows ALL, TEAM, OWN, and NONE for `teams.view`. `teams.manage` stays ALL and NONE. LINKED and ASSIGNED are rejected.

Visits, products, product interests, and competitor notes use the shared page window. Default size is 25 and the maximum is 100. Invalid page values become page 1 and size 25. Totals are counted after scope and filters. Ordering includes the row id. Product interest and competitor responses keep their summary fields and add `pagination`. The quotation product picker walks pages so products past the first page remain selectable.

The sequential API suite on `crm_test` passed 38 tests with no failures. API, worker, and web typechecks passed. The web production build passed. Browser checks on local `crm_dev` covered the admin team list, the four paginated screens, the custom-role scope options ALL, TEAM, and OWN, light and dark theme, and the narrow navigation drawer. The new role was discarded and was not saved. While the local API was running for that check, the existing reminder scheduler added five notifications (25 to 30). Those rows were not deleted. The API and Vite processes were then stopped. Phase 1 was not started.

## 2026-11-20 — Phase 1 planning

Planning only. No application code, migrations, database writes, seeds, or deploys.

Wrote `CRM_PHASE_1_IMPLEMENTATION_PLAN.md` and `CRM_PHASE_1_TEST_MATRIX.md`. The tracker records Phase 0 as accepted locally and Phase 1 as not started. The account page already shows contacts, projects, enquiries, activities, and documents, each from a first page only. Conversion is transactional and keeps the enquiry, but only the first open enquiry follow-up is moved. Winning an opportunity does not change account lifecycle. “Mark sent” sets quotation status and does not deliver a message. Product update is absent. `products.is_active` already exists. No Phase 1 migration is proposed. Implementation waits for owner approval.

## 2026-11-22 — Acceptance database organization currency

The first API run on `crm_accept_phase1` was 43 tests, 40 passed and 3 failed. Management reports, notifications, and opportunity closure returned HTTP 409 because that database had no organization currency when those files ran. `organization_profile` allows one row. Currency is `VARCHAR(3)` matching `^[A-Z]{3}$`, and the application accepts only an ISO currency from `Intl.supportedValuesOf('currency')`.

`apps/api/src/db/ensureAcceptOrganization.ts` now runs after the database guard and before the API suite. It reads `TEST_DATABASE_URL` from `apps/api/.env.accept.local`, allows only localhost or `127.0.0.1` on port 5433 and database `crm_accept_phase1`, validates the existing organization test profile through `validateOrganizationPayload`, and inserts that profile only when the table is empty. The currency is AED. It does not update an existing profile, and it does not use `crm_dev`, `crm_test`, the development seed, or production business logic. The development `.env` and the migrations were not changed.

The previous suite had already created one profile through the organization test, so this run found that row and inserted nothing. Confirmed on `crm_accept_phase1`: 1 profile, currency `AED`, country `AE`, timezone `Asia/Dubai`.

The three previously failing tests passed: 4 cases, 0 failed. The full API suite then passed 43 tests, 0 failed, 0 skipped, in 152007 ms. API `tsc --noEmit` passed. `crm_dev` and `crm_test` were not connected to. Nothing was deployed. Phase 1 is not accepted.

## 2026-11-22 — Controlled duplicate enquiry override

No new migration. Migrations `001`–`025` were not edited. Tests ran only on local `crm_accept_phase1` through `TEST_DATABASE_URL` on `localhost:5433`. Nothing was deployed.

Duplicate preview, create, and edit now use one account-wide deterministic rule: same `account_id`, same normalized `title_key`, and an open status other than `NOT_QUALIFIED`, `CONVERTED`, or `CLOSED`. Matches are ordered by `enquiry_no` then id. A preview against an account outside the caller's scope returns 404. `createEnquiry` and `editEnquiry` check matches inside their write transaction and return HTTP 409 with `data.matches` when no override reason is present. The reason must be 8–300 characters after trimming. A successful override writes `enquiry.duplicate_override` in the same transaction with the reason and matched enquiry ids. No enquiry is merged or deleted, and no unique index was added.

The enquiry form keeps the existing duplicate modal, asks for a reason, validates it inline, and reopens the modal on a server 409. It does not use browser `alert` or `confirm`. Role scopes and owner assignment rules are unchanged.

Files touched: `packages/validation/src/enquiry.schema.ts`, `apps/api/src/modules/enquiries/enquiries.repository.ts`, `apps/api/src/modules/enquiries/enquiries.service.ts`, `apps/api/src/modules/enquiries/enquiries.controller.ts`, `apps/web/src/features/enquiries/types.ts`, `apps/web/src/features/enquiries/EnquiryForm.tsx`, `apps/api/tests/enquiries.test.ts`, and Phase 1 documentation.

Verification: focused enquiry/access tests 10 passed, 0 failed. The full API suite passed 43 tests, 0 failed, on `crm_accept_phase1`. API typecheck passed. Worker build and typecheck passed. Web TypeScript check and Vite production build passed. Root `pnpm lint` failed because nested `pnpm` is not on PATH; direct ESLint commands failed because `eslint.config.js` has no TypeScript file patterns. These are pre-existing toolchain gaps. Browser checks were not run.

Known gaps: browser verification for Admin, Sales Executive, and Service Executive remains outstanding. Notifications list still lacks `totalPages`. Dashboard `LIMIT 5`, notification summary `LIMIT 10`, complaint account typeahead `LIMIT 20`, and report top-N `LIMIT 50` remain intentional fixed helpers. Document bytes remain mock, “Mark sent” does not deliver a message, and the complaint assignee list still depends on the built-in Service Executive role. Phase 1 is not accepted.

## 2026-11-25 — Quotation cents, notification paging, narrow layout

No new migration. Migrations `001`–`025` were not edited. No business row was rewritten. Nothing was deployed. Work is on branch `audit/workflow-stability` and is not committed.

Quotation lines are priced with integer cents in `apps/api/src/utils/money.ts`. `0.03 × 33.50` is `1.01`. The existing `2 × 100.00` line at 10 percent discount and 5 percent tax stays `189.00`. Header totals are the sum of those cents. `tests/money.test.ts` passed 4 tests. API and web `tsc --noEmit` passed. The web production build passed.

`GET /api/notifications` now returns `totalPages`, orders by `created_at` then `id`, and parses `page` and `pageSize` as integers. The default size stays 20. The notifications page shows a mark-read error and disables the buttons while the request runs. Detail lists wrap, master rows stack under 560px, and the bell panel is fixed inside the viewport.

The API suite was started and produced no connection log for about six minutes, then it was stopped. HTTP and browser results are BLOCKED. Audit notes are in `docs/audit`. Round-robin assignment, file bytes, and quotation email were not added.


# Swayam CRM — Phase 1 implementation plan

Date: 2026-11-20

Status: implementation in progress. The owner approved Phase 1 on 2026-11-20 and then approved continuing from the current source. The source is the authority where this plan was out of date. On 2026-11-22 the owner also approved a controlled duplicate enquiry override, replacing the earlier warning-only decision.

## Reconciliation (2026-11-20)

These behaviors are already in source. They are not fully verified until the Phase 1 tests pass:

1. Enquiry conversion transfers every open `ENQUIRY_FOLLOW_UP` task, ordered by due time then id, and writes one `follow-up.transferred` audit per task. `handoffEnquiryFollowUp` in `apps/api/src/modules/pipeline/followUp.ts`.
2. Won and lost closure cancels every open `OPPORTUNITY_FOLLOW_UP` task, stops pending and snoozed task reminders, clears `next_follow_up_at`, and stops opportunity reminders. `closeOpportunityFollowUps`, called from `changeStage`.
3. Accepting a quotation locks the opportunity row and returns 409 when another quotation on that opportunity is already accepted. `quotationTransition`.
4. `PATCH /api/products/:id` edits name, description, category, unit, tax category, default price, and `is_active`. A code change returns 409. The update does not write `quotation_lines`.
5. Duplicate enquiries are checked account-wide by normalized title and open status. Create and edit return 409 with matching ids unless an 8–300 character override reason is supplied, and the reason is audited. This was implemented on 2026-11-22 after the source reconciliation.

A second inspection of `pipeline.routes.ts` found one `productRoutes.patch('/:id', ...)` registration. There is no duplicate handler to remove.

Schema limit, not a code gap: migration `013` defines `tasks_one_open_enquiry_follow_up` and `tasks_one_open_opportunity_follow_up`. A second open follow-up on the same enquiry or opportunity cannot be inserted. The transfer and cancel loops still order by due time then id. Allowing two open follow-ups would need a new migration, which is not approved. Tests must assert the unique violation and the transfer of the one open task.

Also already in source, and still requiring the suite and a browser pass:

- `GET /api/accounts/:id/summary` and `GET /api/accounts/:id/timeline`, with account-page sections, buying roles, scoped counts, and pagers.
- The Mark Sent sentence on the quotation detail.
- Server pages for audit logs, users, and teams, and pagers for activity history, follow-ups, and documents.
- The catalogue edit and deactivate form on `ProductsPage`.

Account typeaheads that stop at the first 20 matches say the list is partial. Form pickers that load a whole related list use `collectPages`, stop at 20 pages, and show the cap error instead of dropping the rest. The quotation opportunity picker uses that walk. No migration is authorized.

This plan was written from the repository after Phase 0. It does not authorize code, migrations, seeds, or deploys. The application remains one organization: React and Vite, Express, PostgreSQL, and a Cloudflare Worker adapter. Migrations `001`–`025` are unchanged. Identity is UUID-based. The four built-in roles stay locked. Custom roles and stored permission scopes stay in force. Document bytes remain mock.

## 1. Current repository state

Working sales and service records already exist and should be reused, not copied into a second model.

| Area | What the code does now |
| --- | --- |
| Accounts | CRUD, duplicate warning, owner and team, lifecycle `PROSPECT` → `QUALIFIED` → `CUSTOMER`, deactivate to `INACTIVE`. Lists are paged. |
| Contacts | Belong to one account. `buying_role` and primary flag exist. Lists are paged. |
| Projects | Belong to one account. Created directly or when an opportunity is won. Lists are paged. |
| Enquiries | Status machine. Qualified enquiries convert. Lists are paged. Account-wide open-title duplicates block save unless an audited override reason is supplied. |
| Opportunities | Stages `QUALIFICATION` → `NEEDS_ANALYSIS` → `PROPOSAL` → `NEGOTIATION` → `WON` or `LOST`. Closed rows cannot be edited or reopened. Lists are paged. |
| Quotations | Draft edit, submit, approve or reject, mark sent, customer response, revision copy. Lines store description, quantity, rate, discount, and tax. Lists are paged. |
| Tasks and activities | Server pages. Follow-up tasks are created from enquiry and opportunity dates. Completion can store an outcome on the task. |
| Visits | Server pages after Phase 0. Completed visits appear on the activity timeline. |
| Complaints | Status machine, SLA clocks, admin closure, assignee limited to the built-in Service Executive role. Lists are paged. |
| Catalogue | Create, paged list, and `PATCH /api/products/:id`. Code changes return 409. The catalogue screen can edit and deactivate a product. |
| Documents | Metadata and a mock storage provider. Parent lists accept page and page size. |
| Dashboard and reports | Scoped counts. Recent widgets use `LIMIT 5`. Some report groupings use `LIMIT 50`. |
| Access | `authorize()` loads grants. Scopes are ALL, TEAM, OWN, ASSIGNED, LINKED, and NONE where the registry allows them. There is no tenant boundary. |

## 2. Customer 360

Account 360 is one account page that reads existing records. It does not create a parallel customer table, copy quotations, or store a second timeline.

### 2.1 Already on the account page

`apps/web/src/features/accounts/AccountDetail.tsx` shows identity, channels, address, owner, notes, contacts, projects, enquiries, an activity panel, and account documents.

The current account page also shows a scoped summary, buying role, and paged sections for opportunities, quotations, tasks, visits, and complaints. Activity history, documents, and the read-only timeline use page size 25 and `ListPager`. A missing permission omits that section. Product interests and competitor notes stay off this page, as section 2.2 says.

### 2.2 Proposed experience

Keep the current account header and lifecycle buttons. Add sections that call the existing list endpoints with `accountId`, the caller’s permission, page 1, and page size 25. Each section uses `ListPager`, an empty state, and an error state. A missing permission omits that section. A 403 from a direct call stays a 403.

| Section | Existing API | Visibility |
| --- | --- | --- |
| Summary | `GET /api/accounts/:id` | `accounts.read` at the account’s scope |
| Contacts and buying role | `GET /api/contacts?accountId=` | `contacts.read` |
| Projects | `GET /api/projects?accountId=` | `projects.read` |
| Enquiries, including converted | `GET /api/enquiries?accountId=` | `enquiries.read` |
| Opportunities and stage | `GET /api/opportunities?accountId=` | `opportunities.read` |
| Quotations and revision | `GET /api/quotations?accountId=` | `quotations.read` |
| Tasks | `GET /api/tasks?accountId=` | `tasks.read` |
| Visits | `GET /api/visits?accountId=` | `visits.read` |
| Complaints and SLA | `GET /api/complaints?accountId=` | `complaints.read` |
| Documents | `GET /api/documents?parentType=ACCOUNT&parentId=` | existing document parent check |
| Activities | existing activity list | `activities.read` |

Product interests and competitor notes stay on their own screens in this phase. Their list APIs do not take an account page filter that the account screen can rely on without a new query. Do not add those sections until that filter is confirmed in the service. No new interest or competitor columns are required.

Metrics are counts from the same scoped queries, not stored fields:

- open enquiries
- open opportunities
- open tasks
- open complaints
- quotation count visible to the caller
- timestamp of the latest visible activity or completed visit

A section the caller cannot read contributes nothing to the metrics. Do not show another user’s hidden total.

### 2.3 Timeline

Add one read-only `GET /api/accounts/:id/timeline`. It unions existing rows and does not insert a timeline table.

Each item has a time, a kind, a title, the source id, and the existing detail route. Kinds already stored in the database:

- account status and deactivation, from `audit_logs` for that account
- enquiry created, status changed, and converted
- opportunity created, stage changed, and handoff
- quotation submitted, approved, rejected, sent, responded, and revised
- task created, completed, and cancelled
- activity
- completed visit
- complaint status event
- document metadata created

Authorization:

- The account itself must pass `accounts.read`.
- Each union branch runs only when the caller holds that module’s read permission, and the branch uses that module’s `scopeClause`.
- Audit rows are included only for entities the caller can already read.
- Ordering is event time descending, then source id, so ties do not skip or repeat rows.
- Default page size 25, maximum 100, using `pageWindow`.

Empty: “No visible history for this account.” Loading: the existing skeleton. A failed section does not blank the account header.

Search on the account page filters the open section. It does not create a new global search index.

Record links go to the existing detail routes. Do not embed full editors in the account page.

### 2.4 What not to add

No invoice, payment, stock, AMC, or portal panel. No new lifecycle value. No stored buying-role list beyond the column that already exists. No copied document bytes.

## 3. Workflow findings

### 3.1 Enquiry conversion

`convertEnquiry` in `pipeline.service.ts` runs in one transaction. It locks the enquiry, rejects a second conversion with 409, and accepts only `QUALIFIED`. The enquiry row stays. Status becomes `CONVERTED`, `converted_at` and `opportunity_id` are set, and the opportunity copies account, contact, project, title, requirement, product interest, value, and currency. Audits are `enquiry.converted` and `opportunity.created`. Stage history starts at `QUALIFICATION`.

`handoffEnquiryFollowUp` stops pending and snoozed notifications whose entity is that enquiry. It transfers every open `ENQUIRY_FOLLOW_UP` task, ordered by due time then id, keeps the enquiry id, and writes `follow-up.transferred` once per task. If there is no open task but a next follow-up date exists, it creates one opportunity task. A waived enquiry with no date creates none.

`createOpportunity` uses the same handoff when it converts a qualified enquiry. Enquiry activities stay on the enquiry. Tests must still prove two open follow-ups, a repeated conversion, and snoozed reminders. Do not rewrite the handoff unless a test fails.

### 3.2 Account lifecycle

Winning an opportunity does not change `accounts.lifecycle_status`. The allowed manual path is `PROSPECT` → `QUALIFIED` → `CUSTOMER`. `CUSTOMER` has no next step. Deactivate sets `INACTIVE` and `is_active = false`. New opportunities and projects are rejected on an inactive account. A win that only links an existing active project does not re-check the account flag. A win that creates a project does.

The lifecycle update is a separate request. It cannot roll back a win, and a win cannot roll back a lifecycle change.

Recommended rule, and the only lifecycle behavior Phase 1 should implement unless the owner writes a different decision:

- Do not promote the account inside the win transaction.
- After a successful win, show “Mark qualified” or “Mark customer” only when that label is the next allowed status.
- Do not skip `PROSPECT` straight to `CUSTOMER`.
- Do not reactivate an inactive account because an opportunity was won.
- Leave an account that is already `CUSTOMER` unchanged.

Automatic promotion is an owner decision. It is not part of the default slices. If it is approved later, it still must not undo the won opportunity when the account update fails.

### 3.3 Opportunities

Stage changes are forward-only, and `LOST` is available before `NEGOTIATION`. `WON` and `LOST` require a closure note of at least 8 characters. `LOST` requires an active loss reason and may store a competitor name. `WON` rejects a competitor name. `WON` requires one accepted quotation or an exception reason of at least 8 characters. The caller may link an active project on the same account or create one. A duplicate active project name on that account returns 409. The opportunity owner is not replaced by the project owner. A handoff notification is sent when the project owner is someone else. Stage events and `opportunity.stage_changed` are written.

`changeStage` already calls `closeOpportunityFollowUps` for won and lost rows. That cancels every open opportunity follow-up, writes `task.cancelled`, stops pending and snoozed task reminders, clears `next_follow_up_at`, and stops opportunity reminders. Tests must still cover more than one open follow-up and a repeated close. Do not rewrite this path unless a test fails.

Accepting a quotation already locks the opportunity and rejects a second accepted quotation with 409. There is still no partial unique index. Do not add one unless a concurrent test shows the lock is insufficient. A won opportunity does not create a delivery task. Do not add one in Phase 1.

### 3.4 Quotations

Drafts are editable. Any other status returns 409 and tells the caller to revise. Submit notifies users who hold `quotations.approve` at ALL, or at TEAM on the quotation’s team. The owner cannot approve their own quotation. Rejection requires remarks. Approve and reject write `quotation_decisions` and an in-app notification.

`sendQuotation` changes `APPROVED` to `SENT`, sets `sent_at`, and writes `quotation.sent`. The button label is “Mark sent”. It does not email, message, or store a delivery receipt. A separate PDF download builds a text PDF in the API response. Treat “sent” as an internal status, not proof of delivery.

Revision copies the quotation and its lines into a new draft row with `previous_quotation_id` and the next revision number. Line amounts are stored on `quotation_lines`. Later catalogue edits must not update those rows.

Customer response is `SENT` → `ACCEPTED`, `DECLINED`, or `EXPIRED`. No customer login performs that step.

### 3.5 Tasks, reminders, and notifications

The scheduler stops reminders for inactive users, inactive accounts, completed or cancelled tasks, reassigned tasks, and closed or waived enquiries and opportunities. Task completion and reassignment already have tests from earlier phases. Snooze keeps the same task. Dedup keys change when the due time changes.

`handoffEnquiryFollowUp` and `closeOpportunityFollowUps` already do the transfer, cancellation, and reminder stops inside the conversion and closure transactions. A snoozed reminder whose entity is the enquiry is stopped on conversion. A snoozed reminder whose entity is the follow-up task stays with that task, because the task remains open after it moves to the opportunity, and closure stops it. The scheduler still refuses a new due reminder for a converted, closed, not-qualified, won, or lost parent.

The scheduler still runs inside the API process. The Worker cron remains undeployed. Phase 1 does not deploy it.

### 3.6 Pagination still incomplete

Server pages already exist for accounts, contacts, projects, enquiries, opportunities, quotations, tasks, activities, complaints, visits, products, interests, and competitor notes.

Server pages already cover the account sections, activity history, follow-ups, documents, audit logs, users, and teams.

| Surface | Current behavior |
| --- | --- |
| Account sections, activity history, follow-ups, documents | Page size 25 with `ListPager` |
| Audit, users, teams | `pageWindow` and a pager |
| Enquiry and project contacts and projects | `collectPages`, up to 20 pages |
| Visit and task related records | `collectPages`, up to 20 pages |
| Complaint account links | Walks pages of 100, capped at 20 |
| Quotation products | Walks active products, page size 100, capped at 20, and shows the cap error |
| Quotation opportunities | Same walk and cap error |
| Account search typeahead | First page of 20, with a note that the list is partial |
| Dashboard recent rows | `LIMIT 5`, acceptable as a preview |
| Report groupings | `LIMIT 50`, acceptable as a top-N chart |

Phase 1 does not change dashboard or report top-N limits. A picker that hits the 20-page cap must show an error instead of dropping the rest of the rows silently.

### 3.7 Product catalogue

`POST /api/products` creates a product and writes `product.created`. `PATCH /api/products/:id` updates the catalogue row, rejects a code change, and does not update `quotation_lines`. `products.is_active` already exists. New quotation pricing already rejects an inactive product. The catalogue screen edits and deactivates through that route. The patch route is registered once.

## 4. Slices

Implement in this order. Each slice is releasable on its own. Do not rewrite a workflow that already matches this plan.

### Phase 1A — Customer 360

1. Objective. Show the account and the related records the caller is allowed to see, with counts and a paged timeline.
2. Existing. Account detail sections listed in section 2.1. List endpoints already accept `accountId` and return `pagination`.
3. Missing. Nothing in source. The sections, buying role, counts, pagers, and timeline route are present. Verification is the API suite and the browser pass.
4. Files. `apps/web/src/features/accounts/AccountDetail.tsx`. A small account-timeline module under `apps/api/src/modules/accounts/`. `apps/api/src/modules/accounts/accounts.routes.ts`. Reuse `ActivityHistory` only after it can page, or replace that block with the timeline. `apps/web/src/features/pipeline/ListPager.tsx` is reused, not rewritten.
5. Database. None. Read-only SQL.
6. API. `GET /api/accounts/:id/timeline` and `GET /api/accounts/:id/summary` for the six counts. Both require `accounts.read` and then apply each child scope. No existing list response changes shape.
7. UI. Sections, empty and loading states, links, pager. Current visual language stays.
8. Permissions. Child sections follow the child permission. Service Executive without `enquiries.read` does not see enquiries or enquiry timeline rows.
9. Audit. Timeline reads audit rows. It does not write a new audit action for viewing.
10. Dependencies. Phase 0 pagination contract.
11. Tests. Scoped summary counts. Hidden child is absent. Empty account. Page past the end. Direct call without `accounts.read` is 403.
12. Acceptance. No new business rows. Opening an account does not insert notifications. Out-of-scope children are absent, not zeroed into a misleading total.
13. Rollback. Remove the two routes and the extra sections. Existing account reads stay.

### Phase 1B — Enquiry conversion and follow-up handoff

1. Objective. One conversion leaves one opportunity, preserves the enquiry, and leaves no open enquiry follow-up behind.
2. Existing. Transaction, 409 on repeat, history retained, every open follow-up transferred in due-time and id order.
3. Missing. The cases are in `apps/api/tests/phase-1.test.ts`. A second open follow-up is a unique violation, not a second transfer. Do not rewrite the handoff unless that test fails.
4. Files. `apps/api/src/modules/pipeline/followUp.ts`, `pipeline.service.ts`, and the enquiry conversion tests.
5. Database. None. Updates existing task, notification, and audit rows for the enquiry being converted.
6. API. Same `POST` conversion route and same success body. Additional audit metadata lists every transferred task id.
7. UI. Enquiry detail already shows conversion. Show the opportunity link that is already stored. No new screen.
8. Permissions. Still requires `enquiries.write` and `opportunities.write` through the current route guards.
9. Audit. One `follow-up.transferred` or `follow-up.cancelled` per task, inside the conversion transaction.
10. Dependencies. None beyond the current conversion transaction.
11. Tests. Qualified conversion. Repeat is 409. Two open follow-ups both move or the extra is cancelled with a reason. Waived enquiry creates no task. Pending enquiry reminder is stopped. Activities remain on the enquiry id.
12. Acceptance. Enquiry row count for that conversion stays one. No second opportunity. No open `ENQUIRY_FOLLOW_UP` remains on a converted enquiry.
13. Rollback. Revert the handoff function. Do not delete converted opportunities created before the rollback.

### Phase 1C — Opportunity closure

1. Objective. Won and lost opportunities finish their commercial record without leaving an open follow-up, and without silently changing the account lifecycle.
2. Existing. Stage machine, closure note, loss reason, accepted quotation or exception, project link or create, handoff notification, audit and stage history.
3. Missing. The cases are in `apps/api/tests/phase-1.test.ts`. The close and accept guards stay as they are unless a test fails. Lifecycle stays a separate account button.
4. Files. `pipeline.service.ts` `changeStage` and `respondQuotation`. `apps/web/src/features/pipeline/SalesScreens.tsx` win panel. `accounts.service.ts` is not changed for automatic promotion.
5. Database. None for the default rule. No lifecycle column change.
6. API. Stage route keeps its body. Closing cancels open `OPPORTUNITY_FOLLOW_UP` tasks and stops their pending reminders. A second accept on the same opportunity returns 409.
7. UI. After win, if the next lifecycle status is allowed, show the existing “Mark qualified” or “Mark customer” action. The win itself does not call it.
8. Permissions. Stage change stays `opportunities.write`. Project create stays `projects.write`. Lifecycle button stays `accounts.write`.
9. Audit. Existing `opportunity.stage_changed`. Add `task.cancelled` for each follow-up closed by the win or loss. Do not write `account.status_changed` from the win.
10. Dependencies. 1B so conversion and closure share one follow-up helper.
11. Tests. Illegal stage is 400. Won without quotation or exception is 400. Lost without reason is 400. Closed opportunity cannot be edited. Inactive account cannot receive a new project. Second accept is 409. Account lifecycle is unchanged after win. Follow-up task is cancelled.
12. Acceptance. Won and lost rows match the current closure fields. Account status bytes are unchanged unless the user presses the separate lifecycle button.
13. Rollback. Revert `changeStage`. Opportunities already closed stay closed.

Owner decision, excluded from this slice: automatic `CUSTOMER` promotion.

### Phase 1D — Quotation workflow

1. Objective. Keep revision immutability and make “sent” mean a status change only.
2. Existing. Draft edit, approval, mark sent, response, revision copy, stored line amounts, text PDF.
3. Missing. The Mark Sent sentence is on the quotation detail. The second-accept guard is in `quotationTransition`. Email was never implemented. The suite still has to pass.
4. Files. `SalesScreens.tsx` quotation detail. `pipeline.service.ts` only for the single-accepted guard if 1C has not already added it.
5. Database. None.
6. API. No new send channel. `quotation.sent` remains the audit action.
7. UI. Keep “Mark sent”. Add one sentence: marking sent does not email the customer. Keep the PDF download beside it.
8. Permissions. Write to mark sent. Approve to decide. Own quotation cannot be approved.
9. Audit. Unchanged actions.
10. Dependencies. 1C if the accept guard is shared.
11. Tests. Non-draft edit is 409. Revision does not change the previous line amounts. Mark sent does not create an email row or external call. Self-approval is 403. A caller outside scope receives 404 or 403 as the current scope helper already does.
12. Acceptance. Historical `quotation_lines` for a non-draft id are unchanged after a catalogue edit in 1F.
13. Rollback. Revert the label and the accept guard. Sent rows stay sent.

Email, WhatsApp, and a delivered-at timestamp are excluded. They need a provider decision and are not a status rename.

### Phase 1E — Reminder consistency

1. Objective. Closed and converted parents do not leave a live reminder.
2. Existing. Scheduler stop rules, snooze, reassignment, task completion, inactive account stop.
3. Missing. The reminder cases are in `apps/api/tests/phase-1.test.ts`. The conversion and close helpers already stop reminders inside the same transaction. Do not add a second helper unless a test shows a reminder still pending.
4. Files. `followUp.ts`, `reminders.ts`, `pipeline.service.ts`.
5. Database. None. Updates `notifications.reminder_status` and task status for the record under test.
6. API. No new public route.
7. UI. None beyond the status the task list already shows.
8. Permissions. Unchanged.
9. Audit. Cancellation and transfer actions from 1B and 1C.
10. Dependencies. 1B and 1C.
11. Tests. Snoozed enquiry reminder stops on conversion. Won and lost stop the opportunity task reminder. Reassignment still moves the recipient. Two scheduler passes do not insert a second dedupe key. Inactive account stops task reminders.
12. Acceptance. No new reminder kind. Worker cron stays undeployed.
13. Rollback. Revert the helper. Do not delete historical notifications.

### Phase 1F — Remaining pagination and catalogue edit

1. Objective. Remove silent first-page truncation and allow a product to be edited or deactivated without touching quotation history.
2. Existing. Shared `pageWindow`. Product create and paged list. `is_active`.
3. Missing. Nothing further in source. Catalogue edit and deactivate, the list pagers, and the picker walks are present. `PATCH /api/products/:id` is registered once. A picker that passes 20 pages shows the cap error.
4. Files. `pipeline.routes.ts`, `pipeline.service.ts`, `pipeline.controller.ts`, product validation in `packages/validation`. `AccountDetail.tsx` if 1A has not already paged its sections. `ActivityHistory.tsx`, `DocumentsPanel.tsx`, `AuditLogPage.tsx`, `audit.repository.ts`, user and team list handlers, enquiry and project forms, `FieldPages.tsx`, complaint account link query.
5. Database. None. `products.is_active` is already present.
6. API. `PATCH /api/products/:id` with name, description, category, unit, tax category, default price, and `isActive`. Code stays immutable if it is referenced by lines; reject a code change with 409 when any `quotation_lines.product_id` points at it, otherwise allow a code change only when no line references it. Prefer keeping the code immutable in all cases to avoid a lookup surprise. Recommendation: code is immutable. Audit `product.updated`.
7. UI. Edit form on the catalogue screen. Deactivate confirms and keeps the row visible under “Active and inactive”. Pagers on the lists above. Pickers request the next page until `total` is covered, with the same 20-page safety cap the product picker uses, and show an error if the cap is hit.
8. Permissions. `products.write` at organization scope. A service role without that grant receives 403.
9. Audit. `product.updated`. List reads are not audited.
10. Dependencies. 1A for the account sections. Catalogue edit can ship before 1A.
11. Tests. Update changes the catalogue row and not a non-draft quotation line. Deactivated product disappears from `active=true` and remains in history. Invalid page parameters follow `pageWindow`. Audit, users, and teams return `total`. A form picker includes a record past the first page.
12. Acceptance. No product row deleted. No quotation line updated by a product edit.
13. Rollback. Remove `PATCH`. Edited product rows remain. Pagers can be reverted independently.

### Phase 1G — Regression

1. Objective. Prove the four built-in roles, a custom role, and the main workflow still behave after 1A–1F.
2. Existing. Sequential API suite, currently 38 tests.
3. Missing. The new cases in `CRM_PHASE_1_TEST_MATRIX.md`, plus one browser pass.
4. Files. New `apps/api/tests/phase-1.test.ts` and the existing suite. No production code unless a test finds a defect.
5. Database. Test fixtures on `crm_test` only. No reset of `crm_dev`.
6. API. No contract change in this slice.
7. UI. Browser pass only.
8. Permissions. Exercised, not widened.
9. Audit. Assert the actions named in the earlier slices.
10. Dependencies. 1A through 1F.
11. Tests. The matrix. Run `corepack pnpm --filter @apps/api test` with concurrency 1.
12. Acceptance. Suite green. Typechecks and web build green. `crm_dev` user, role, grant, and business signatures unchanged except rows the browser did not create. No deploy.
13. Rollback. Not a data migration. Revert the phase branch.

## 5. Database

No migration is required for the default plan.

`products.is_active`, quotation line snapshots, enquiry `opportunity_id`, account `lifecycle_status`, and task status already exist.

A partial unique index on one accepted quotation per opportunity is optional and is not approved. If implementation finds the row lock insufficient, stop and explain the migration before adding it.

Do not edit migrations `001`–`025`. Do not reset, reseed, or update `crm_dev` or `crm_test` as part of planning.

## 6. Security

- Every new read checks the account scope and then the child scope on the server.
- The browser does not choose a scope or a tenant.
- NONE still fails in `authorize()` before the controller.
- Custom roles use stored grants. Do not special-case the four built-in role codes in the new timeline.
- Service complaint assignment still looks up the built-in `SERVICE_EXECUTIVE` code. Phase 1 does not replace that with a permission. Call that out as a later access-model decision so a custom service role is not silently treated as a service assignee.
- There is no tenant id. A user who holds ALL can read every row in this database. Do not describe that as tenant isolation.
- Timeline SQL must parameterize every caller value. Dynamic table names are limited to a fixed server-side list.
- Product edit must not run an update against `quotation_lines`.

## 7. Excluded from Phase 1

- Finance, inventory, procurement, AMC, automation rules, messaging connectors, customer portal, and multi-tenancy.
- Email or WhatsApp delivery of quotations, and any claim that “sent” means delivered.
- R2 document bytes and Cloudflare deploy.
- Worker cron deployment.
- Password-reset delivery.
- Automatic account promotion to `CUSTOMER`.
- A stored timeline or customer-360 table.
- New business modules and new permission codes.
- Rewriting the Express, React, or Worker structure.

## 8. Owner decisions to make before implementation

1. Confirm the lifecycle rule in section 3.2. The plan implements confirmation only.
2. Confirm that quotation email stays out of Phase 1.
3. Confirm the duplicate enquiry rule. The owner changed this from warning-only on 2026-11-22.
4. Confirm that a custom role is still not a complaint assignee. The assignee query checks the built-in service role code.

The owner confirmed on 2026-11-20 that lifecycle stays manual, quotation email stays out, and complaint assignment stays limited to the built-in Service Executive role. On 2026-11-22 the owner chose the controlled override rule: same-account open-title matches block create and edit unless a reason of 8–300 trimmed characters is supplied and audited. Slice 1C uses the confirmation rule above. Slice 1D does not send email.

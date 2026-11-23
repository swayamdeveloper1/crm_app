# CRM Phase G – Business Process Audit

Audit date: 2026-11-20  
Method: source, migration, route, and existing-test inspection. No application code, schema, configuration, or business data was changed. The automated suite was not re-executed in this audit. The last recorded sequential run, from Phase F.1, was 35 passed and 0 failed on `crm_test`. That result is historical, not a fresh verification.

Status words used below:

- COMPLETE – implemented, and the behavior is visible in code plus an existing test or a previously recorded check.
- PARTIAL – implemented, with a material gap.
- MISSING – not present in the schema, API, or UI.
- NOT VERIFIED – the code exists, but this audit did not re-execute it.

---

## A. Executive summary

The CRM covers a real sales and service loop: account and contact, enquiry, opportunity, quotation, won/lost closure with a project link, tasks and follow-ups, visits, complaints with SLA, scoped reports, in-app reminders, and mock document metadata. Authorization is enforced in the API by role scope, not only by hiding buttons. Four roles exist and were not expanded.

It is not a finished customer-lifecycle system. A won deal does not make the account a customer. Converting an enquiry copies the follow-up date onto the opportunity but does not create the opportunity follow-up task, so the old enquiry task can keep reminding. Several operational lists still stop at 100 rows. Documents are metadata only. There is no quota, invoice, inventory, customer portal, outbound email, or private file store. The worker cron exists in configuration and has not been deployed. Backup and external monitoring were not found in the repository.

### Completed workflows

- Identity, teams, organization profile, and append-only audit.
- Accounts, contacts, and projects, with duplicate checks and lifecycle rules.
- Enquiry capture, qualification, close, and conversion into an opportunity.
- Opportunity stages, won and lost closure, and project link or create.
- Quotation draft, submit, approve, send, accept, revise, and PDF.
- Tasks, follow-ups, activities, and visits, with scoped timelines.
- Complaint registration, assignment, waiting pause, SLA notices, and admin closure.
- Dashboard and sales/service reports inside the caller’s record scope.
- Development-only document metadata.

### Missing workflows

- Automatic account promotion when a deal is won.
- A single follow-up handoff when an enquiry becomes an opportunity.
- Sales targets or quota attainment.
- Invoicing, collections, and inventory.
- Real private document storage and download.
- Customer-facing confirmation of a complaint or a quotation.
- Deployed scheduled reminders outside the local API process.
- A documented backup and restore procedure.

### Critical risks

None of the findings block local use of the current sales and service screens. The highest production risks are mock document storage, reminders that run only while the local API process is up, and the enquiry-conversion follow-up split. Those are recorded in section F.

---

## B. Module-by-module assessment

### Identity, users, and teams

Status: COMPLETE

Existing functionality. Login, logout, token version, password change, four roles, single-level teams, one manager, one team per user. Public registration is removed.

Evidence. `apps/api/migrations/002_crm_identity.sql`, `003_team_view_own_scope.sql`, `apps/api/src/modules/auth`, `apps/api/tests/auth.test.ts`, `identity.test.ts`, `accessControl.test.ts`.

Missing. No extra roles, no multi-level teams, no delegated administration beyond Admin.

Business impact. The permission model is understandable and already enforced.

Recommended action. Leave the role matrix unchanged unless a later approved phase says otherwise.

### Organization profile

Status: COMPLETE

Existing functionality. One organization profile: legal name, address, tax identifier, currency, timezone, contact details. Currency and timezone are read by quotations, reports, and reminders. Logo upload is not available.

Evidence. `apps/api/migrations/006_organization_profile.sql`, `apps/api/tests/organization.test.ts`.

Missing. Multi-currency and a business-hours calendar.

Business impact. Reports and “due today” use Asia/Dubai when that is the stored timezone. There is no second currency.

Recommended action. None until a second currency or a business calendar is approved.

### Accounts

Status: PARTIAL

Existing functionality. Create and edit, owner and team, duplicate detection with an override reason, channels, lifecycle `PROSPECT → QUALIFIED → CUSTOMER`, and deactivation to `INACTIVE`. Inactive accounts cannot take new enquiries or opportunities. Service executives can read a linked account and cannot write or deactivate it.

Evidence. `apps/api/migrations/007_accounts.sql`, `019_account_channels.sql`, `020_account_channel_names.sql`, `apps/api/src/modules/accounts/accounts.service.ts` (`NEXT_STATUS`), `apps/api/tests/accounts.test.ts`, `linked-access.test.ts`.

Missing. Winning an opportunity does not move the account to `CUSTOMER`. There is no automatic rule from enquiry qualification to account `QUALIFIED`.

Business impact. “Customer” is a manual status. Pipeline reports and account lifecycle can disagree.

Recommended action. Decide whether a win, or an accepted quotation, should set the account to `CUSTOMER`. Do not invent that rule without approval.

### Contacts

Status: PARTIAL

Existing functionality. Create, edit, primary contact per active account, deactivation, duplicate check on email, mobile, and WhatsApp, activity timeline, mock documents. A contact must belong to an account.

Evidence. `apps/api/migrations/008_contacts.sql`, `apps/api/src/modules/contacts`, `apps/api/tests/contacts.test.ts`. Update SQL sets `account_id`. Related tables use composite `(account_id, contact_id)` foreign keys in migrations 010, 012, 013, 016, and 018.

Missing. There is no dedicated “move contact” workflow. Changing `account_id` on a contact that already has enquiries, tasks, activities, or visits is expected to fail those composite keys. This audit did not execute that move.

Business impact. Staff can attempt a move that the database rejects, with a generic database error rather than a business message. NOT VERIFIED in a test.

Recommended action. Either block account changes once related rows exist, or move the contact and its dependent rows in one transaction. Do not leave it to a database error.

### Projects

Status: PARTIAL

Existing functionality. Create and edit under an account, status `PLANNED`, `ACTIVE`, `ON_HOLD`, `COMPLETED`, `CANCELLED`, owner, optional site fields, activity timeline, mock documents. Service read is `LINKED` and only when a complaint, visit, or task points at that project. A sibling project on a linked account stays hidden.

Evidence. `apps/api/migrations/009_projects.sql`, `apps/api/src/modules/projects`, `apps/api/tests/projects.test.ts`, `linked-access.test.ts`.

Missing. No project plan, milestones, budget, or handover checklist. Start and end dates exist as fields. They are not required by a won-deal handover.

Business impact. The project record is an engagement shell, not a delivery plan. That matches the current product boundary.

Recommended action. Do not build a project-management module unless a later phase approves it. A short handover note is the smaller gap. See workflow 5.

### Enquiries

Status: PARTIAL

Existing functionality. Create requires an account, source, category, and either a next follow-up or a waiver of at least 8 characters. Owner assignment follows scope. Status path:

- `NEW` → `ASSIGNED`, `CONTACTED`, `NOT_QUALIFIED`, `CLOSED`
- `ASSIGNED` → `CONTACTED`, `NOT_QUALIFIED`, `CLOSED`
- `CONTACTED` → `QUALIFIED`, `NOT_QUALIFIED`, `CLOSED`
- `QUALIFIED` → `CLOSED`
- `NOT_QUALIFIED` and `CLOSED` are terminal
- `CONVERTED` is set only by conversion, not by the status endpoint

Not-qualified and closed require an active close reason. The same account can hold many enquiries. An enquiry cannot be saved without an account. Reassignment is an update of the owner and is notified. Calls, meetings, and visits can be logged against the enquiry. Conversion requires `QUALIFIED` and no existing opportunity. Activities remain on the enquiry. The new opportunity copies account, contact, project, value, and the next follow-up fields.

Evidence. `packages/validation/src/enquiry.schema.ts`, `apps/api/src/modules/enquiries/enquiries.service.ts`, `apps/api/migrations/010_enquiries.sql`, `apps/api/tests/enquiries.test.ts`, `pipeline.test.ts`. Routes: `POST /api/enquiries`, `POST /api/enquiries/duplicates`, `PATCH /api/enquiries/:id/status`, `POST /api/opportunities/from-enquiry/:id`.

Missing or incomplete.

- Duplicate detection is a preview (`title_key` on the same account). Create does not reject a matching title.
- There is no `enquiry_events` table. Status history is the audit log plus current fields, not a timeline on the enquiry itself.
- `convertEnquiry` does not call `syncFollowUp`. The opportunity stores `next_follow_up_at` but does not get an `OPPORTUNITY_FOLLOW_UP` task. The open enquiry follow-up task is not completed or cancelled.

Business impact. Duplicate enquiries can be saved. After conversion, the old task can still remind, and the opportunity can also remind from its date because no opportunity follow-up task exists to suppress that path.

Recommended action. On conversion, finish or move the open enquiry follow-up and create the opportunity follow-up in the same transaction. Keep duplicate blocking as a product choice: warn, or reject unless an override reason is given.

### Opportunities

Status: COMPLETE for the approved won/lost rules. PARTIAL as a full commercial file.

Existing functionality. Create on an active in-scope account. Optional contact and project must share that account. Owner and team come from the assignee rules. Expected value uses the organization currency. Stage order is Qualification, Needs analysis, Proposal, Negotiation. Lost is allowed from any open stage with an active loss reason and a closure note of 8–500 characters. Competitor text is stored only on a loss. Won is allowed only from Negotiation, with an accepted quotation or an exception of at least 8 characters. A closed opportunity cannot be reopened. Expected value stays on the opportunity. The accepted quotation total is displayed beside it and is not copied onto the opportunity. Stage changes are written to `opportunity_stage_events` and the audit log. Follow-ups use one open `OPPORTUNITY_FOLLOW_UP` task. Won and lost stop new opportunity follow-up reminders because reminders require status `OPEN`.

Evidence. `apps/api/migrations/012_opportunities.sql`, `022_opportunity_closure.sql`, `apps/api/src/modules/pipeline/pipeline.service.ts` (`changeStage`, `createOpportunity`), `apps/api/tests/opportunity-closure.test.ts`, `pipeline.test.ts`.

Missing. No separate “final value”. No quota. Competitor observations are a separate module, not a required field on every open opportunity.

Business impact. The approved closure rules are in place. Forecast value is expected value, not quotation value. That is intentional and labeled in the report UI.

Recommended action. Do not change won/lost rules. Fix the conversion follow-up gap in the enquiry module.

### Quotations

Status: PARTIAL

Existing functionality. A quotation belongs to an opportunity and must use that opportunity’s account. Lines store description, quantity, rate, discount percent, tax rate, and line totals. Tax rate is taken from the product’s tax category at save time. The submitted rate is the line rate, not a forced catalogue price. Changing the catalogue later does not rewrite saved lines. Revisions copy the previous quotation and point `previous_quotation_id` at it. Path: draft, submit, approve or reject, send, customer response accepted or rejected. The creator or owner cannot approve their own quotation. Sales managers can approve inside the team and cannot write quotations. Service executives cannot read or write quotations. A lost opportunity cannot be quoted. PDF generation exists. Won can use the accepted quotation.

Evidence. `apps/api/migrations/014_quotations.sql`, `priceLines` and `decideQuotation` in `pipeline.service.ts`, `quotationPdf`, `apps/api/tests/pipeline.test.ts`, `opportunity-closure.test.ts`.

Missing. The quotation list is `LIMIT 100` with no page metadata. There is no credit check, margin floor, or multi-level approval beyond the single manager-or-admin decision. “Sent” is a status, not an email. The line stores a description, not a frozen product name and SKU as separate columns.

Business impact. Commercial numbers on a saved quotation stay put. A large quotation register will silently omit rows after 100. Approval control is real, and it is only one step.

Recommended action. Paginate quotations the same way tasks are paginated. Leave the pricing formula unchanged.

### Tasks, follow-ups, activities, and visits

Status: COMPLETE for the current task model. PARTIAL for long histories.

Existing functionality. Tasks have title, description, priority, assignee, owner, team, due date, account, and optional contact, project, enquiry, opportunity, and complaint. Statuses are `OPEN`, `IN_PROGRESS`, `COMPLETED`, and `CANCELLED`, with the existing transitions. The list is paged: default 25, maximum 100, with total and total pages inside the caller’s scope. Reassignment stops the previous assignee’s pending or snoozed reminder and allows the next reminder for the new assignee. Completion and cancellation stop further reminders. An outcome typed at completion is stored on the task. It does not insert a second activity. Enquiry and opportunity follow-ups are tasks, one open task per parent. Activity types are Call, Email, Meeting, Visit, Demo, Note, and Other. Completed visits appear on the timeline as the same visit row. Visit completion does not win an enquiry or opportunity.

Evidence. `apps/api/migrations/013_activities_tasks.sql`, `018_visits_interest_competitors.sql`, `listTasks`, `changeTaskStatus`, `remindTasks` in `reminders.ts`, `apps/api/tests/phase-f.test.ts`, `phase-f1.test.ts`, `field.test.ts`, `notifications.test.ts`. UI: `apps/web/src/features/pipeline/SalesScreens.tsx`, `ActivityHistory.tsx`, visit pages under `features/field`.

Missing. Activity, visit, opportunity, and complaint lists still use a hard limit of 100 or 200. There is no separate Follow-up activity type. Task search is title only.

Business impact. The task register can be paged. A long activity timeline can drop older rows. That is a display limit, not a second copy of a visit.

Recommended action. Page activities and visits when those lists grow. Do not add a second follow-up store.

### Complaints and SLA

Status: COMPLETE against the approved rules.

Existing functionality. Register against an account. Optional contact and project must match that account. Priority supplies response and resolution hours. Assignment is not a response. `first_response_at` is set on the first move to `IN_PROGRESS` and is not overwritten. `first_resolved_at` is set on the first move to `RESOLVED`. Waiting requires a note of at least 8 characters, sets the next review to today plus 7 days, and pauses both clocks. Closure requested and closed do not define resolution. Reopen does not clear the timestamps and does not start a second SLA cycle. Only Admin has `complaints.close`. Notices go to the current assignee and the active team manager, not to every administrator. Reassignment does not reset SLA timestamps.

Evidence. `apps/api/migrations/016_complaints.sql`, `023_complaint_sla.sql`, complaint functions in `pipeline.service.ts`, `apps/api/tests/complaint-sla.test.ts`.

Missing. No customer confirmation. No business-hours calendar. The complaint list is capped at 100.

Business impact. SLA history survives reassignment and reopen. Service executives see assigned complaints. Sales executives can read complaints on accounts they own and cannot update them.

Recommended action. Do not change the SLA rules. Paginate the complaint list later.

### Notifications

Status: PARTIAL

Existing functionality. In-app notifications, SSE stream, 25-second poll, snooze, acknowledgement, dedupe keys, and a scheduler with a Postgres advisory lock. Task, enquiry, and opportunity reminders go to the responsible user. Completed, cancelled, closed, waived, and inactive records stop the applicable reminder. Logout closes the user’s stream. Browser push is not implemented.

Evidence. `apps/api/migrations/015_notifications.sql`, `021_notification_reminders.sql`, `apps/api/src/modules/pipeline/reminders.ts`, `notificationHub.ts`, `apps/api/tests/notifications.test.ts`, `phase-f1.test.ts`. `apps/worker/wrangler.jsonc` contains cron `*/15 * * * *`.

Missing. The worker has not been deployed. If the local API process is not running, the 60-second scheduler inside `startServer` does not run.

Business impact. Local reminders work while the API is up. Production scheduling is not in service.

Recommended action. Deploy the worker only when production deployment is explicitly approved. Until then, treat scheduled reminders as a local-process feature.

### Documents

Status: PARTIAL, and only as development metadata.

Existing functionality. Parents: account, contact, project, opportunity, quotation, complaint. Allowed types: PDF, JPG, JPEG, PNG, DOCX, XLSX. Maximum 20 MB. Extension, MIME, and signature are checked. Rows store `MOCK` and `MOCK_NOT_PERSISTED`, with a null storage key. Bytes are not written to PostgreSQL. Download returns a conflict and explains that the file is not stored. Delete sets `deleted_at`. Access uses the parent read and write scope, including `LINKED`. Audit metadata records parent, extension, and size, not file bytes. The UI says the content is not stored.

Evidence. `apps/api/migrations/024_documents.sql`, `apps/api/src/modules/documents`, `apps/web/src/features/documents/DocumentsPanel.tsx`, `apps/api/tests/documents.test.ts`.

Missing before private R2. A real bucket and binding, a storage key, server-side private upload, authorized download that streams from R2, and a migration that allows a non-mock provider. No public URL should be added.

Business impact. Users can record that a file was chosen. They cannot retrieve it later.

Recommended action. Do not connect R2 until credentials and a private bucket are approved.

### Dashboard and reports

Status: PARTIAL

Existing functionality. Dashboard counts, inside scope: accounts, contacts, active projects, open enquiries, open opportunities, pipeline expected value, pending and overdue tasks, my open and my overdue tasks, tasks due today, quotations awaiting approval, open complaints, recent activities, upcoming tasks, upcoming visits. Sales report adds stage pipeline, owner and team splits, ageing, expected close month, weighted forecast, won and lost expected value, conversion, enquiry counts, activity counts, completed visits, overdue follow-ups, task status and completion, and activity type, account, and project counts. Service report adds open complaints, response and resolution attainment, breaches, and averages. Date filters use the organization timezone. An empty period returns zero or a null rate, not a sample chart. Service executives do not receive the sales report. There is no target table.

Evidence. `apps/api/src/modules/dashboard/dashboard.service.ts`, `salesReport` and `serviceReport` in `pipeline.service.ts`, `apps/web/src/features/dashboard/StatsGrid.tsx`, `apps/web/src/features/pipeline/ServiceScreens.tsx`, `apps/api/tests/management-reports.test.ts`.

Calculation notes.

- Pipeline value is the sum of open `expected_value`.
- Weighted forecast is open expected value times probability divided by 100, grouped by expected close month. It is not a quotation total.
- Won and lost value are sums of expected value, not accepted quotation totals.
- Conversion is won divided by won plus lost for opportunities closed in the selected period. It is blank when nothing closed.
- Task completion is completed divided by open plus in progress plus completed. Cancelled tasks stay in the status list and are outside that rate.
- Complaint “currently overdue” is unresolved and past the live resolution deadline. Historical breaches stay after resolution.

Missing. No quota versus actual. Activity volume is labeled as not a sales result, which is correct, but there is no separate employee scorecard beyond counts. Grouped reports are not paged.

Business impact. Managers can see the team pipeline. They cannot see attainment against a target because no target exists.

Recommended action. Do not add a target until the subject, period, and metric are approved. Do not treat activity counts as revenue.

### Masters, audit, and catalogue

Status: COMPLETE for current needs.

Existing functionality. Enquiry sources and categories, close reasons, opportunity stages and loss reasons, activity types, task and complaint priorities, products, units, and tax categories. Audit log is append-only. Product catalogue can be read by sales and service. Only administrators write products, apart from the narrow master-create rules already in code.

Evidence. `apps/api/migrations/004_audit_logs_append_only.sql`, `011_catalogue_masters.sql`, `apps/api/tests/auditProtection.test.ts`.

Missing. No price history table. Quotation lines are the price snapshot.

Recommended action. None for this audit.

---

## C. End-to-end workflow matrix

| Step | Status | Evidence |
| --- | --- | --- |
| Create enquiry with source and category | COMPLETE | Enquiry validation and `createEnquiry` |
| Account required | COMPLETE | `accountId` UUID required; inactive account rejected |
| Assign employee | COMPLETE | `resolveOwner` and assignment notification |
| Contact on the enquiry | COMPLETE | Optional, must share the account |
| First follow-up or waiver | COMPLETE | Validation requires one of the two |
| Log call, meeting, visit | COMPLETE | Activities and visits modules |
| Qualify | COMPLETE | Status machine, only from `CONTACTED` |
| Not qualified with reason | COMPLETE | Active close reason required |
| Close | COMPLETE | Active close reason required; terminal |
| Convert qualified enquiry | PARTIAL | Opportunity is created; follow-up task is not moved |
| Multiple enquiries per account | COMPLETE | No uniqueness on account plus title at insert |
| Block duplicate enquiry titles | PARTIAL | Preview only |
| Enquiry status history on the record | PARTIAL | Audit log only |
| Account prospect, qualified, customer, inactive | PARTIAL | Manual transitions; win does not set customer |
| Contact primary, deactivate, duplicates | COMPLETE | Contacts service and tests |
| Move contact to another account | NOT VERIFIED | Update allows a new `account_id`; composite keys likely reject a linked contact |
| Opportunity through negotiation | COMPLETE | Stage table and `changeStage` |
| Quotation through acceptance | COMPLETE | Quotation service and pipeline tests |
| Won and lost with closure data | COMPLETE | Migration 022 and closure tests |
| Handover to a project | PARTIAL | Link or create project; no handover pack |
| Task assign, reassign, complete, cancel | COMPLETE | Phase F and F.1 tests |
| Visit once on the timeline | COMPLETE | `recordKind: visit`, no inserted activity |
| Complaint through admin closure | COMPLETE | SLA tests |
| Private document retrieval | MISSING | Mock metadata only |
| Management targets | MISSING | No target table |

---

## D. Cross-module issues

1. Enquiry conversion leaves two follow-up paths. `convertEnquiry` copies `next_follow_up_at` and does not call `syncFollowUp`. The open `ENQUIRY_FOLLOW_UP` task stays open. Opportunity reminders run when the date is due and no open `OPPORTUNITY_FOLLOW_UP` task exists. Evidence: `pipeline.service.ts` around the conversion insert, and `remindEnquiries` / `remindOpportunities` in `reminders.ts`.

2. Account lifecycle is independent of the sale. A won opportunity does not set the account to `CUSTOMER`. Evidence: `changeStage` does not update `accounts.lifecycle_status`. Account transitions are only `PROSPECT → QUALIFIED → CUSTOMER` plus deactivation.

3. Opportunity value and quotation value are separate. That is consistent. Pipeline, forecast, and won/lost reports use `expected_value`. The quotation grand total stays on the quotation and is shown as `acceptedQuotation`. Evidence: `getOpportunity` and `salesReport`.

4. Won handover keeps sales history and does not replace the project owner. The project is linked or created. The accepted quotation is not stored as a project foreign key. The project timeline shows later activities and visits, not a generated handover record. Evidence: handoff branch in `changeStage`.

5. A completed visit is one row. The timeline labels it `Visit · {type}` and `recordKind: visit`. It is not inserted into `activities`. Evidence: `listActivities` and `phase-f1.test.ts`.

6. One open follow-up task per enquiry and per opportunity. Partial unique indexes in migration 013. Completing a follow-up does not insert another activity.

7. Completed and cancelled tasks stop pending reminders. Closed opportunities are excluded from new opportunity follow-up reminders. Evidence: `remindTasks` and `remindOpportunities`.

8. Complaint SLA timestamps survive reassignment and reopen. Evidence: migration 023 and `complaint-sla.test.ts`.

9. Report queries use `scopeClause` before aggregation. Service users with no `opportunities.read` receive `sales: null`. Dashboard task counts do not use the task list page. Evidence: `dashboard.service.ts` and the report controller.

10. List caps differ. Tasks are paged. Opportunities, quotations, complaints, and activities still stop at 100. A report total can therefore be larger than the rows shown on the matching page.

11. Contact, project, enquiry, and opportunity access do not all use the account owner. Each row has its own owner or assignee. A sales executive who owns the account can read a linked complaint. They cannot read another person’s opportunity on that account unless they own or are assigned that opportunity. That is the current scope model, not a leak. It does mean “this account” is not one visibility set.

---

## E. Role-based access matrix

Scopes come from migrations 007–018. The API applies `scopeClause`. Hiding a navigation item is not the control.

| Workflow | Admin | Sales Manager | Sales Executive | Service Executive |
| --- | --- | --- | --- | --- |
| Accounts | ALL read, write, deactivate | TEAM | OWN read and write; no deactivate | LINKED read; no write |
| Contacts | ALL | TEAM | OWN through the account | LINKED read; no write |
| Projects | ALL | TEAM | OWN | LINKED read, and only the linked project |
| Enquiries | ALL | TEAM | OWN | NONE |
| Opportunities | ALL | TEAM | OWN | NONE |
| Quotations | ALL, including approve | TEAM read and approve; write NONE | OWN read and write; approve NONE | NONE |
| Tasks and activities | ALL | TEAM | OWN, which includes assignee on tasks | ASSIGNED; a task or activity needs an assigned complaint |
| Visits | ALL | TEAM | OWN | ASSIGNED |
| Complaints | ALL, including close | TEAM read; no write or close | LINKED read on owned accounts; no write | ASSIGNED read and write; no close |
| Product interest and competitors | ALL | TEAM | OWN | NONE |
| Reports | Organization, inside ALL | Team | Own sales; linked complaints in the service block | Own service work; no sales report |
| Documents | Parent scope | Parent scope | Parent scope | Parent scope, including linked parents |
| Users, teams, audit, masters | Administrative | Teams view is own-team from migration 003; other admin screens follow their permissions | No user administration | No user administration |

Backend tests cover forged assignees, cross-account links, cross-team task reads, and service denial of sales records (`phase-f.test.ts`, `phase-f1.test.ts`, `linked-access.test.ts`, `accessControl.test.ts`). This audit did not repeat those tests.

UI navigation in `apps/web/src/features/crm/CrmShell.tsx` hides enquiries, opportunities, quotations, and complaints when the permission is missing. Accounts, contacts, and projects stay in the menu and are filtered by the API.

---

## F. Risk register

### HIGH

Finding. Document content is not stored, while the screen still accepts an upload.  
Evidence. Migration 024 constraint `documents_mock_only`. Download throws that the development upload has no stored file.  
Business impact. A user can believe a contract or a site photo was kept. It cannot be retrieved.  
Recommended correction. Keep the current warning until private R2 is approved. Do not add a public URL or a database byte store.

Finding. Scheduled reminders depend on the local API process.  
Evidence. `dispatchDueReminders` is started from `startServer`. Worker cron is present in `wrangler.jsonc` and has not been deployed.  
Business impact. A stopped API stops due and overdue alerts.  
Recommended correction. Deploy the existing worker only under an approved production change. Do not add a second scheduler.

Finding. Enquiry conversion can leave the old follow-up task open and also arm an opportunity reminder.  
Evidence. `convertEnquiry` does not call `syncFollowUp`. `remindOpportunities` sends a reminder when no open opportunity follow-up task exists.  
Business impact. The owner can be reminded twice, or the old assignee can keep a task that belongs to a converted enquiry.  
Recommended correction. In the conversion transaction, close or move the enquiry follow-up and sync the opportunity follow-up.

### MEDIUM

Finding. Duplicate enquiries are detected and not blocked.  
Evidence. `previewDuplicates` and `POST /api/enquiries/duplicates`. `createEnquiry` does not call it.  
Business impact. Two open enquiries with the same title can exist on one account.  
Recommended correction. Require an override reason, matching contacts, or reject the duplicate. Needs a product decision.

Finding. Winning a deal does not make the account a customer.  
Evidence. Account `NEXT_STATUS` and the won branch of `changeStage`.  
Business impact. Customer counts and won counts diverge.  
Recommended correction. Approve a rule, then set lifecycle in the win transaction. Do not guess the rule.

Finding. Operational lists other than tasks stop at 100 rows.  
Evidence. `LIMIT 100` on opportunities, quotations, complaints, and activities in `pipeline.service.ts`.  
Business impact. Staff can miss older records. Report totals will not match the visible list.  
Recommended correction. Reuse the task pagination contract.

Finding. Contact account changes are not a controlled move.  
Evidence. Contact update writes `account_id`. Composite foreign keys tie child rows to the old account.  
Business impact. A move can fail with a database error, or succeed only when the contact has no dependent rows. Behavior with dependents was NOT VERIFIED by execution.  
Recommended correction. Reject the move with a clear message, or move dependent rows in one transaction.

Finding. Quotation rate is whatever the client sends.  
Evidence. `priceLines` uses `line.rate` and only the tax rate from the product.  
Business impact. A user can quote a rate that is not the catalogue price. Discount policy can flag a high discount. It does not force the catalogue rate.  
Recommended correction. Keep the current formula unless a price-override permission is approved. The saved numbers already stay stable after catalogue edits.

### LOW

Finding. Enquiry status history is not a first-class timeline.  
Evidence. No `enquiry_events` table. Status changes call `writeAudit`.  
Business impact. History depends on audit access, which sales executives do not have as an admin screen.  
Recommended correction. Show the audit events that the user is allowed to see, or add a status event list. Not required for the current close rules.

Finding. No sales target or quota.  
Evidence. Phase D did not create a target table. Reports have no attainment-against-target figure.  
Business impact. Managers see results, not a goal.  
Recommended correction. Wait for an approved target design.

Finding. Activity timeline cap of 100.  
Evidence. `listActivities` limit.  
Business impact. Older calls drop off a busy account.  
Recommended correction. Page the timeline.

Finding. “Sent quotation” does not send email.  
Evidence. Status transition only.  
Business impact. Delivery to the customer is outside the system.  
Recommended correction. Leave it until outbound email is an approved channel.

---

## G. Recommended development roadmap

These items are not implemented. Do not start them from this audit.

### Phase G.1 – Critical business gaps

- Close the enquiry-conversion follow-up split so one open follow-up remains, on the opportunity.
- Decide and, if approved, enforce duplicate-enquiry handling.
- Paginate opportunities, quotations, complaints, and activities so lists and report totals describe the same set.

### Phase G.2 – Sales process improvements

- Decide whether a win sets the account to `CUSTOMER`.
- Decide whether quotation rates may differ from the catalogue, and record an override when they do.
- Show enquiry status history to the people who own the enquiry.

### Phase G.3 – Project and service integration

- Add a short handover note on win, and show the accepted quotation on the project, without a new project-management module.
- Make contact movement either impossible after related records exist, or transactional.
- Keep complaint SLA rules unchanged.

### Phase G.4 – Reporting and management improvements

- Add targets only after the metric, owner, and period are approved.
- Keep activity counts out of the sales-result figures.

### Phase G.5 – Infrastructure and production readiness

- Private R2 for documents, with no public URL.
- Deploy the existing reminder worker only as an approved production step.
- Backup, restore test, and process monitoring. None of these are in the application today.

---

## H. Production-readiness assessment

| Area | Assessment | Basis |
| --- | --- | --- |
| Business workflow completeness | Not production-complete | Sales and service loops exist. Customer promotion, follow-up handoff, files, and targets do not. |
| Security and authorization | Suitable for the current local roles | API scopes, tests for cross-account and cross-team access, rate limiting, append-only audit. This audit did not run a new penetration test. |
| Data integrity | Strong for saved commercial and SLA facts | Composite account foreign keys, quotation line snapshots, SLA timestamps, one open follow-up index. Conversion follow-up and contact moves are the weak points. |
| Testing | Good for the built rules | 23 test files under `apps/api/tests`. Last recorded sequential run: 35 passed, 0 failed. Not re-run in this audit. |
| File storage | Not ready | Mock metadata only. No R2 binding. |
| Notifications | Ready locally, not as a deployed scheduler | SSE, poll, snooze, and dedupe exist. Worker cron is undeployed. |
| Deployment configuration | Present and unused | Worker and Hyperdrive configuration exist. This audit did not deploy and did not inspect a live production environment. |
| Backup and recovery | NOT VERIFIED | Local Docker volume is the only persistence visible in the repo. No restore drill is documented here. |
| Monitoring and logging | Partial | API error handler and audit log exist. No external uptime or error tracker was found. |

---

## What this audit did not verify by execution

- A fresh run of the API suite, typechecks, or the production build.
- A live browser pass of every screen on this date.
- Moving a contact that already has activities.
- The exact database error text for that move.
- Production or staging configuration, backups, and the deployed worker.
- Email delivery, because the product does not send mail.
- Private file download, because files are not stored.

# Swayam CRM — Phase 3 workflow gap analysis

Date: 2026-11-19

This audit read the React routes and screens, the Express modules, migrations `001`–`021`, the validation package, and the existing API tests. It did not change code, migrations, roles, permissions, credentials, or business data. It did not deploy anything and did not insert records.

**Verified** means the finding comes from the current source or migration files. **NEEDS VERIFICATION** means the behavior was not re-executed against the running app or the live databases during this audit. The last local confirmation that migrations `001`–`021` are applied on `crm_dev` and `crm_test` is from an earlier session, not from a fresh catalog query in this audit.

## How to read the statuses

- **COMPLETE** — implemented in API and UI, with the rules described below.
- **PARTIALLY COMPLETE** — a usable path exists, but a required connection, report, or scope is missing or inconsistent.
- **NOT IMPLEMENTED** — no table, route, or screen does this job.
- **NEEDS VERIFICATION** — present in code, but not re-run in this audit.

---

## 1. Existing modules and implementation status

| Module | Status | What exists |
| --- | --- | --- |
| Identity and four roles | COMPLETE | `ADMIN`, `SALES_MANAGER`, `SALES_EXECUTIVE`, `SERVICE_EXECUTIVE`. Users are deactivated, not hard-deleted. |
| Authentication and sessions | COMPLETE | Login, logout, current user, password change, one-time reset. Token version invalidates old sessions. |
| Teams | COMPLETE | One team per user, one manager. `teams.view` for sales and service was narrowed to `OWN` by migration `003`. |
| Organization profile | COMPLETE | One profile, currency, timezone. Logo upload is not available because file storage is not configured. |
| Accounts | COMPLETE | Create, edit, duplicate check, status `PROSPECT` → `QUALIFIED` → `CUSTOMER`, soft deactivate, channels, classification. |
| Contacts | COMPLETE | Belong to an account. Soft deactivate. Duplicate check. |
| Projects | COMPLETE | Optional on later records. Soft deactivate. Duplicate check. |
| Enquiries | COMPLETE | Status machine, owner assignment, follow-up task, close reason, paged list, account-wide duplicate check with audited override reason. |
| Activities | COMPLETE | Logged against an account, scoped, limited to 100 rows. |
| Visits | COMPLETE | Plan and log. Same-account foreign keys. Photos are explicitly not stored. |
| Product interest and competitors | COMPLETE | Scoped records. Service executive has `NONE`. |
| Opportunities | PARTIALLY COMPLETE | Stage machine, loss reason, follow-up task, convert from a qualified enquiry. Won does not update the account or create a project. List is capped at 100. |
| Quotations | COMPLETE | Draft, submit, approve or reject, send, accept or decline or expire, revise, PDF download. Creator cannot approve their own quotation. |
| Tasks and follow-ups | COMPLETE | Open, in progress, complete, cancel. Enquiry and opportunity follow-ups create one open task. |
| Complaints | PARTIALLY COMPLETE | Assignment, priority, SLA pause while waiting, closure request, admin confirm, reopen. No customer confirmation and no escalation. |
| Catalogue and masters | COMPLETE | Products, units, tax, terms, discount policy, notification templates. |
| Notifications and reminders | COMPLETE | In-app only. Assignment notices, quotation submit and decision, task and follow-up reminders, snooze, acknowledge, SSE with 25-second poll. |
| Dashboard | PARTIALLY COMPLETE | Scoped counts from real tables. No date filter and no target comparison. |
| Reports | PARTIALLY COMPLETE | Pipeline, quotation, enquiry, owner, and complaint status counts. Missing the management reports listed in section 5. |
| Audit log | PARTIALLY COMPLETE | Append-only table and admin screen. Not every read is logged. Business mutations that were inspected do write an audit row. |
| Documents and attachments | NOT IMPLEMENTED | Quotation PDF is generated on request. Visit photos and organization logo are not stored. R2 is not configured. |
| Sales targets, forecasting, employee scorecards | NOT IMPLEMENTED | No target table and no forecast model. |
| Customer portal | NOT IMPLEMENTED | No external customer login or confirmation. |
| Backup and restore automation | NOT IMPLEMENTED | Described in the SRS only. No backup job in this repository. |
| Automated tests | NEEDS VERIFICATION | Suites exist for auth, access, accounts, contacts, projects, enquiries, pipeline, field, notifications, rate limit, and audit protection. This audit did not re-run them. |

Shared validation lives in `packages/validation` and is used by the API body validators. The web forms repeat many of the same fields but are not the authority.

---

## 2. Workflow diagrams

These diagrams match the status maps in code. They are not a proposal.

### Sales

```mermaid
flowchart LR
  enquiryNew[Enquiry NEW]
  assigned[ASSIGNED]
  contacted[CONTACTED]
  qualified[QUALIFIED]
  notQualified[NOT QUALIFIED]
  closed[CLOSED]
  converted[CONVERTED]
  qualification[Opportunity QUALIFICATION]
  needs[NEEDS ANALYSIS]
  proposal[PROPOSAL]
  negotiation[NEGOTIATION]
  won[WON]
  lost[LOST]
  draft[Quotation DRAFT]
  submitted[SUBMITTED]
  approved[APPROVED]
  rejected[REJECTED]
  sent[SENT]
  accepted[ACCEPTED]
  declined[DECLINED]

  enquiryNew --> assigned
  enquiryNew --> contacted
  enquiryNew --> notQualified
  enquiryNew --> closed
  assigned --> contacted
  assigned --> notQualified
  assigned --> closed
  contacted --> qualified
  contacted --> notQualified
  contacted --> closed
  qualified --> closed
  qualified --> converted
  converted --> qualification
  qualification --> needs
  qualification --> lost
  needs --> proposal
  needs --> lost
  proposal --> negotiation
  proposal --> lost
  negotiation --> won
  negotiation --> lost
  qualification --> draft
  draft --> submitted
  submitted --> approved
  submitted --> rejected
  approved --> sent
  sent --> accepted
  sent --> declined
  won -.-> accepted
```

Won is allowed without an accepted quotation only when a written exception of at least 8 characters is stored. A lost opportunity cannot be quoted. A lost stage requires an active loss reason.

Activities and visits can be recorded against the account at any time. They are not a required gate between stages.

### Account lifecycle

```mermaid
flowchart LR
  prospect[PROSPECT]
  qualifiedAccount[QUALIFIED]
  customer[CUSTOMER]
  inactive[INACTIVE]
  prospect --> qualifiedAccount --> customer
  prospect --> inactive
  qualifiedAccount --> inactive
  customer --> inactive
```

Deactivate keeps the row. It does not delete contacts, projects, or history.

### Service

```mermaid
flowchart LR
  newComplaint[NEW]
  assignedComplaint[ASSIGNED]
  inProgress[IN PROGRESS]
  waiting[WAITING]
  resolved[RESOLVED]
  closureRequested[CLOSURE REQUESTED]
  closedComplaint[CLOSED]
  reopened[REOPENED]

  newComplaint --> assignedComplaint --> inProgress
  inProgress --> waiting --> inProgress
  inProgress --> resolved --> closureRequested
  closureRequested --> closedComplaint
  closureRequested --> inProgress
  closedComplaint --> reopened --> inProgress
```

Create currently inserts the complaint as `ASSIGNED`, so the `NEW` state is not the path used by the create API. Waiting requires a note of at least 8 characters and sets the next review to today plus 7 days. SLA elapsed time pauses while waiting. Only an administrator can confirm `CLOSED`.

---

## 3. Missing or inconsistent workflow connections

Verified from the service code.

| Connection | Finding |
| --- | --- |
| Enquiry assignment | Owner change writes `enquiry.assigned` and an in-app notice when the owner is not the actor. There is no separate assignment queue. |
| Follow-up | An open enquiry or opportunity follow-up creates or updates one task. Completing or cancelling the task stops that reminder. |
| Qualification to opportunity | Only `QUALIFIED` with no existing opportunity can convert. Conversion sets the enquiry to `CONVERTED`. |
| Opportunity to quotation | A quotation must reference an opportunity. A `LOST` opportunity cannot be quoted. |
| Quotation approval | Submit notifies users with `quotations.approve` of scope `ALL`, or `TEAM` when the team matches, excluding the owner. |
| Won or lost back to the account | Winning does not set the account to `CUSTOMER` and does not create a project. Losing does not start a service or marketing action. |
| Accepted quotation to delivery | No project, order, or handover record is created from `ACCEPTED` or `WON`. |
| Visit or activity as a required step | Optional. The pipeline can move without one. |
| Complaint customer confirmation | Not implemented. Closure is an internal admin confirmation. |
| Complaint escalation | Not implemented. No manager alert when the SLA target is passed. |
| SLA breach | Targets and paused time are stored and shown. The screen does not mark a breach, and no reminder is created for it. |
| `LINKED` scope | Permissions grant `LINKED` for service accounts, contacts, and projects, and for sales-executive complaints. `scopeClause` returns `FALSE` for `LINKED`, so those lists are empty. This is an implementation gap, not a request to change the matrix. |

Duplicate checks exist for accounts, contacts, projects, and enquiries. Enquiry matches are account-wide and block create or edit unless a reason of 8–300 trimmed characters is supplied and audited. Opportunity titles are normalized. Quotation numbers keep revisions instead of creating a second number.

UI feedback for the paths that exist uses inline errors and status text. API errors use HTTP 400, 403, 404, and 409. A browser `Failed to fetch` is the web client’s network failure when `http://localhost:5000/api` does not answer. That is not a missing login module. This audit did not retry sign-in.

---

## 4. Features that should be reused

Do not build a second copy of these.

- Four roles and `scopeClause` for `ALL`, `TEAM`, `OWN`, and `ASSIGNED`.
- Soft deactivate for users, accounts, contacts, and projects.
- `executeTransaction`, audit insert, and the append-only `audit_logs` trigger.
- `insertNotification` with `dedupe_key`, the bell, snooze, acknowledge, and the reminder scheduler.
- Enquiry and opportunity follow-up task sync.
- Quotation pricing, discount policy, decision history, revision, and PDF.
- Complaint status machine and SLA pause.
- Searchable account and owner selects already on the forms.
- Paged list pattern already used by accounts, contacts, projects, enquiries, and notifications.
- Masters for loss reasons, close reasons, priorities, and categories.
- `packages/validation` schemas.
- API tests on `crm_test` only, guarded to localhost port 5433.

---

## 5. Database relationship gaps

Verified from migrations. Foreign keys are present for the sales and service records that exist, usually `ON DELETE RESTRICT`, including same-account checks for contacts, projects, enquiries, visits, product interest, and competitor observations.

| Gap | Status |
| --- | --- |
| No sales-target, quota, or forecast table | NOT IMPLEMENTED |
| No stored file or attachment table | NOT IMPLEMENTED |
| No customer-confirmation or escalation table | NOT IMPLEMENTED |
| Won opportunity does not require or create a project | PARTIALLY COMPLETE |
| `account_channels` uses `ON DELETE CASCADE` | Verified. The application deactivates accounts instead of deleting them, so this does not remove history in normal use. |
| Loss reason is stored on the opportunity but is not aggregated | PARTIALLY COMPLETE |
| Applied migration rows in the live databases | NEEDS VERIFICATION in this audit |

---

## 6. API gaps

| Area | Status | Notes |
| --- | --- | --- |
| Auth, users, teams, audit, organization | COMPLETE | Rate limits on login and global API traffic. |
| Account, contact, project, enquiry lists | COMPLETE | Page and page size, maximum 100. |
| Opportunity, activity, task, quotation, complaint, product lists | PARTIALLY COMPLETE | `LIMIT 100` and no page metadata. |
| Reports | PARTIALLY COMPLETE | `GET /reports/summary` only. |
| Dashboard | PARTIALLY COMPLETE | `GET /dashboard/stats` has no date or owner filter. |
| Notifications | COMPLETE | List, summary, stream, read, snooze, acknowledge. |
| File upload | NOT IMPLEMENTED | No upload route. |
| Targets, forecast, SLA breach, escalation | NOT IMPLEMENTED | |
| Error monitoring | NOT IMPLEMENTED | Errors are logged by the API logger. No external monitor. |

---

## 7. UI and UX gaps

| Area | Status | Notes |
| --- | --- | --- |
| Landing, sign-in, shell, theme | COMPLETE | Landing was adjusted separately. Sign-in still depends on the API process. |
| Account, contact, project, enquiry forms | COMPLETE | Searchable selects and duplicate warnings where the API supports them. |
| Opportunity, quotation, task, visit, complaint screens | COMPLETE | For the actions the API allows. |
| Reports | PARTIALLY COMPLETE | One page of count tables. One enquiry status filter. No date range, export, or chart. |
| Pipeline lists | PARTIALLY COMPLETE | No paging control once 100 rows exist. |
| Attachments | NOT IMPLEMENTED | Visit screen states that photos are not saved. |
| Mobile layout and accessibility | NEEDS VERIFICATION | Shell and forms exist. This audit did not run a device pass or an accessibility audit. |
| Empty and error states | PARTIALLY COMPLETE | Present on dashboard, reports, and complaint detail. Not rechecked on every list. |

---

## 8. Permission and security gaps

The role matrix itself should stay as migrated. The gap is where code does not honor `LINKED`.

| Control | Status |
| --- | --- |
| Four roles only | COMPLETE |
| Record scope for own, team, and assigned work | COMPLETE for those three scopes |
| `LINKED` scope | PARTIALLY COMPLETE — granted in migrations, implemented as no rows |
| Quotation self-approval blocked | COMPLETE |
| Complaint closure limited to `complaints.close` | COMPLETE |
| Audit table rejects update, delete, and truncate | COMPLETE |
| Login rate limit | COMPLETE |
| Password and reset token storage | COMPLETE — hashes only, from the auth tests’ design |
| RLS | Not used. Access is enforced in the API. |
| File upload checks | NOT IMPLEMENTED because upload does not exist |
| Production deployment of the worker | NOT IMPLEMENTED — cron is declared and was not deployed |

Service executives can read and write assigned visits, activities, tasks, and complaints. They cannot read product interest or competitor intelligence. Sales managers can approve team quotations and cannot draft them (`quotations.write` is `NONE`). Those are existing rules, not defects.

---

## 9. Reporting gaps

Dashboard and report numbers are queried from scoped tables. They are not hardcoded.

| Report | Status |
| --- | --- |
| Pipeline counts and expected value by stage | COMPLETE |
| Enquiry counts by status, source, and category | COMPLETE |
| Quotation counts and value by status | COMPLETE |
| Open and overdue task counts | COMPLETE |
| Pipeline value by owner | PARTIALLY COMPLETE — count and expected value only |
| Team performance | NOT IMPLEMENTED as its own report. Team scope only limits which rows a manager sees. |
| Sales targets | NOT IMPLEMENTED |
| Revenue forecast beyond open expected value | NOT IMPLEMENTED |
| Lost opportunity reasons | NOT IMPLEMENTED as a report. The reason is stored on the opportunity. |
| Follow-up overdue list | PARTIALLY COMPLETE — overdue task count includes enquiry follow-ups. No dedicated report. |
| Service SLA attainment or breach | NOT IMPLEMENTED. Status counts and paused hours exist. |
| Date, team, and owner filters on reports | NOT IMPLEMENTED except one enquiry status dropdown |
| Export | NOT IMPLEMENTED |

---

## 10. Prioritized roadmap

Do not start these until approved. None of them should add a fifth role, rewrite migrations `001`–`021`, or replace a module that is already complete.

### Phase A — Make granted access match the database

Fix `LINKED` so a service executive sees accounts, contacts, and projects tied to assigned work, and a sales executive sees complaints tied to accounts they own. Add tests on `crm_test`. Do not widen any other scope.

Acceptance: each of the four roles sees only the rows the migration matrix allows, including `LINKED`. A user still cannot read another user’s notifications.

### Phase B — Close the sales handoff

When an opportunity is won, offer a confirmed step to mark the account as `CUSTOMER` and, if wanted, create a project from the opportunity. Do not do this silently. Keep the accepted-quotation or exception rule. Add a lost-reason breakdown to the existing report, using `opportunity_loss_reasons`.

Acceptance: a won opportunity can update the account only after an explicit action. A lost opportunity appears under its reason. History and audit rows remain.

### Phase C — Service SLA

Calculate elapsed time against response and resolution hours, subtract paused waiting time, and show breach on the complaint. Notify the assignee, and the team manager when one exists, once. Do not add a customer portal in this phase. Escalation stays inside the existing roles.

Acceptance: waiting time is excluded. A second scheduler run does not create a second breach notice. Closure rules stay admin-only.

### Phase D — Management reports

Add date-bounded, scoped reports for overdue follow-ups, owner activity, team pipeline, and SLA attainment. Targets and a forecast need a new migration `022` or later, with an explicit target amount and period. Do not invent target numbers.

Acceptance: every figure is a query under the caller’s scope. Empty data shows an empty state. No hardcoded revenue.

### Phase E — Documents

When R2 is configured, store quotation and visit files privately and authorize download with the same scope as the parent record. Until then, keep the current “not saved” message. Do not store files in the database as a substitute.

Acceptance: an unauthorized user receives 404. File type and size are limited. Existing records without files still open.

### Phase F — Operational readiness

Page the lists that stop at 100 rows. Add a written backup and restore check for the local Postgres volume, then a scheduled backup only if a host is chosen. Add error monitoring only as a configuration hook, not as a required vendor. Re-run the sequential `crm_test` suite, typechecks, and the web production build.

Acceptance: page 2 returns the next rows. Backup restore is demonstrated on a copy, not by wiping `crm_dev`. Tests are executed, not assumed.

---

## 11. Dependencies

```mermaid
flowchart TD
  phaseA[Phase A LINKED scope]
  phaseB[Phase B won handoff and loss reasons]
  phaseC[Phase C SLA breach notices]
  phaseD[Phase D management reports]
  phaseE[Phase E documents]
  phaseF[Phase F paging backup tests]

  phaseA --> phaseD
  phaseB --> phaseD
  phaseC --> phaseD
  phaseA --> phaseF
  phaseB --> phaseF
  phaseC --> phaseF
  phaseE --> phaseF
```

Phase A should come first because report counts for service and linked complaints will stay at zero until `LINKED` works. Phase B and Phase C can proceed in parallel after A. Phase D should use the corrected scope and the new win and SLA facts. Phase E is independent. Phase F closes each phase with tests.

---

## 12. Acceptance criteria by phase

| Phase | Done when |
| --- | --- |
| A | `LINKED` queries return the related rows for the correct role and no other role. Tests cover a forbidden read. |
| B | Won handoff is explicit and audited. Loss-reason report matches stored reasons. Account status rules still reject illegal jumps. |
| C | Breach uses elapsed time minus paused waiting time. One notice per breach. Admin closure is unchanged. |
| D | Targets, if approved, come from entered rows. Reports have no sample numbers. Filters do not bypass scope. |
| E | Uploads stay private and scoped, or remain disabled with the current message. |
| F | Paging, a restore drill on a copy, and a fresh sequential test run are recorded. Migrations `001`–`021` are still untouched. |

---

## What this audit did not do

- It did not re-query `schema_migrations`, sign in through the browser, or re-run the API suite.
- It did not treat a missing management report as a broken existing screen.
- It did not recommend a new role, a customer portal, or an LLM step inside enquiry, quotation, or complaint handling.

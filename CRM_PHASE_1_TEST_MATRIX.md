# Swayam CRM — Phase 1 test matrix

Date: 2026-11-20

This matrix is the verification plan for Phase 1. The owner approved implementation. It was written for local `crm_test` on port 5433. The 2026-11-22 run used local `crm_accept_phase1` on port 5433 through `TEST_DATABASE_URL` and `tests/dbGuard.ts`; `crm_dev` and `crm_test` were not connected to. The full suite passed 43 tests with 0 failures. D1–D6 cover the controlled duplicate enquiry override approved on 2026-11-22.

Source reconciliation: enquiry follow-up transfer, opportunity follow-up cancellation, single quotation acceptance, and the product PATCH API are already in source. Rows E4, E5, E7, O12, Q5, P3, P4, and P5 verify that source. Do not treat those rows as passed until the API suite records them. Inspection found one `PATCH /api/products/:id` registration, so there is no duplicate route to remove. Quotation opportunity and product pickers walk pages through `collectPages` and surface the 20-page cap error. Account typeaheads keep the first 20 matches and say the list is partial. A second open follow-up is rejected by `tasks_one_open_enquiry_follow_up` or `tasks_one_open_opportunity_follow_up`. E5 and the opportunity equivalent pass when that insert returns unique violation `23505` and the one open task is transferred or cancelled. Do not add a migration to allow two open follow-ups in this phase. Browser checks use local `crm_dev` and must not create a sample role or edit an existing business row unless the owner has approved that fixture. Do not reset either database. Do not point tests at staging or production.

API tests are HTTP tests in `apps/api/tests`, sequential, through the existing guard that rewrites the database name to `crm_test`. Integration coverage is the same suite when it opens a transaction across enquiry, opportunity, task, and notification rows. Browser tests are a signed-in session against the Vite app. A browser check does not replace an authorization test.

## 1. Roles and access

| Id | Type | Actor | Action | Expected |
| --- | --- | --- | --- | --- |
| A1 | API | No token | `GET /api/accounts/:id` and the timeline route | 401 |
| A2 | API | Admin, `accounts.read` ALL | Open an account the admin does not own | 200, summary includes in-scope children |
| A3 | API | Sales Manager, TEAM | Account owned by another team | 404 |
| A4 | API | Sales Executive, OWN | Own account | 200 |
| A5 | API | Sales Executive, OWN | Another owner’s account | 404 |
| A6 | API | Service Executive | Account linked by a complaint | Account visible under the current service link rule |
| A7 | API | Service Executive | `GET /api/enquiries?accountId=` | 403, and the account page omits the enquiry section |
| A8 | API | Custom role, `accounts.read` OWN, no opportunity grant | Timeline and summary | Account loads. Opportunity rows and opportunity counts are absent |
| A9 | API | Custom role, `teams.view` NONE | `GET /api/teams` | 403 |
| A10 | API | Custom role, `products.write` absent | `PATCH /api/products/:id` | 403 |
| A11 | API | Caller with OWN quotations | Quotation owned by someone else | Not returned |
| A12 | Browser | Each built-in role | Sidebar and one blocked direct URL | Hidden modules stay hidden. The API status matches the menu |

Do not add a permission code to make these pass. A custom service role is not expected to appear in the complaint assignee list until the owner changes that rule.

## 2. Customer 360

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| C1 | API | Account with no children | Summary zeros for permitted modules. Timeline empty state. No insert |
| C2 | API | Account with one of each child | Each permitted section returns that id |
| C3 | API | Child outside the caller’s scope | Absent from the section, the count, and the timeline |
| C4 | API | Timeline page 1, last page, and a page past the end | Stable order by time then id. Total unchanged past the end |
| C5 | API | `pageSize=500` and a non-numeric page | Size 100. Invalid page becomes 1 and size 25 |
| C6 | Browser | Admin account with demo data | Contacts show buying role. Projects, enquiries, opportunities, quotations, tasks, visits, complaints, documents, and timeline render or show an empty state |
| C7 | Browser | Narrow width and both themes | Sections stack. Pager and links remain usable |
| C8 | Browser | Open a related record and return | The same account id is still loaded |

## 3. Enquiry conversion

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| E1 | API | Qualified enquiry | One opportunity. Enquiry status `CONVERTED`. `opportunity_id` set. Enquiry row still readable |
| E2 | API | Second convert, both routes | 409. No second opportunity |
| E3 | API | Status other than qualified | 400 or 409. Enquiry unchanged |
| E4 | API | One open enquiry follow-up | Same task id, source becomes `OPPORTUNITY_FOLLOW_UP`, enquiry id retained |
| E5 | API | A second open enquiry follow-up | Insert rejected with unique violation `23505`. The one open task is transferred. None remain open as `ENQUIRY_FOLLOW_UP` |
| E6 | API | Waived date and no open task | No new task |
| E7 | API | Pending and snoozed enquiry reminders | `STOPPED` in the same transaction |
| E8 | API | Activities recorded before conversion | Still returned for that enquiry id |
| E9 | API | Audit | `enquiry.converted`, `opportunity.created`, and one follow-up audit per task |
| E10 | Browser | Convert from the enquiry screen | Opportunity link opens. Enquiry history is still on the enquiry page |

### 3A. Duplicate enquiry override

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| D1 | API | Same account and normalized open title | Preview returns matching ids, numbers, and titles |
| D2 | API | Preview against an account outside the caller's scope | 404. No match data is returned |
| D3 | API | Create or edit with a match and no reason | 409 with `data.matches`. No enquiry is written |
| D4 | API | Override reason shorter than 8 characters | 400 with `Give a short reason for saving this enquiry anyway` |
| D5 | API | Valid override reason | 201 create or 200 edit. Audit has `enquiry.duplicate_override` with `reason` and `matchedEnquiryIds` |
| D6 | Browser | Submit an enquiry with a duplicate title | Modal lists matches, reason is validated inline, and `Save with reason` retries. Browser pass not yet run |

## 4. Opportunities and lifecycle

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| O1 | API | Each legal forward stage | 200 and one new stage event |
| O2 | API | Skip a stage or move backward | 400 |
| O3 | API | Won with an accepted quotation and a closure note | `WON`. Account `lifecycle_status` unchanged |
| O4 | API | Won without a quotation and without an exception | 400 |
| O5 | API | Lost without a reason or a note | 400 |
| O6 | API | Lost with a competitor name | Stored on the opportunity only |
| O7 | API | Won with a competitor name | 400 |
| O8 | API | Edit or reopen a won or lost opportunity | 409 |
| O9 | API | Create a project with a duplicate active name | 409. No second project |
| O10 | API | Link an active project on the same account | `project_id` set. Project owner unchanged |
| O11 | API | New project on an inactive account | 409 |
| O12 | API | Open follow-up on win and on loss | Task `CANCELLED`. Pending task reminder stopped. No new follow-up reminder |
| O13 | Browser | Win, then press the separate lifecycle button only when the next status is legal | Two distinct results. Cancel leaves the account status as it was |
| O14 | API | Prospect account | The UI must not offer a direct jump to `CUSTOMER` |

## 5. Quotations

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| Q1 | API | Edit a draft, then edit a submitted quotation | Draft changes. Submitted returns 409 |
| Q2 | API | Submit, approve by another user, reject with a short remark | Approval notifies the owner. Short rejection is 400 |
| Q3 | API | Approver is the owner or creator | 403 |
| Q4 | API | Mark sent | Status `SENT`, `sent_at` set, audit `quotation.sent`. No mail or message row |
| Q5 | API | Accept, then accept another revision on the same opportunity | Second response is 409 |
| Q6 | API | Revise an approved quotation | New revision. Previous line quantity, rate, and total unchanged |
| Q7 | API | Caller outside quotation scope | 403 or 404. No line body |
| Q8 | Browser | Quotation detail | “Mark sent” remains. The page states that this does not contact the customer. PDF download still runs |

## 6. Tasks and reminders

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| T1 | API | Complete a follow-up with an outcome | One task update. Outcome text on that task. No second activity unless the existing completion path already writes one |
| T2 | API | Reassign a task | Old reminder stopped. New assignee can receive the next reminder |
| T3 | API | Snooze, then convert the parent enquiry | A snoozed reminder whose entity is the enquiry becomes `STOPPED`. A snoozed reminder on the follow-up task stays with that open task until closure |
| T4 | API | Two scheduler passes for the same due key | One notification for that dedupe key |
| T5 | API | Inactive account | Pending task reminder stops |
| T6 | API | Won, lost, converted, closed, and not-qualified parents | No new due reminder is inserted for that parent |

## 7. Pagination and catalogue

| Id | Type | Case | Expected |
| --- | --- | --- | --- |
| P1 | API | Audit, users, and teams | `data`, `page`, `pageSize`, `total`, `totalPages`. Order includes id where the sort column is not unique |
| P2 | API | Empty list, first page, last page, page past the end | Total stays correct. Past-the-end data is empty |
| P3 | API | Product update | Catalogue row changes. A non-draft quotation line does not |
| P4 | API | Deactivate and list `active=true` | Product absent. `active=false` still returns it |
| P5 | API | Product code change | Rejected. Code stays as stored |
| P6 | API | Service role without `products.write` | 403 |
| P7 | Browser | Account sections, activity history, documents | Pager visible when `total` exceeds the page. Empty copy when `total` is 0 |
| P8 | Browser | Enquiry form picker with more related contacts than one page | A contact past the first page can be selected |

Dashboard previews stay at five rows. Report charts stay at their current top 50. Those are not failures.

## 8. Regression

Run the existing sequential API suite after the new phase file. It must stay green without editing an expected value to hide a failure.

Cover these screens in the browser once, as Admin, and once as a non-admin role where the module is allowed:

- Sign-in and current user
- Users, teams, built-in roles, custom role screen without saving a role
- Accounts, contacts, projects
- Enquiries and one conversion on `crm_test` only
- Opportunities and a won or lost path on `crm_test` only
- Quotations and a revision on `crm_test` only
- Tasks, activities, visits
- Complaints and an SLA field already on the complaint
- Notifications
- Reports and dashboard
- Document metadata
- Audit log pager

On `crm_dev`, the browser pass is read-only: open records, change theme, and check a narrow viewport. Do not convert, win, edit, deactivate, or snooze a demo record during that pass.

## 9. Data integrity checks

Before and after the suite, compare read-only counts and identifier signatures on `crm_dev` for users, roles, permissions, role permissions, user roles, accounts, contacts, projects, enquiries, opportunities, quotations, tasks, activities, visits, complaints, documents, and notifications.

`crm_test` may grow by fixtures the suite creates. `crm_dev` business signatures must match. Notification growth is allowed only when the API process is left running and the existing scheduler inserts reminders. Stop the API after the browser pass and record the difference.

## 10. Commands

- `corepack pnpm --filter @apps/api exec tsc -p tsconfig.json --noEmit`
- `corepack pnpm --filter @apps/worker exec tsc -p tsconfig.json --noEmit`
- `corepack pnpm --filter @apps/web build`
- `corepack pnpm --filter @apps/api test`

Record the exit code and the pass count. A failed new assertion is a product defect until it is explained.

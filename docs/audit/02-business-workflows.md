# Actual business workflows

Date: 2026-11-25. These flows match the current services, not a future specification. Status values are the ones stored in the database.

## Authentication

Login checks an active user and the password hash, then returns a bearer token. Invalid credentials return 401 and count toward the five-failure, 15-minute lock. A disabled user cannot sign in. Password change requires the current password and bumps access for that user. There is a one-time reset token path. The application does not send the reset email. After refresh, the web app calls the current-user endpoint with the stored token. Protected pages sit under `ProtectedRoute`. An API call without a valid token is rejected before the controller runs.

## Accounts, contacts, projects

Account codes are `ACC-` plus six digits, assigned by the database. Duplicate legal name, display name, email, phone, and GST are blocked unless the caller supplies an audited override reason. Lifecycle is `PROSPECT` → `QUALIFIED` → `CUSTOMER`, then `INACTIVE` on deactivation. Deactivation keeps the row.

A contact belongs to one account. Access follows that account. One active primary contact is enforced inside the write transaction. The same email on the same account is blocked unless an override reason is audited.

A project belongs to an account and may name a contact on that account. Codes are `PRJ-` plus six digits. The project is visible only when both the project and the account are in scope.

## Enquiries

Numbers are `ENQ-` plus six digits. A new enquiry is `NEW`. Allowed moves are `NEW` to `ASSIGNED`, `CONTACTED`, `NOT_QUALIFIED`, or `CLOSED`; `ASSIGNED` to `CONTACTED`, `NOT_QUALIFIED`, or `CLOSED`; `CONTACTED` to `QUALIFIED`, `NOT_QUALIFIED`, or `CLOSED`; `QUALIFIED` to `CLOSED`. `CONVERTED` is not accepted on the status API. The conversion transaction is the only path that sets it, and only from `QUALIFIED`.

There is no round-robin or automatic assignee. The owner is chosen on create or edit, inside the caller's scope.

An open enquiry with the same normalized title on the same account is rejected with 409 and the matching rows. A reason of 8–300 characters allows the save and writes `enquiry.duplicate_override`.

One open enquiry follow-up task is allowed. Converting a qualified enquiry creates the opportunity in the same transaction, keeps the enquiry, relinks that open follow-up to the opportunity, and stops pending enquiry reminders. A second conversion returns 409.

## Opportunities and quotations

Opportunity numbers are `OPP-` plus six digits. Open stages move through qualification, needs analysis, proposal, and negotiation. `LOST` requires an active loss reason and a closure note of at least 8 characters. `WON` requires negotiation and either an accepted quotation or a written exception of at least 8 characters. Won and lost opportunities are not reopened. Open opportunity follow-ups are cancelled on closure. Winning does not change the account lifecycle. An in-scope project on the same account can be linked. A new project is created only when that name does not already exist.

Quotation numbers are `QUO-` plus six digits, with a revision. The server prices every line. The client does not supply subtotal, tax, or grand total. Draft can be edited. Submitted cannot be edited in place. Approve and reject are decisions. The creator cannot approve their own quotation. A revision copies the quotation to a new draft and leaves the previous revision as it was. PDF download is generated on request. Customer response updates the quotation status. One accepted quotation locks the opportunity against a second acceptance.

## Tasks, visits, complaints

Tasks are open, in progress, complete, or cancelled. Due time before now on an open task is overdue. Completing or cancelling a task stops its pending reminder. Reassignment stops the previous assignee's reminder.

Visits can be planned or logged. Check-in and check-out are status and time fields on the visit. Photos are not stored.

Complaints are `TCK-` plus six digits. Response and resolution clocks start at creation. Waiting pauses both clocks. A response warning is one hour before the response deadline. A resolution warning is four hours before the resolution deadline. Each warning and breach is recorded once. Closure is requested, then confirmed by an administrator. A service executive sees assigned complaints. A sales executive sees a complaint when they own the account.

## Administration

Organization profile is a single row. Masters, users, teams, custom roles, and the audit log are administrator functions according to the grants in `04-permissions.md`. Audit rows are append-only at the database trigger. System roles cannot be renamed or deactivated.

# Final acceptance report

Date: 2026-11-25. Branch `audit/workflow-stability`.

The application is not accepted as release-ready. The items below are the acceptance criteria from the audit request.

| Criterion | Result |
| --- | --- |
| Critical business workflows | PARTIAL. Quotation arithmetic is fixed and unit-tested. Login, conversion, won and lost, approval, and complaint closure were traced in source and were not executed |
| Four built-in roles | Source grants are documented in `04-permissions.md`. Live permission tests BLOCKED |
| Unauthorized record access | Enforced in source by `authorize` and `scopeClause`. Not re-executed. Not a pass |
| Database integrity | Migrations read. Live catalog BLOCKED. No destructive SQL |
| Major screens | Source reviewed. Browser BLOCKED |
| Mobile, tablet, desktop | CSS reviewed. Viewport pass BLOCKED |
| Pagination and filtering | Notification paging completed in source. HTTP check BLOCKED |
| Critical API tests | BLOCKED. The suite hung before confirming `crm_accept_phase1` and was stopped. No case was marked pass |
| Frontend production build | PASS. Vite build exit code 0 |
| Backend typecheck | PASS |
| Regression | PARTIAL. Money tests and both typechecks passed. The API suite did not run |
| New critical vulnerabilities | None introduced. No auth bypass, no secret added |
| Existing features | Pricing for the existing 189.00 case is unchanged. No feature removed |
| Staging | Not deployed. BLOCKED |

## What was made safer

New and edited quotations no longer lose a cent on values such as `0.03 × 33.50`. Notification pages report `totalPages` and use a stable order. The notifications screen reports a failed mark instead of failing silently. Narrow layouts wrap detail text and keep the bell panel on screen.

## What remains

Run `pnpm --filter @apps/api test` on local `crm_accept_phase1` only. Open the app and walk login, an enquiry conversion, a quotation with a fractional quantity, and the notifications list as Admin, Sales Manager, Sales Executive, and Service Executive. Then repeat the main screens at 320px, 768px, and 1280px. Do not mark those steps pass until they have been seen.

Round-robin assignment, stored files, and quotation email are absent on purpose. They were not added.

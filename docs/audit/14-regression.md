# Regression test report

Date: 2026-11-25.

| Area | What was checked | Result |
| --- | --- | --- |
| Quotation total the pipeline test expects | Unit test `2 × 100.00`, discount `10`, tax `5` | PASS, still `189.00` |
| Half-up cases the old function missed | Unit tests | PASS |
| API compile after the pricing and paging edits | `tsc --noEmit` | PASS |
| Web compile after the notifications page and no CSS type impact | `tsc --noEmit` | PASS |
| Accounts, contacts, projects, enquiries, opportunities, complaints, SLA, auth, RBAC | `npm test` was started and stopped after about six minutes with no connection log and no test result | BLOCKED |
| Browser flows for the four roles | Not opened | BLOCKED |
| Stored quotations | Not read and not updated | Unchanged by this patch. Only new pricing calls use the new function |

A full regression pass is the existing command `pnpm --filter @apps/api test` against local `crm_accept_phase1` only. It was not run in this session.

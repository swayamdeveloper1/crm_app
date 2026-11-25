# Bug and defect register

Date: 2026-11-25.

| ID | Module | Screen or API | Description | Severity | Root cause | Affected files | Fix | Test | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Q-001 | Quotations | `POST` and `PUT /api/quotations` | `0.03 × 33.50` stored as 1.00 instead of 1.01. Header totals added binary fractions | P1 | `Math.round(Number(quantity) * Number(rate) * 100) / 100` | `pipeline.service.ts`, `utils/money.ts` | Integer cents, half-up | `tests/money.test.ts` | PASS, 4 tests |
| N-001 | Notifications | `GET /api/notifications` | Response had no `totalPages`. Order was `created_at` only. Fractional `page` could reach SQL | P2 | List helper predated the shared page metadata | `notifications.repository.ts`, `pipeline.controller.ts` | `pageMeta`, `id` tie-break, integer parse | `notifications.test.ts` assertion added | BLOCKED. The HTTP suite hung before any test result |
| N-002 | Notifications | `/dashboard/notifications` | Mark read and mark all read had no error message and could be clicked again while the request was running | P2 | The handlers did not catch or disable | `WorkPages.tsx` | Error text and disabled buttons | Source review | BLOCKED in the browser |
| UI-001 | Layout | Detail pages, masters, header bell | Long values and the bell panel could extend the page. Master rows stayed three columns on a 320px screen | P2 | Fixed label column, `100vw` panel, unwrapped table cells | `crm.css` | Wrap, stack under 560px, fixed panel width | Source review | BLOCKED in the browser |
| GAP-001 | Enquiries | Assignment | Round-robin and automatic assignment are not implemented | P3 | No assignee pool or rule table | — | Not built. Inventing a rule would change business behavior | — | Open, by design of the current build |
| GAP-002 | Documents | Upload | File bytes are not stored. Download is refused | P2 | Mock provider | documents module | Not changed | — | Open |
| GAP-003 | Quotations | Mark sent | Status changes. No email is sent | P3 | No outbound mailer | quotation status path | Not changed | — | Open |
| GAP-004 | Toolchain | `pnpm lint` | ESLint config does not select TypeScript files | P3 | `eslint.config.js` | `eslint.config.js` | Not changed in this pass | — | Open |
| GAP-005 | Health | `GET /api/health` | Database failure returns 500 | P3 | Handler status | `routes/index.ts` | Not changed | — | Open |

No P0 issue was confirmed in this pass. Unauthorized access was not re-executed, so it is not marked clear.

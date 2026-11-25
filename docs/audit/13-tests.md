# Automated test report

Date: 2026-11-25.

| Suite | Command | Result |
| --- | --- | --- |
| Quotation money | `npx tsx --test tests/money.test.ts` in `apps/api` | PASS. 4 passed, 0 failed. Covers `0.03 × 33.50 = 1.01`, `0.01 × 14.50 = 0.15`, the existing `2 × 100` at 10 percent discount and 5 percent tax = `189.00`, thirty small lines summing to `9.60`, and a mixed header of `190.06` |
| API TypeScript | `npx tsc -p tsconfig.json --noEmit` in `apps/api` | PASS. Exit code 0 |
| Web TypeScript | `npx tsc -p tsconfig.json --noEmit` in `apps/web` | PASS. Exit code 0 |
| Web production bundle | `npx vite build` in `apps/web` | PASS. Exit code 0. 1648 modules. `dist/assets/index-DtHf5mm5.js` 464.38 kB, CSS 67.50 kB |
| API HTTP suite | `npm test` in `apps/api` | BLOCKED. The guard and suite were started against the configured local acceptance URL. After about six minutes there was still no "API tests connected" line, so the process was stopped. No test case passed or failed. `127.0.0.1:5433` accepts TCP, and the client has no connect timeout |
| Browser and responsive tests | Not present as an automated UI suite, except `productFormOptions.test.ts` | BLOCKED. No browser session was opened |

The new notification assertions in `tests/notifications.test.ts` check `totalPages` and that `page=1.9&pageSize=20.8` is read as page 1 and size 20. They run only with the HTTP suite.

Tests use the acceptance database guard. They were not pointed at `crm_dev`, staging, or production.

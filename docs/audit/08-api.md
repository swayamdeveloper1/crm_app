# API audit

Date: 2026-11-25.

## Contract

Successful JSON is `{ success, message, data }`. Failures are `{ success: false, message }` without stack traces or driver text. Validation uses `@packages/validation` on write bodies. SQL parameters are bound. List limits are capped at 100.

## Pagination

Accounts, contacts, projects, enquiries, opportunities, activities, tasks, quotations, complaints, products, visits, interests, competitors, users, teams, audit, documents, and the account timeline return a page, a size, a total, and a total page count.

Notifications now do the same inside `data`, and the order is `created_at DESC, id DESC`. The default size stays 20 so existing callers that omit `pageSize` keep the previous page length. `page` and `pageSize` are parsed as integers. A value such as `1.9` no longer becomes a fractional offset.

Dashboard recent rows, the notification summary, and report top groups still use small fixed limits. Those are summaries, not the record directories.

## Calculations

`POST /api/quotations` and the draft update ignore any totals in the body. `quoteLineAmounts` in `apps/api/src/utils/money.ts` prices quantity, rate, discount, and tax in integer cents with half-up rounding, then `sumQuoteLines` adds those cents for the header. The previous `Math.round(Number(quantity) * Number(rate) * 100) / 100` path turned `0.03 * 33.50` into `1.00` instead of `1.01`.

## Authorization

Every business route inspected uses `authenticate` and `authorize`. Record scope is applied in the SQL `WHERE` clause. A guessed id outside scope returns 404 or 403 according to the module, not the other user's row.

## Not re-executed

The HTTP suite, including the new notification `totalPages` assertion in `tests/notifications.test.ts`, was not run. The acceptance database was not confirmed reachable. Those cases are BLOCKED.

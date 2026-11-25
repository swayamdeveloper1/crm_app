# Performance and scalability audit

Date: 2026-11-25.

## What already scales

Directory endpoints page on the server. The default size is 25 and the maximum is 100, except accounts, contacts, projects, and enquiries, which default to 20 and still cap at 100, and notifications, which default to 20. Totals are counted inside the caller's scope. Sorts include the row id on the lists that were updated in earlier work, and now on notifications as well.

Quotations price lines in one transaction. Reminder dispatch uses a lock so overlapping schedulers do not insert a second SLA notice.

## Remaining limits

| Item | Effect | Decision |
| --- | --- | --- |
| Dashboard recent activity and follow-ups | Fixed small lists, not the full table | Left. They are summaries |
| Notification bell summary | At most 10 due reminders | Left. The full list is paged |
| Complaint account search | Bounded typeahead | Left |
| Report groupings | Top groups, not a paged fact table | Left |
| Document and visit files | Metadata only | Left. Storage is not configured |
| Web routes | Imported directly in `AppRoutes.tsx` | Left. Splitting them would be a broad load-order change without a measured gain |
| ESLint | `eslint.config.js` has no TypeScript file patterns, so `pnpm lint` does not type-lint the app | Left. Repairing the lint graph is a toolchain change, not a workflow fix |

Notification list order is now stable when two rows share `created_at`, so offset pages do not swap those rows between requests.

No index was added. Query plans were not captured because the database was not queried.

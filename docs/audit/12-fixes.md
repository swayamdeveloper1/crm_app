# Implemented fix register

Date: 2026-11-25. Branch: `audit/workflow-stability`. No commit was created. No migration was added. No business row was updated. Stored quotation totals were not rewritten. New and edited quotations use the corrected arithmetic.

| ID | Change | Why |
| --- | --- | --- |
| Q-001 | `apps/api/src/utils/money.ts` prices a line from decimal strings with bigint cents. `priceLines` sums those cents. Line insert writes the formatted strings | Removes the one-cent rounding miss and keeps header totals equal to the sum of line totals |
| N-001 | Notification list returns `page`, `pageSize`, `total`, and `totalPages`, ordered by `created_at DESC, id DESC`. The controller parses page values with `parseInt` and still defaults the size to 20 | Matches the paging contract and keeps offset pages stable. Existing `data.items` callers keep working |
| N-002 | The notifications page disables mark, mark all, and load more while a request is running, and shows the error if mark fails | Stops a silent failure and a double submit |
| UI-001 | Detail lists, table cells, master rows, and the notification panel stay inside the viewport | Corrects overflow without a new theme |

Files:

- `apps/api/src/utils/money.ts`
- `apps/api/src/modules/pipeline/pipeline.service.ts`
- `apps/api/src/modules/pipeline/notifications.repository.ts`
- `apps/api/src/modules/pipeline/pipeline.controller.ts`
- `apps/api/tests/money.test.ts`
- `apps/api/tests/notifications.test.ts`
- `apps/web/src/features/pipeline/WorkPages.tsx`
- `apps/web/src/styles/crm.css`

The standard two-by-100 line at 10 percent discount and 5 percent tax is still `189.00`, which is the total the pipeline HTTP test already expects.

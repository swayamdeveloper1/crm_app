# Workflow-to-code traceability

Date: 2026-11-25. Paths are the implementation that was read. "Exercised" means a test or a calculation was run in this session. "Source" means the path was read and not re-executed against a database.

| Workflow | API | Service | Web | Evidence |
| --- | --- | --- | --- | --- |
| Login, logout, current user, password | `modules/auth` | auth service | `pages/LoginPage.tsx`, `PasswordPage.tsx` | Source. Live login BLOCKED |
| Accounts | `modules/accounts` | accounts service and repository | `features/accounts` | Source. `tests/accounts.test.ts` exists, not re-run |
| Contacts | `modules/contacts` | contacts service | `features/contacts` | Source |
| Projects | `modules/projects` | projects service | `features/projects` | Source |
| Enquiries, duplicate override, conversion | `modules/enquiries` | enquiries service | `features/enquiries` | Source. Conversion handoff is `pipeline/followUp.ts` |
| Opportunities, stages, won and lost | `modules/pipeline/pipeline.routes.ts` | `pipeline.service.ts` | `features/pipeline/SalesScreens.tsx` | Source |
| Quotation pricing, approval, revision, PDF | `pipeline.routes.ts` quotations | `pipeline.service.ts`, `utils/money.ts`, `quotationPdf.ts` | `SalesScreens.tsx` | Pricing unit tests passed. HTTP suite BLOCKED |
| Tasks and follow-ups | `pipeline.routes.ts` tasks | `pipeline.service.ts`, `followUp.ts`, `reminders.ts` | `SalesScreens.tsx` | Source |
| Visits, interest, competitors | `modules/field` | `field.service.ts` | `features/field/FieldPages.tsx` | Source |
| Complaints and SLA | `pipeline.routes.ts` complaints | `pipeline.service.ts`, reminder scheduler | `ServiceScreens.tsx` | Source |
| Notifications | `pipeline.controller.ts` `notifications` | `notifications.repository.ts` | `NotificationCenter.tsx`, `WorkPages.tsx` `NotificationsPage` | Paging change is in source. HTTP assertion not run |
| Documents | `modules/documents` | documents service | `DocumentsPanel.tsx` | Source. Bytes are not stored |
| Users, teams, roles, audit, organization | matching `modules/*` | matching services | `features/users`, `teams`, `roles`, `crm/AuditLogPage.tsx` | Source |
| Dashboard and reports | `modules/dashboard`, `pipeline` reports | dashboard and `pipeline.service.ts` report queries | `features/dashboard`, `ServiceScreens.tsx` | Source |
| Authorization | `middleware/authMiddleware.ts`, `modules/access` | `accessControl.ts`, `permissionRegistry.ts` | `utils/permissions.ts`, `ProtectedRoute` | Grant fixture read. Live role login BLOCKED |

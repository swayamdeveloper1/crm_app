# Application architecture audit

Date: 2026-11-25. Source inspection of the existing monorepo. No production or staging system was contacted.

## Stack

| Layer | Implementation |
| --- | --- |
| Browser | React 18, Vite, React Router, TypeScript in `apps/web` |
| API | Express, TypeScript in `apps/api` |
| Database | PostgreSQL through `pg`. SQL lives in repositories. Migrations `001`–`025` in `apps/api/migrations` |
| Worker | `apps/worker` adapts the same Express app for Cloudflare and calls the reminder dispatcher on a cron entry. It is not a production deployment by itself |
| Shared code | `@packages/validation` (request schemas), `@packages/shared` |
| Local proxy | Optional Nginx in `infra/docker` |

Request path for a signed-in mutation:

Browser form → `apps/web/src/services/api.ts` → `authenticate` → `authorize(permission)` → controller → service transaction → parameterized SQL → JSON `{ success, message, data }` → the same screen reloads the record.

List endpoints that are paged return `data` plus `pagination` (`page`, `pageSize`, `total`, `totalPages`), except notifications, which return those fields inside `data` because the bell and the notifications page already read `data.items`.

## Identity

Users, roles, permissions, teams, and audit rows use UUID keys. Built-in role codes are `ADMIN`, `SALES_MANAGER`, `SALES_EXECUTIVE`, and `SERVICE_EXECUTIVE`. Custom roles store grants in `role_permissions`. Each grant has a scope: `ALL`, `TEAM`, `OWN`, `LINKED`, `ASSIGNED`, or `NONE`. The API reads the grant on each request. The sidebar hides links the user cannot open. Hiding a link is not the authorization check.

Sessions are bearer tokens. `token_version` invalidates older tokens when the user's role changes. Logout is client-side token removal plus closing the notification stream. Passwords are hashed. Public self-registration is not offered. Users are deactivated, not hard-deleted. The last active administrator cannot be removed. Built-in roles cannot be edited or deactivated.

## Modules wired in `apps/api/src/routes/index.ts`

Auth, users, roles, permissions, dashboard, teams, audit, organization, accounts, contacts, projects, enquiries, opportunities, activities, visits, product interests, competitor observations, tasks, quotations, complaints, products, masters, notifications, reports, documents.

## What this build does not contain

Round-robin or automatic enquiry assignment, outbound email, WhatsApp, stored file bytes (document rows are metadata with `MOCK_NOT_PERSISTED`), finance, inventory, a customer portal, and multiple tenants. Complaint closure is requested by the service user and confirmed by an administrator. Quotation "mark sent" changes status and does not deliver a message.

## Dependency map

```text
CrmShell / feature pages
  -> apiRequest
  -> /api/*  (also mounted at /api/v1)
  -> authMiddleware, authorize, rate limit, helmet, CORS
  -> module controller
  -> module service (transactions for multi-table writes)
  -> repository SQL
  -> PostgreSQL
```

Account ownership scopes contacts, projects, enquiries, opportunities, and quotations. Complaints, visits, and tasks can grant `LINKED` account access to a service executive. Notifications are always `OWN`.

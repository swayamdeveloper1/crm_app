# System Architecture: CRM

## 1. Overview

Swayam CRM is a pnpm workspace. The browser application is React, Vite, and TypeScript in `apps/web`. The API is Express and TypeScript in `apps/api`. PostgreSQL is the system of record, reached with `pg`. `apps/worker` adapts that same Express app for Cloudflare Workers. On a Worker request it copies the Hyperdrive connection string into the API process and keeps the pool at one connection. A Worker cron entry calls the existing reminder dispatcher. That cron is configured and is not a production deployment by itself.

Shared validation lives in `packages/validation`. Shared types and helpers live in `packages/shared`.

```text
Browser
  -> apps/web (React, Vite)
  -> apps/api (Express) or apps/worker (Express on the Worker fetch handler)
  -> PostgreSQL, through a local pool or Cloudflare Hyperdrive
```

Nginx in `infra/docker` is an optional local reverse proxy. It is not required for the Vite and Express development servers.

## 2. Identity and authorization

Users, roles, permissions, teams, and audit rows use UUID keys. The four built-in roles are Admin, Sales Manager, Sales Executive, and Service Executive. Custom roles store grants in `role_permissions`. Each grant has a scope. Routes call `authorize`, which loads the caller's effective scope from those grants. The API does not decide team visibility from the role code. A scope of `NONE`, or a missing grant, returns 403.

The web shell hides navigation the signed-in user cannot access. The API remains the authority.

## 3. Layered backend design

The Express API uses routes, thin controllers, services, and SQL repositories:

- Routes attach authentication and permission checks.
- Controllers read the request and send the standard JSON response.
- Services hold workflow rules and transactions.
- Repositories run parameterized SQL.

List responses that are paged return `data` plus `pagination` with `page`, `pageSize`, `total`, and `totalPages`. The default page size is 25 and the maximum is 100, except a few older account and contact lists that default to 20 and still cap at 100.

## 4. Modules that exist

Accounts, contacts, projects, enquiries, opportunities, quotations, tasks, activities, visits, product interest, competitor notes, the product catalogue, complaints, notifications, reports, masters, users, teams, roles, audit, and document metadata. Quotations can be downloaded as a generated PDF. Uploaded document bytes are not persisted.

Finance, inventory, procurement, contracts, automation rules, outbound email, WhatsApp, a customer portal, and multiple tenants are not part of this application yet.

## 5. What this document does not claim

Password reset email, private file storage, and a deployed Worker cron are not implemented as production features. Do not treat a page or a migration as those features.

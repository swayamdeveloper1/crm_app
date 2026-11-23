# PostgreSQL Database Documentation

## 1. Connection architecture

PostgreSQL is accessed with the `pg` driver and a connection pool. The API reads the connection string from the environment. It does not print that string.

Deployed Workers read the same API through Cloudflare Hyperdrive. The Worker sets the process connection string from the Hyperdrive binding and uses a pool size of 1. The binding id is configured in Wrangler and is not a secret by itself. Database passwords stay out of source control.

Local development and the API test suite use separate databases. Tests refuse any target other than the local test database. Migrations are applied with `pnpm run db:migrate`. Existing migration files `001` through `025` are immutable. Later changes add a new file.

## 2. Identity

The live identity model is UUID-based. Migration `002_crm_identity.sql` renames the original integer starter tables to `starter_*` and creates:

- `users` — full name, email, login name, password hash, active flag, team, manager, token version, and reset-token hash
- `roles` — code, name, system flag, and active flag
- `permissions` — stable permission codes
- `user_roles` — assignments of users to roles
- `role_permissions` — a permission code and one scope: `ALL`, `TEAM`, `OWN`, `ASSIGNED`, `LINKED`, or `NONE`
- `teams` and `team_members` — one team per user
- `audit_logs` — append-only history

Four built-in roles are system roles and cannot be renamed, edited, or deactivated: `ADMIN`, `SALES_MANAGER`, `SALES_EXECUTIVE`, and `SERVICE_EXECUTIVE`. Custom roles can be created and granted only the scopes the permission registry allows. Permission checks read the database on each request. Changing a user's role invalidates that user's existing token.

There is one organization profile. There is no tenant table.

## 3. CRM records

Migrations `006` through `024` add the organization profile, accounts, contacts, projects, enquiries, catalogue and tax masters, opportunities, activities, tasks, quotations, notifications, complaints, visits, product interests, competitor observations, and document metadata. Document rows record the file type and size. File bytes are not stored. The storage provider in the API is a mock, and downloads of those rows are refused. Private object storage is not connected.

`pnpm run db:seed` inserts development reference data only when `NODE_ENV=development`. It does not create tables and it refuses to run in any other environment.

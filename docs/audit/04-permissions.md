# Role and permission matrix

Date: 2026-11-25. Scopes are the built-in grants in `apps/api/tests/fixtures/builtin-role-grants.json`, plus `roles.read` and `roles.write`, which migration `025_dynamic_roles.sql` grants to `ADMIN` at `ALL` only. A missing grant is `NONE` and the route returns 403.

Scopes: `ALL` organization, `TEAM` the caller's team, `OWN` records the caller owns, `LINKED` records tied to an assigned complaint, visit, or task (or, for complaints, the account owner), `ASSIGNED` the assignee, `NONE` no rows.

There is no separate export or delete permission. Deactivation is the delete equivalent for accounts, contacts, projects, and users. Report download is the same as `reports.read`. Quotation approval is `quotations.approve`.

| Permission | Admin | Sales Manager | Sales Executive | Service Executive |
| --- | --- | --- | --- | --- |
| accounts.read | ALL | TEAM | OWN | LINKED |
| accounts.write | ALL | TEAM | OWN | NONE |
| accounts.deactivate | ALL | TEAM | NONE | NONE |
| contacts.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | LINKED / NONE |
| contacts.deactivate | ALL | TEAM | NONE | NONE |
| projects.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | LINKED / NONE |
| projects.deactivate | ALL | TEAM | NONE | NONE |
| enquiries.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | NONE / NONE |
| opportunities.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | NONE / NONE |
| quotations.read | ALL | TEAM | OWN | NONE |
| quotations.write | ALL | NONE | OWN | NONE |
| quotations.approve | ALL | TEAM | NONE | NONE |
| activities.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | ASSIGNED / ASSIGNED |
| tasks.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | ASSIGNED / ASSIGNED |
| visits.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | ASSIGNED / ASSIGNED |
| complaints.read | ALL | TEAM | LINKED | ASSIGNED |
| complaints.write | ALL | NONE | NONE | ASSIGNED |
| complaints.close | ALL | NONE | NONE | NONE |
| product_interest.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | NONE / NONE |
| competitor_intel.read / write | ALL / ALL | TEAM / TEAM | OWN / OWN | NONE / NONE |
| products.read | ALL | ALL | ALL | ALL |
| products.write | ALL | NONE | NONE | NONE |
| reports.read | ALL | TEAM | OWN | ASSIGNED |
| notifications.read | OWN | OWN | OWN | OWN |
| masters.read | ALL | ALL | ALL | ALL |
| masters.write | ALL | NONE | NONE | NONE |
| users.read / write / activate | ALL | NONE | NONE | NONE |
| roles.read / roles.write / roles.assign | ALL | NONE | NONE | NONE |
| teams.view | ALL | TEAM | OWN | OWN |
| teams.manage | ALL | NONE | NONE | NONE |
| audit.read | ALL | NONE | NONE | NONE |
| profile.read / profile.update / password.change | OWN | OWN | OWN | OWN |

Custom roles can store any scope the registry allows for that permission. An administrator cannot assign a permission or a wider scope than they hold. Built-in roles cannot be edited. The web shell uses the same grant codes. The API still checks them.

This session did not sign in as each role. The matrix is the stored grant file and migration `025`, not a fresh database query. Live enforcement remains BLOCKED until `crm_accept_phase1` is reachable.

# Security audit

Date: 2026-11-25. Review of the current middleware and handlers. No penetration test was run.

## Controls that are in the source

- Helmet and CORS are applied in `app.ts`. The JSON body parser is Express. Queries use bound parameters.
- A global API limiter and a five-failure authentication limiter share a PostgreSQL counter.
- Auth failures and database errors are mapped to public messages in `toPublicError`. Health does not return the database name. Unknown errors become "Internal server error". The server log keeps the underlying message.
- Passwords are not written to audit metadata. Contact audit metadata omits email, phone, WhatsApp, and notes. Document audit metadata omits file bytes.
- Authorization is the grant table, not the role name. Built-in roles cannot be edited. The last active administrator cannot be removed. A user cannot approve a quotation they created.
- Document download refuses mock rows, so a metadata row cannot be fetched as a file.
- The bearer token is the session secret in the browser. It was not printed in this audit.

## Findings

| ID | Severity | Finding | Change |
| --- | --- | --- | --- |
| SEC-01 | P3 | `GET /api/health` returns HTTP 500 when the database check throws. Monitors that expect 503 will not match. The body does not leak the driver error | Left as-is. Changing the status is a contract change for existing monitors |
| SEC-02 | P3 | Password reset cannot deliver a message. The token path exists and is not an open reset | Not implemented. Email delivery is not part of this build |
| SEC-03 | P2 | Document bytes are not stored. The UI says the upload is a simulation | Not changed. Adding storage would be a new subsystem |

No new secret was added. `.env` was not copied into the audit or the logs. Authentication and authorization were not bypassed.

Live checks for cross-user record access are BLOCKED until the acceptance database and a running API are available. The grant matrix and the `scopeClause` calls are the evidence that the checks exist in source.

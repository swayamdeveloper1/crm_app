# Database integrity audit

Date: 2026-11-25. This is a reading of migrations `001`–`025`. No migration was edited, applied, or rolled back. No catalog query was run, because the local database port was not confirmed. Live constraint checks are BLOCKED.

## Keys and safety rules present in the migrations

- UUID primary keys on CRM identity and business tables.
- Account, contact, project, enquiry, opportunity, quotation, and complaint numbers come from sequences, not from the client.
- Contacts and projects reference the parent account. Project and enquiry foreign keys that point at a contact or project also require the same account.
- Deactivation sets a status or `is_active` flag. It does not delete child history.
- Quotation revision copies lines onto a new row. The previous revision is not updated in place after submit.
- `004_audit_logs_append_only.sql` rejects UPDATE, DELETE, and TRUNCATE on `audit_logs`.
- Organization profile allows one row.
- One open enquiry follow-up and one open opportunity follow-up are partial unique indexes.
- One active primary contact per account is a partial unique index.
- Complaint SLA notices are recorded once per warning or breach.

## Transactions

Enquiry conversion, quotation create and revise, opportunity closure, and account or contact writes that touch more than one table run inside `executeTransaction`. Quotation totals are computed in that transaction and stored with the lines.

## Not claimed

Orphan counts, index usage, and the applied migration version on `crm_dev` or `crm_accept_phase1` were not queried in this session. Earlier notes said `001`–`025` were applied locally. That was not rechecked today.

No new migration was added. The quotation fix is application arithmetic. Existing stored totals were not rewritten.

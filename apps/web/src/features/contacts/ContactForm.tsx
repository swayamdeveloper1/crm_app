import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { collectPages } from '../../services/pages';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { AccountOption, BUYING_ROLES, Contact, ContactMatch, EMPTY_CONTACT } from './types';

type Fields = typeof EMPTY_CONTACT;

function fromContact(contact: Contact): Fields {
  return {
    accountId: contact.accountId,
    fullName: contact.fullName,
    designation: contact.designation ?? '',
    department: contact.department ?? '',
    email: contact.email ?? '',
    mobile: contact.mobile ?? '',
    whatsappNumber: contact.whatsappNumber ?? '',
    buyingRole: contact.buyingRole ?? '',
    isPrimary: contact.isPrimary,
    notes: contact.notes ?? ''
  };
}

export function ContactForm() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [fields, setFields] = useState<Fields>({ ...EMPTY_CONTACT, accountId: search.get('accountId') ?? '' });
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<ContactMatch[] | null>(null);
  const [warnings, setWarnings] = useState<ContactMatch[] | null>(null);
  const [override, setOverride] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const unsaved = useUnsavedChanges();

  useEffect(() => {
    collectPages<AccountOption>('/accounts?isActive=true&sort=displayName&direction=asc')
      .then((rows) => setAccounts(rows))
      .catch((err: unknown) => { setAccounts([]); setMessage(err instanceof Error ? err.message : 'Accounts could not be loaded'); });
  }, []);

  useEffect(() => {
    if (!id) return;
    apiRequest(`/contacts/${id}`)
      .then((res) => setFields(fromContact(res.data as Contact)))
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Contact could not be loaded'))
      .finally(() => setLoading(false));
  }, [id]);

  const set = (key: keyof Fields, value: string | boolean) => setFields((current) => ({ ...current, [key]: value }));

  const body = (reason?: string) => ({
    ...fields,
    buyingRole: fields.buyingRole || undefined,
    duplicateOverrideReason: reason || undefined,
    exceptContactId: id
  });

  const save = async (reason?: string) => {
    const res = await apiRequest(id ? `/contacts/${id}` : '/contacts', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(body(reason))
    });
    const saved = res.data as Contact;
    unsaved.clearDirty();
    navigate(`/dashboard/contacts/${saved.id}`, { state: { notice: id ? 'Contact updated.' : 'Contact created.' } });
  };

  const submit = async (event: FormEvent, reason?: string, allowSharedPhone = false) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setErrors({});
    try {
      const report = await apiRequest('/contacts/duplicates', { method: 'POST', body: JSON.stringify(body(reason)) });
      const found = report.data as { matches: ContactMatch[]; warnings: ContactMatch[] };
      if (found.matches.length > 0 && !reason) {
        setMatches(found.matches);
        setWarnings(found.warnings);
        return;
      }
      if (found.warnings.length > 0 && !allowSharedPhone && !reason) {
        setWarnings(found.warnings);
        setMatches(null);
        return;
      }
      await save(reason);
    } catch (err: unknown) {
      const error = err as Error & { status?: number; errors?: Record<string, string>; data?: { matches?: ContactMatch[] } };
      if (error.status === 409 && error.data?.matches) {
        setMatches(error.data.matches);
      } else if (error.errors) {
        setErrors(error.errors);
      } else {
        setMessage(error.message || 'The contact could not be saved');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="crm-card crm-skel" aria-busy="true" />;
  const knownAccount = accounts.some((account) => account.id === fields.accountId);

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/contacts">Contacts</Link> / {id ? 'Edit' : 'Add'}</p>
      <div className="crm-head"><div><h1>{id ? 'Edit contact' : 'Add contact'}</h1><p>The contact is stored on the selected account.</p></div></div>
      {message ? <div className="crm-card" role="alert" style={{ marginBottom: 16 }}>{message}</div> : null}
      <form className="form-stack" onChange={unsaved.markDirty} onSubmit={(event) => submit(event)}>
        <section className="crm-card">
          <h3>Contact details</h3>
          <div className="crm-grid g2">
            <Field label="Full name" required value={fields.fullName} error={errors.fullName} placeholder="Enter the contact person's full name" onChange={(value) => set('fullName', value)} />
            <label className="crm-field"><span>Account<abbr className="req" title="Required">*</abbr></span>
              <select value={fields.accountId} onChange={(event) => set('accountId', event.target.value)} aria-invalid={Boolean(errors.accountId)}>
                <option value="">Select an account</option>
                {!knownAccount && fields.accountId ? <option value={fields.accountId}>Current account</option> : null}
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.accountCode} · {account.displayName}</option>)}
              </select>
              {errors.accountId ? <span className="text-danger">{errors.accountId}</span> : null}
            </label>
            <Field label="Designation" value={fields.designation} error={errors.designation} onChange={(value) => set('designation', value)} />
            <Field label="Department" value={fields.department} error={errors.department} onChange={(value) => set('department', value)} />
          </div>
        </section>
        <section className="crm-card">
          <h3>Communication</h3>
          <div className="crm-grid g2">
            <Field label="Email" value={fields.email} error={errors.email} placeholder="e.g. contact@company.com" onChange={(value) => set('email', value)} />
            <Field label="Mobile" value={fields.mobile} error={errors.mobile} placeholder="Enter a mobile number with country code" onChange={(value) => set('mobile', value)} />
            <Field label="WhatsApp number" value={fields.whatsappNumber} error={errors.whatsappNumber} onChange={(value) => set('whatsappNumber', value)} />
          </div>
        </section>
        <section className="crm-card">
          <h3>Business relationship</h3>
          <div className="crm-grid g2">
            <label className="crm-field">Buying role
              <select value={fields.buyingRole} onChange={(event) => set('buyingRole', event.target.value)}>
                <option value="">No role recorded</option>
                {BUYING_ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              {errors.buyingRole ? <span className="text-danger">{errors.buyingRole}</span> : null}
            </label>
            <label className="crm-field">Primary contact
              <input type="checkbox" checked={fields.isPrimary} onChange={(event) => set('isPrimary', event.target.checked)} />
              This is the primary contact for the account
            </label>
          </div>
        </section>
        <section className="crm-card">
          <h3>Additional information</h3>
          <label className="crm-field">Notes
            <textarea value={fields.notes} placeholder="Add any useful notes about this contact" onChange={(event) => set('notes', event.target.value)} />
          </label>
          {errors.notes ? <p className="text-danger">{errors.notes}</p> : null}
        </section>
        <div className="crm-row">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save contact'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/contacts/${id}` : '/dashboard/contacts'} onClick={unsaved.guard}>Cancel</Link>
        </div>
      </form>
      {matches ? (
        <div className="crm-card" role="dialog" aria-labelledby="duplicate-title" style={{ marginTop: 16 }}>
          <h3 id="duplicate-title">Possible duplicate email</h3>
          <p>An active contact on this account already uses this email. Nothing has been saved.</p>
          <MatchList matches={matches} />
          {warnings && warnings.length > 0 ? <><p>A phone number on this form is also already used.</p><MatchList matches={warnings} /></> : null}
          <label className="crm-field">Reason for keeping this as a separate contact
            <textarea value={override} onChange={(event) => setOverride(event.target.value)} />
          </label>
          {errors.duplicateOverrideReason ? <p className="text-danger">{errors.duplicateOverrideReason}</p> : null}
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={saving} onClick={(event) => submit(event, override, true)}>Save as a separate contact</button>
            <button className="btn btn-outline" type="button" onClick={() => setMatches(null)}>Back to the form</button>
          </div>
        </div>
      ) : null}
      {!matches && warnings ? (
        <div className="crm-card" role="dialog" aria-labelledby="phone-title" style={{ marginTop: 16 }}>
          <h3 id="phone-title">Shared phone number</h3>
          <p>This mobile or WhatsApp number is already used by another contact on the account. People can share a company number. Nothing has been saved.</p>
          <MatchList matches={warnings} />
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={saving} onClick={(event) => submit(event, undefined, true)}>Save this contact</button>
            <button className="btn btn-outline" type="button" onClick={() => setWarnings(null)}>Back to the form</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function MatchList({ matches }: { matches: ContactMatch[] }) {
  return (
    <ul>
      {matches.map((match, index) => (
        <li key={match.id ?? index}>
          {match.hidden ? 'A contact you cannot open' : <Link to={`/dashboard/contacts/${match.id}`}>{match.fullName}</Link>}
          {' '}matched on {match.matchedOn.join(', ')}.
        </li>
      ))}
    </ul>
  );
}

function Field({ label, value, error, onChange, placeholder, required }: { label: string; value: string; error?: string; onChange: (value: string) => void; placeholder?: string; required?: boolean }) {
  return (
    <label className="crm-field">
      <span>{label}{required ? <abbr className="req" title="Required">*</abbr> : null}</span>
      <input value={value} placeholder={placeholder} required={required} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} />
      {error ? <span className="text-danger">{error}</span> : null}
    </label>
  );
}

import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { BUYING_ROLES } from '../contacts/types';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { Account, AccountMatch, EMPTY_ACCOUNT, OwnerChoice } from './types';

type AssociatedContact = { fullName: string; designation: string; email: string; mobile: string; buyingRole: string; isPrimary: boolean };

const EMPTY_ASSOCIATED: AssociatedContact = { fullName: '', designation: '', email: '', mobile: '', buyingRole: '', isPrimary: false };

function fromAccount(account: Account): Fields {
  return {
    legalName: account.legalName,
    displayName: account.displayName,
    accountType: account.accountType ?? '',
    accountTypeId: account.accountTypeId ?? '',
    industry: account.industry ?? '',
    industryId: account.industryId ?? '',
    website: account.website ?? '',
    gstNumber: account.gstNumber ?? '',
    primaryEmail: account.primaryEmail ?? '',
    primaryPhone: account.primaryPhone ?? '',
    alternatePhone: account.alternatePhone ?? '',
    billingLine1: account.billingLine1 ?? '',
    billingLine2: account.billingLine2 ?? '',
    shippingLine1: account.shippingLine1 ?? '',
    shippingLine2: account.shippingLine2 ?? '',
    city: account.city ?? '',
    state: account.state ?? '',
    postalCode: account.postalCode ?? '',
    countryCode: account.countryCode ?? '',
    notes: account.notes ?? '',
    ownerUserId: account.ownerUserId
  };
}

type Fields = typeof EMPTY_ACCOUNT;

export function AccountForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [fields, setFields] = useState<Fields>(EMPTY_ACCOUNT);
  const [associated, setAssociated] = useState<AssociatedContact[]>([{ ...EMPTY_ASSOCIATED }]);
  const [owners, setOwners] = useState<OwnerChoice[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [matches, setMatches] = useState<AccountMatch[] | null>(null);
  const [override, setOverride] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const unsaved = useUnsavedChanges();
  const [types, setTypes] = useState<Array<{ id: string; label: string; is_active: boolean }>>([]);
  const [industries, setIndustries] = useState<Array<{ id: string; label: string; is_active: boolean }>>([]);

  useEffect(() => {
    apiRequest('/accounts/owners')
      .then((res) => setOwners(res.data as OwnerChoice[]))
      .catch(() => setOwners([]));
    apiRequest('/accounts/classifications')
      .then((res) => {
        const lists = res.data as { accountTypes?: Array<{ id: string; label: string; is_active: boolean }>; industries?: Array<{ id: string; label: string; is_active: boolean }> };
        setTypes((lists.accountTypes ?? []).filter((row) => row.is_active));
        setIndustries((lists.industries ?? []).filter((row) => row.is_active));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!id) return;
    apiRequest(`/accounts/${id}`)
      .then((res) => {
        const account = res.data as Account;
        setFields(fromAccount(account));
      })
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : 'Account could not be loaded'))
      .finally(() => setLoading(false));
  }, [id]);

  const set = (key: keyof Fields, value: string) => setFields((current) => ({ ...current, [key]: value }));
  const selectedOwner = owners.find((owner) => owner.id === (fields.ownerUserId || user?.id));

  const submit = async (event: FormEvent, reason?: string) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setErrors({});
    const contacts = associated.filter((row) => row.fullName.trim() || row.designation.trim() || row.email.trim() || row.mobile.trim() || row.buyingRole || row.isPrimary);
    const body = {
      ...fields,
      ...(id ? {} : { contacts }),
      ownerUserId: fields.ownerUserId || undefined,
      duplicateOverrideReason: reason || undefined
    };
    try {
      const res = await apiRequest(id ? `/accounts/${id}` : '/accounts', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(body)
      });
      const saved = res.data as Account;
      unsaved.clearDirty();
      navigate(`/dashboard/accounts/${saved.id}`, { state: { notice: id ? 'Account updated.' : `Account ${saved.accountCode} created.` } });
    } catch (err: unknown) {
      const error = err as Error & { status?: number; errors?: Record<string, string>; data?: { matches?: AccountMatch[] } };
      if (error.status === 409 && error.data?.matches) {
        setMatches(error.data.matches);
      } else if (error.errors) {
        setErrors(error.errors);
      } else {
        setMessage(error.message || 'The account could not be saved');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="crm-card crm-skel" aria-busy="true" />;

  return (
    <>
      <p className="crumbs">Customers / Accounts</p>
      <div className="crm-head"><div><h1>{id ? 'Edit account' : 'Add account'}</h1><p>The account code is assigned when the account is saved.</p></div></div>
      {message ? <div className="crm-card" role="alert" style={{ marginBottom: 16 }}>{message}</div> : null}
      <form className="form-stack" onChange={unsaved.markDirty} onSubmit={(event) => submit(event)}>
        <section className="crm-card">
          <h3>Basic information</h3>
          <div className="crm-grid g2">
            <Field label="Legal name" required value={fields.legalName} error={errors.legalName} placeholder="Enter the registered company name" onChange={(value) => set('legalName', value)} />
            <Field label="Display name" required value={fields.displayName} error={errors.displayName} placeholder="Enter the company or customer name" onChange={(value) => set('displayName', value)} />
            <label className="crm-field">Account type
              <select value={fields.accountTypeId} onChange={(event) => {
                const chosen = types.find((row) => row.id === event.target.value);
                set('accountTypeId', event.target.value);
                set('accountType', chosen?.label ?? '');
              }}>
                <option value="">No account type</option>
                {types.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
              {fields.accountType && !fields.accountTypeId ? <span className="small muted">Current value: {fields.accountType}</span> : null}
            </label>
            <label className="crm-field">Industry
              <select value={fields.industryId} onChange={(event) => {
                const chosen = industries.find((row) => row.id === event.target.value);
                set('industryId', event.target.value);
                set('industry', chosen?.label ?? '');
              }}>
                <option value="">No industry</option>
                {industries.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
              {industries.length === 0 ? <span className="small muted">No industries are configured yet. An administrator can add them under Masters.</span> : null}
              {fields.industry && !fields.industryId ? <span className="small muted">Current value: {fields.industry}</span> : null}
            </label>
          </div>
        </section>
        <section className="crm-card">
          <h3>Company details</h3>
          <p className="small muted">Contact details used to reach this company. They stay on the account when it is later marked inactive.</p>
          <div className="crm-grid g2">
            <Field label="Website" value={fields.website} error={errors.website} placeholder="e.g. https://company.com" onChange={(value) => set('website', value)} />
            <Field label="GST number" value={fields.gstNumber} error={errors.gstNumber} placeholder="Enter the GST or tax number" onChange={(value) => set('gstNumber', value)} />
            <Field label="Email" value={fields.primaryEmail} error={errors.primaryEmail} placeholder="e.g. accounts@company.com" onChange={(value) => set('primaryEmail', value)} />
            <Field label="Phone" value={fields.primaryPhone} error={errors.primaryPhone} placeholder="Enter a phone number with country code" onChange={(value) => set('primaryPhone', value)} />
            <Field label="Alternate phone" value={fields.alternatePhone} error={errors.alternatePhone} placeholder="Optional second number" onChange={(value) => set('alternatePhone', value)} />
          </div>
        </section>
        {id ? null : (
          <section className="crm-card">
            <div className="crm-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Associated contacts</h3>
              <button className="btn btn-outline" type="button" onClick={() => setAssociated((current) => [...current, { ...EMPTY_ASSOCIATED }])}>+ Add contact</button>
            </div>
            <p className="small muted">These people are saved in Contacts and linked to this account.</p>
            <div className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {associated.map((row, index) => (
                <div className="crm-grid g2" key={index}>
                  <label className="crm-field">Contact name
                    <input value={row.fullName} placeholder="Enter the contact person's full name" onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, fullName: event.target.value } : item))} aria-invalid={Boolean(errors[`contacts.${index}.fullName`])} />
                  </label>
                  <label className="crm-field">Designation
                    <input value={row.designation} placeholder="e.g. Director" onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, designation: event.target.value } : item))} aria-invalid={Boolean(errors[`contacts.${index}.designation`])} />
                  </label>
                  <label className="crm-field">Email
                    <input value={row.email} placeholder="e.g. contact@company.com" onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, email: event.target.value } : item))} aria-invalid={Boolean(errors[`contacts.${index}.email`])} />
                  </label>
                  <label className="crm-field">Phone number
                    <input value={row.mobile} placeholder="Enter a mobile number with country code" onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, mobile: event.target.value } : item))} aria-invalid={Boolean(errors[`contacts.${index}.mobile`])} />
                  </label>
                  <label className="crm-field">Contact type
                    <select value={row.buyingRole} onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, buyingRole: event.target.value } : item))} aria-invalid={Boolean(errors[`contacts.${index}.buyingRole`])}>
                      <option value="">No type recorded</option>
                      {BUYING_ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                  <label className="crm-field">Primary contact
                    <input type="checkbox" checked={row.isPrimary} onChange={(event) => setAssociated((current) => current.map((item, itemIndex) => ({ ...item, isPrimary: itemIndex === index ? event.target.checked : event.target.checked ? false : item.isPrimary })))} />
                    Primary contact for this account
                  </label>
                  {associated.length > 1 ? <div><button className="btn btn-outline" type="button" onClick={() => setAssociated((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button></div> : null}
                  {errors[`contacts.${index}.fullName`] || errors[`contacts.${index}.designation`] || errors[`contacts.${index}.email`] || errors[`contacts.${index}.mobile`] || errors[`contacts.${index}.buyingRole`] ? <p className="text-danger">{errors[`contacts.${index}.fullName`] || errors[`contacts.${index}.designation`] || errors[`contacts.${index}.email`] || errors[`contacts.${index}.mobile`] || errors[`contacts.${index}.buyingRole`]}</p> : null}
                </div>
              ))}
            </div>
            {errors.contacts ? <p className="text-danger">{errors.contacts}</p> : null}
          </section>
        )}
        <section className="crm-card">
          <h3>Address information</h3>
          <div className="crm-grid g2">
            <Field label="Billing address" value={fields.billingLine1} error={errors.billingLine1} onChange={(value) => set('billingLine1', value)} />
            <Field label="Billing address line 2" value={fields.billingLine2} error={errors.billingLine2} onChange={(value) => set('billingLine2', value)} />
            <Field label="Shipping address" value={fields.shippingLine1} error={errors.shippingLine1} onChange={(value) => set('shippingLine1', value)} />
            <Field label="Shipping address line 2" value={fields.shippingLine2} error={errors.shippingLine2} onChange={(value) => set('shippingLine2', value)} />
            <Field label="City" value={fields.city} error={errors.city} placeholder="e.g. Ahmedabad" onChange={(value) => set('city', value)} />
            <Field label="State" value={fields.state} error={errors.state} placeholder="e.g. Gujarat" onChange={(value) => set('state', value)} />
            <Field label="Postal code" value={fields.postalCode} error={errors.postalCode} placeholder="Enter the postal or PIN code" onChange={(value) => set('postalCode', value)} />
            <Field label="Country code" value={fields.countryCode} error={errors.countryCode} onChange={(value) => set('countryCode', value)} />
          </div>
        </section>
        <section className="crm-card">
          <h3>Ownership</h3>
          {owners.length > 1 ? (
            <label className="crm-field">Owner
              <select value={fields.ownerUserId} onChange={(event) => set('ownerUserId', event.target.value)}>
                <option value="">Yourself</option>
                {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
              </select>
            </label>
          ) : <p>Owner: {user?.name}</p>}
          <p className="small muted">Team: {selectedOwner?.teamName || 'The owner’s current team'}</p>
          {errors.ownerUserId ? <p className="text-danger">{errors.ownerUserId}</p> : null}
        </section>
        <section className="crm-card">
          <h3>Additional information</h3>
          <label className="crm-field">Notes
            <textarea value={fields.notes} onChange={(event) => set('notes', event.target.value)} />
          </label>
          {errors.notes ? <p className="text-danger">{errors.notes}</p> : null}
        </section>
        <div className="crm-row">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save account'}</button>
          <Link className="btn btn-outline" to={id ? `/dashboard/accounts/${id}` : '/dashboard/accounts'} onClick={unsaved.guard}>Cancel</Link>
        </div>
      </form>
      {matches ? (
        <div className="crm-card" role="dialog" aria-labelledby="duplicate-title" style={{ marginTop: 16 }}>
          <h3 id="duplicate-title">Possible duplicate</h3>
          <p>Review the existing account before creating another. Nothing has been saved.</p>
          <ul>
            {matches.map((match, index) => (
              <li key={match.id ?? index}>
                {match.hidden ? 'An account you cannot open' : <Link to={`/dashboard/accounts/${match.id}`}>{match.accountCode} · {match.displayName}</Link>}
                {' '}matched on {match.matchedOn.join(', ')}.
              </li>
            ))}
          </ul>
          <label className="crm-field">Reason for keeping this as a separate account
            <textarea value={override} onChange={(event) => setOverride(event.target.value)} />
          </label>
          {errors.duplicateOverrideReason ? <p className="text-danger">{errors.duplicateOverrideReason}</p> : null}
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={saving} onClick={(event) => submit(event, override)}>Save as a separate account</button>
            <button className="btn btn-outline" type="button" onClick={() => setMatches(null)}>Back to the form</button>
          </div>
        </div>
      ) : null}
    </>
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

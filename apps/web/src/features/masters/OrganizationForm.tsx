import { FormEvent, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField } from '../../components/forms/InputField';

type Profile = {
  id: string;
  legalName: string;
  displayName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
  taxIdLabel: string | null;
  taxIdValue: string | null;
  secondaryTaxIdLabel: string | null;
  secondaryTaxIdValue: string | null;
  currencyCode: string;
  timezone: string;
  contactEmail: string;
  contactPhone: string;
  website: string | null;
};

const empty: Profile = {
  id: '',
  legalName: '',
  displayName: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  region: '',
  postalCode: '',
  countryCode: 'IN',
  taxIdLabel: '',
  taxIdValue: '',
  secondaryTaxIdLabel: '',
  secondaryTaxIdValue: '',
  currencyCode: 'INR',
  timezone: 'Asia/Kolkata',
  contactEmail: '',
  contactPhone: '',
  website: ''
};

const currencies = Intl.supportedValuesOf('currency');
const timeZones = Intl.supportedValuesOf('timeZone');

export function OrganizationForm() {
  const { user } = useAuth();
  const writable = can(user, 'masters.write');
  const [profile, setProfile] = useState<Profile>(empty);
  const [exists, setExists] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState('');

  useEffect(() => {
    apiRequest('/masters/organization')
      .then((res) => {
        if (res.data) {
          setProfile({ ...empty, ...(res.data as Profile) });
          setExists(true);
        }
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load the organization profile'))
      .finally(() => setLoading(false));
  }, []);

  const set = (key: keyof Profile) => (event: { target: { value: string } }) => {
    setProfile((current) => ({ ...current, [key]: event.target.value }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setFieldErrors({});
    setSaving(true);
    try {
      const method = exists ? 'PUT' : 'POST';
      const res = await apiRequest('/masters/organization', { method, body: JSON.stringify(profile) });
      setProfile({ ...empty, ...(res.data as Profile) });
      setExists(true);
      setSuccess(exists ? 'Organization profile updated.' : 'Organization profile created.');
    } catch (err) {
      const fielded = err as Error & { errors?: Record<string, string> };
      setFieldErrors(fielded.errors || {});
      setError(err instanceof Error ? err.message : 'Organization profile was not saved');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-sm text-muted">Loading organization profile...</div>;

  return (
    <Card title="Organization" subtitle="Business profile used by the CRM">
      {error && <div role="alert" className="mb-4 text-sm text-danger">{error}</div>}
      {success && <div role="status" className="mb-4 text-sm text-ok">{success}</div>}
      {!exists && (
        <p className="mb-4 text-sm text-muted">
          {writable ? 'No organization profile exists yet.' : 'No organization profile has been created.'}
        </p>
      )}
      {!writable && exists && <p className="mb-4 text-sm text-muted">You can view this profile. Only an administrator can change it.</p>}
      <form onSubmit={save} className="grid gap-6">
        <section className="grid gap-3 md:grid-cols-2">
          <h3 className="md:col-span-2 text-sm font-semibold text-brand">Business identity</h3>
          <InputField label="Legal name" value={profile.legalName} placeholder="Registered organization name" onChange={set('legalName')} error={fieldErrors.legalName} disabled={!writable} required={writable} />
          <InputField label="Display name" value={profile.displayName} placeholder="Name shown across the CRM" onChange={set('displayName')} error={fieldErrors.displayName} disabled={!writable} required={writable} />
        </section>
        <section className="grid gap-3 md:grid-cols-2">
          <h3 className="md:col-span-2 text-sm font-semibold text-brand">Address</h3>
          <InputField label="Address line 1" value={profile.addressLine1} onChange={set('addressLine1')} error={fieldErrors.addressLine1} disabled={!writable} required={writable} />
          <InputField label="Address line 2" value={profile.addressLine2 || ''} onChange={set('addressLine2')} error={fieldErrors.addressLine2} disabled={!writable} />
          <InputField label="City" value={profile.city} placeholder="e.g. Mumbai" onChange={set('city')} error={fieldErrors.city} disabled={!writable} required={writable} />
          <InputField label="State or region" value={profile.region} placeholder="e.g. Maharashtra" onChange={set('region')} error={fieldErrors.region} disabled={!writable} required={writable} />
          <InputField label="Postal code" value={profile.postalCode} placeholder="Enter the postal code" onChange={set('postalCode')} error={fieldErrors.postalCode} disabled={!writable} required={writable} />
          <InputField label="Country" value={profile.countryCode} onChange={set('countryCode')} error={fieldErrors.countryCode} hint="ISO code, such as IN" disabled={!writable} required={writable} maxLength={2} />
        </section>
        <section className="grid gap-3 md:grid-cols-2">
          <h3 className="md:col-span-2 text-sm font-semibold text-brand">Business and tax information</h3>
          <InputField label="Tax identifier label" value={profile.taxIdLabel || ''} onChange={set('taxIdLabel')} error={fieldErrors.taxIdLabel} hint="Examples: GSTIN, PAN" disabled={!writable} />
          <InputField label="Tax identifier" value={profile.taxIdValue || ''} onChange={set('taxIdValue')} error={fieldErrors.taxIdValue} disabled={!writable} />
          <InputField label="Second tax identifier label" value={profile.secondaryTaxIdLabel || ''} onChange={set('secondaryTaxIdLabel')} error={fieldErrors.secondaryTaxIdLabel} disabled={!writable} />
          <InputField label="Second tax identifier" value={profile.secondaryTaxIdValue || ''} onChange={set('secondaryTaxIdValue')} error={fieldErrors.secondaryTaxIdValue} disabled={!writable} />
          <label className="space-y-1.5 text-sm font-semibold text-brand">Currency
            <select className="field" value={profile.currencyCode} onChange={set('currencyCode')} disabled={!writable} required={writable}>
              <option value="">Select a currency</option>
              {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
            {fieldErrors.currencyCode && <p className="text-xs text-danger">{fieldErrors.currencyCode}</p>}
          </label>
          <label className="space-y-1.5 text-sm font-semibold text-brand">Timezone
            <select className="field" value={profile.timezone} onChange={set('timezone')} disabled={!writable} required={writable}>
              <option value="">Select a timezone</option>
              {timeZones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
            {fieldErrors.timezone && <p className="text-xs text-danger">{fieldErrors.timezone}</p>}
          </label>
        </section>
        <section className="grid gap-3 md:grid-cols-2">
          <h3 className="md:col-span-2 text-sm font-semibold text-brand">Contact information</h3>
          <InputField label="Business email" type="email" value={profile.contactEmail} placeholder="e.g. office@company.com" onChange={set('contactEmail')} error={fieldErrors.contactEmail} disabled={!writable} required={writable} />
          <InputField label="Business phone" value={profile.contactPhone} placeholder="Enter a phone number with country code" onChange={set('contactPhone')} error={fieldErrors.contactPhone} disabled={!writable} required={writable} />
          <InputField label="Website" value={profile.website || ''} placeholder="https://company.com" onChange={set('website')} error={fieldErrors.website} disabled={!writable} />
        </section>
        <section>
          <h3 className="text-sm font-semibold text-brand">Branding</h3>
          <p className="mt-2 text-sm text-muted">Logo storage is not available yet. A logo cannot be uploaded in this release.</p>
        </section>
        {writable && <Button type="submit" disabled={saving}>{saving ? 'Saving...' : exists ? 'Save changes' : 'Create profile'}</Button>}
      </form>
    </Card>
  );
}

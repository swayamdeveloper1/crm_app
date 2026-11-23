import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { BUYING_ROLES, Contact } from './types';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { ActivityHistory } from '../pipeline/ActivityHistory';

export function ContactDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [contact, setContact] = useState<Contact | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice ?? '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError('');
    apiRequest(`/contacts/${id}`)
      .then((res) => setContact(res.data as Contact))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Contact could not be loaded'));
  }, [id, attempt]);

  const deactivate = async () => {
    setBusy(true);
    try {
      const res = await apiRequest(`/contacts/${id}/deactivate`, { method: 'PATCH', body: JSON.stringify({}) });
      setContact(res.data as Contact);
      setConfirm(false);
      setNotice('Contact deactivated. The record is still here.');
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Contact could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div>;
  }
  if (!contact) return <div className="crm-card crm-skel" aria-busy="true" />;
  const role = BUYING_ROLES.find((item) => item.value === contact.buyingRole)?.label ?? '—';

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/contacts">Contacts</Link> / {contact.fullName}</p>
      <div className="crm-head">
        <div>
          <h1>{contact.fullName}</h1>
          <p>{contact.accountName}{contact.isPrimary ? ' · Primary' : ''}{contact.isActive ? '' : ' · inactive'}</p>
        </div>
        <div className="crm-row">
          {can(user, 'contacts.write') && contact.isActive ? <Link className="btn btn-outline" to={`/dashboard/contacts/${contact.id}/edit`}>Edit</Link> : null}
          {can(user, 'contacts.deactivate') && contact.isActive ? <button className="btn btn-outline" type="button" onClick={() => setConfirm(true)}>Deactivate</button> : null}
        </div>
      </div>
      {notice ? <div className="crm-card" role="status" style={{ marginBottom: 16 }}>{notice}</div> : null}
      <div className="crm-grid g2">
        <section className="crm-card">
          <h3>Contact</h3>
          <dl className="dl">
            <dt>Account</dt><dd><Link to={`/dashboard/accounts/${contact.accountId}`}>{contact.accountCode} · {contact.accountName}</Link></dd>
            <dt>Designation</dt><dd>{contact.designation || '—'}</dd>
            <dt>Department</dt><dd>{contact.department || '—'}</dd>
            <dt>Buying role</dt><dd>{role}</dd>
            <dt>Primary</dt><dd>{contact.isPrimary ? 'Yes' : 'No'}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Communication</h3>
          <dl className="dl">
            <dt>Email</dt><dd>{contact.email || '—'}</dd>
            <dt>Mobile</dt><dd>{contact.mobile || '—'}</dd>
            <dt>WhatsApp</dt><dd>{contact.whatsappNumber || '—'}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Record</h3>
          <dl className="dl">
            <dt>Status</dt><dd>{contact.isActive ? 'Active' : 'Inactive'}</dd>
            <dt>Created</dt><dd>{new Date(contact.createdAt).toLocaleString()}</dd>
            <dt>Updated</dt><dd>{new Date(contact.updatedAt).toLocaleString()}</dd>
          </dl>
        </section>
      </div>
      {contact.notes ? <section className="crm-card" style={{ marginTop: 16 }}><h3>Notes</h3><p>{contact.notes}</p></section> : null}
      {can(user, 'activities.read') ? <ActivityHistory accountId={contact.accountId} contactId={contact.id} /> : null}
      <DocumentsPanel parentType="CONTACT" parentId={contact.id} />
      {confirm ? (
        <div className="crm-card" role="dialog" aria-labelledby="deactivate-contact" style={{ marginTop: 16 }}>
          <h3 id="deactivate-contact">Deactivate this contact?</h3>
          <p>The contact stays on the account. It is not deleted, and the account stays unchanged.</p>
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={busy} onClick={deactivate}>Deactivate</button>
            <button className="btn btn-outline" type="button" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
      <button className="btn btn-outline" type="button" style={{ marginTop: 16 }} onClick={() => navigate('/dashboard/contacts')}>Back to contacts</button>
    </>
  );
}

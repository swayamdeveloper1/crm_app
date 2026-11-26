import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Enquiry, NEXT_STATUS, Reference } from './types';
import { ActivityHistory, FollowUpList } from '../pipeline/ActivityHistory';
import { formatMoney } from '../../lib/money';

export function EnquiryDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [enquiry, setEnquiry] = useState<Enquiry | null>(null);
  const [reasons, setReasons] = useState<Reference[]>([]);
  const [reasonId, setReasonId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice ?? '');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError('');
    apiRequest(`/enquiries/${id}`)
      .then((res) => setEnquiry(res.data as Enquiry))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Enquiry could not be loaded'));
    apiRequest('/enquiries/close-reasons').then((res) => setReasons(res.data as Reference[])).catch(() => setReasons([]));
  }, [id, attempt]);

  const changeStatus = async (status: string) => {
    if ((status === 'NOT_QUALIFIED' || status === 'CLOSED') && !reasonId) {
      setNotice('Choose a reason');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest(`/enquiries/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, closeReasonId: reasonId || null }) });
      setEnquiry(res.data as Enquiry);
      setNotice(`Status is now ${status}.`);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Status could not be changed');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div>;
  if (!enquiry) return <div className="crm-card crm-skel" aria-busy="true" />;
  const next = NEXT_STATUS[enquiry.status] ?? [];
  const needsReason = next.some((status) => status === 'NOT_QUALIFIED' || status === 'CLOSED');

  return (
    <>
      <p className="crumbs">Customers / Enquiries</p>
      <div className="crm-head">
        <div>
          <h1>{enquiry.enquiryNo}</h1>
          <p>{enquiry.title}</p>
        </div>
        <div className="crm-row">
          {can(user, 'enquiries.write') && next.length > 0 ? <Link className="btn btn-outline" to={`/dashboard/enquiries/${enquiry.id}/edit`}>Edit</Link> : null}
          {can(user, 'opportunities.write') && enquiry.status === 'QUALIFIED' ? <button className="btn btn-primary" type="button" disabled={busy} onClick={async () => { setBusy(true); try { const res = await apiRequest(`/opportunities/from-enquiry/${enquiry.id}`, { method: 'POST' }); const created = res.data as { id: string; opportunityNo: string }; navigate(`/dashboard/opportunities/${created.id}`); } catch (err: unknown) { setNotice(err instanceof Error ? err.message : 'The enquiry could not be converted'); } finally { setBusy(false); } }}>Convert to opportunity</button> : null}
          <button className="btn btn-outline" type="button" onClick={() => navigate('/dashboard/enquiries')}>Back</button>
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      <section className="crm-card">
        <h3>Details</h3>
        <p>Account: <Link to={`/dashboard/accounts/${enquiry.accountId}`}>{enquiry.accountCode} · {enquiry.accountName}</Link></p>
        <p>Contact: {enquiry.contactName ?? 'None'}</p>
        <p>Project: {enquiry.projectCode ? `${enquiry.projectCode} · ${enquiry.projectName}` : 'None'}</p>
        <p>Source: {enquiry.sourceLabel}</p>
        <p>Category: {enquiry.categoryLabel}</p>
        <p>Priority: {enquiry.priority}</p>
        <p>Owner: {enquiry.ownerName}</p>
        <p>Status: {enquiry.status}</p>
        <p>Received: {enquiry.receivedDate}</p>
        <p>Requested response: {enquiry.requestedResponseDate ?? 'None'}</p>
        <p>Next follow-up: {enquiry.nextFollowUpAt ? new Date(enquiry.nextFollowUpAt).toLocaleString() : enquiry.nextActionWaivedReason ?? 'None'}</p>
        <p>Close reason: {enquiry.closeReasonLabel ?? 'None'}</p>
        <p>Expected value: {enquiry.expectedValue ? formatMoney(enquiry.currencyCode, enquiry.expectedValue) : 'None'}</p>
        <h3>Requirement</h3>
        <p>{enquiry.requirement}</p>
        {enquiry.productInterest ? <p>Interest: {enquiry.productInterest}</p> : null}
      </section>
      {can(user, 'enquiries.write') && next.length > 0 ? (
        <section className="crm-card" style={{ marginTop: 16 }}>
          <h3>Status</h3>
          {needsReason ? (
            <label className="crm-field">Close reason
              <select aria-label="Close reason" value={reasonId} onChange={(event) => setReasonId(event.target.value)}>
                <option value="">Choose a reason</option>
                {reasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.label}</option>)}
              </select>
            </label>
          ) : null}
          <div className="crm-row">
            {next.map((status) => (
              <button key={status} className="btn btn-outline" type="button" disabled={busy} onClick={() => changeStatus(status)}>{status.replaceAll('_', ' ')}</button>
            ))}
          </div>
        </section>
      ) : null}
      {can(user, 'tasks.write') ? <p style={{ marginTop: 16 }}><Link className="btn btn-outline" to={`/dashboard/tasks/new?accountId=${enquiry.accountId}&enquiryId=${enquiry.id}`}>Add follow-up task</Link></p> : null}
      {can(user, 'tasks.read') ? <FollowUpList enquiryId={enquiry.id} /> : null}
      {can(user, 'activities.read') ? <ActivityHistory accountId={enquiry.accountId} enquiryId={enquiry.id} /> : null}
    </>
  );
}

import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';
import { Project } from './types';
import { DocumentsPanel } from '../documents/DocumentsPanel';
import { ActivityHistory } from '../pipeline/ActivityHistory';

const NEXT: Record<string, string[]> = {
  PLANNED: ['ACTIVE', 'ON_HOLD', 'CANCELLED'],
  ACTIVE: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['ACTIVE', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: []
};

export function ProjectDetail() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice ?? '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError('');
    apiRequest(`/projects/${id}`)
      .then((res) => setProject(res.data as Project))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Project could not be loaded'));
  }, [id, attempt]);

  const changeStatus = async (status: string) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/projects/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setProject(res.data as Project);
      setNotice(`Status is now ${status}.`);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Status could not be changed');
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    setBusy(true);
    try {
      const res = await apiRequest(`/projects/${id}/deactivate`, { method: 'PATCH', body: JSON.stringify({}) });
      setProject(res.data as Project);
      setConfirm(false);
      setNotice('Project deactivated. The record is still here.');
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Project could not be deactivated');
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return <div className="crm-card empty" role="alert"><p>{error}</p><button className="btn btn-outline" type="button" onClick={() => setAttempt((current) => current + 1)}>Try again</button></div>;
  }
  if (!project) return <div className="crm-card crm-skel" aria-busy="true" />;
  const next = NEXT[project.status] ?? [];

  return (
    <>
      <p className="crumbs"><Link to="/dashboard/projects">Projects</Link> / {project.projectCode}</p>
      <div className="crm-head">
        <div>
          <h1>{project.name}</h1>
          <p>{project.projectCode} · {project.status}{project.isActive ? '' : ' · inactive'}</p>
        </div>
        <div className="crm-row">
          {can(user, 'projects.write') && project.isActive ? <Link className="btn btn-outline" to={`/dashboard/projects/${project.id}/edit`}>Edit</Link> : null}
          {can(user, 'projects.deactivate') && project.isActive ? <button className="btn btn-outline" type="button" onClick={() => setConfirm(true)}>Deactivate</button> : null}
        </div>
      </div>
      {notice ? <div className="crm-card" role="status" style={{ marginBottom: 16 }}>{notice}</div> : null}
      {can(user, 'projects.write') && project.isActive && next.length > 0 ? (
        <div className="crm-row" style={{ marginBottom: 16 }}>
          {next.map((status) => <button key={status} className="btn btn-outline btn-sm" type="button" disabled={busy} onClick={() => changeStatus(status)}>Mark {status.toLowerCase().replace('_', ' ')}</button>)}
        </div>
      ) : null}
      <div className="crm-grid g2">
        <section className="crm-card">
          <h3>Project</h3>
          <dl className="dl">
            <dt>Code</dt><dd>{project.projectCode}</dd>
            <dt>Account</dt><dd><Link to={`/dashboard/accounts/${project.accountId}`}>{project.accountCode} · {project.accountName}</Link></dd>
            <dt>Primary contact</dt><dd>{project.contactName || '—'}</dd>
            <dt>Type</dt><dd>{project.projectType || '—'}</dd>
            <dt>Status</dt><dd>{project.status}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Ownership</h3>
          <dl className="dl">
            <dt>Owner</dt><dd>{project.ownerName}</dd>
            <dt>Team</dt><dd>{project.teamName || '—'}</dd>
            <dt>Created</dt><dd>{new Date(project.createdAt).toLocaleString()}</dd>
            <dt>Updated</dt><dd>{new Date(project.updatedAt).toLocaleString()}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Location</h3>
          <dl className="dl">
            <dt>Site</dt><dd>{project.siteAddress || '—'}</dd>
            <dt>City</dt><dd>{[project.city, project.state, project.postalCode, project.countryCode].filter(Boolean).join(', ') || '—'}</dd>
          </dl>
        </section>
        <section className="crm-card">
          <h3>Dates</h3>
          <dl className="dl">
            <dt>Start</dt><dd>{project.startDate || '—'}</dd>
            <dt>Expected end</dt><dd>{project.expectedEndDate || '—'}</dd>
            <dt>Actual end</dt><dd>{project.actualEndDate || '—'}</dd>
          </dl>
        </section>
      </div>
      {project.description ? <section className="crm-card" style={{ marginTop: 16 }}><h3>Description</h3><p>{project.description}</p></section> : null}
      {can(user, 'activities.read') ? <ActivityHistory accountId={project.accountId} projectId={project.id} /> : null}
      <DocumentsPanel parentType="PROJECT" parentId={project.id} />
      {confirm ? (
        <div className="crm-card" role="dialog" aria-labelledby="deactivate-project" style={{ marginTop: 16 }}>
          <h3 id="deactivate-project">Deactivate this project?</h3>
          <p>The project stays on the account with its history. It is not deleted.</p>
          <div className="crm-row">
            <button className="btn btn-primary" type="button" disabled={busy} onClick={deactivate}>Deactivate</button>
            <button className="btn btn-outline" type="button" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
      <button className="btn btn-outline" type="button" style={{ marginTop: 16 }} onClick={() => navigate('/dashboard/projects')}>Back to projects</button>
    </>
  );
}

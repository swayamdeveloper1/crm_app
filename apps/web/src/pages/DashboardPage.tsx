import { Link } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import { AdminDashboard } from '../features/dashboard/AdminDashboard';
import { StatsGrid } from '../features/dashboard/StatsGrid';
import { TeamPerformancePreview } from '../features/dashboard/TeamPerformancePreview';
import { useAuth } from '../hooks/useAuth';
import { can } from '../utils/permissions';

export function DashboardPage() {
  const { user } = useAuth();
  if (user?.roles?.includes('ADMIN')) return <AdminDashboard />;
  const isManager = user?.roles?.includes('SALES_MANAGER');
  const canAnalyze = isManager && can(user, 'reports.read');
  return (
    <>
      <p className="crumbs">Overview</p>
      <div className="crm-head">
        <div>
          <h1>{isManager ? 'Sales manager dashboard' : 'Dashboard'}</h1>
          <p>{isManager ? 'Monitor team pipeline and analyze sales executive performance from one place.' : 'Figures are counted from records you are allowed to see.'}</p>
        </div>
        {canAnalyze ? (
          <div className="rh-head-actions">
            <Link className="btn btn-primary" to="/dashboard/team-performance"><Trophy size={16} /> Executive performance</Link>
          </div>
        ) : null}
      </div>
      {canAnalyze ? <TeamPerformancePreview /> : null}
      <StatsGrid />
    </>
  );
}

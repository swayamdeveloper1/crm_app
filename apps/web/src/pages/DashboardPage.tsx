import { AdminDashboard } from '../features/dashboard/AdminDashboard';
import { StatsGrid } from '../features/dashboard/StatsGrid';
import { useAuth } from '../hooks/useAuth';

export function DashboardPage() {
  const { user } = useAuth();
  if (user?.roles?.includes('ADMIN')) return <AdminDashboard />;
  return (
    <>
      <p className="crumbs">Overview</p>
      <div className="crm-head">
        <div>
          <h1>Dashboard</h1>
          <p>Figures are counted from records you are allowed to see.</p>
        </div>
      </div>
      <StatsGrid />
    </>
  );
}

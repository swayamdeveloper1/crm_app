import { StatsGrid } from '../features/dashboard/StatsGrid';

export function DashboardPage() {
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

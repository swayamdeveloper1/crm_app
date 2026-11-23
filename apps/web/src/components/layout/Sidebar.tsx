import { NavLink } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { can } from '../../utils/permissions';

type SidebarProps = {
  open: boolean;
  onClose: () => void;
};

const links = [
  { label: 'Overview', path: '/dashboard' },
  { label: 'Users', path: '/dashboard/users', permission: 'users.read' },
  { label: 'Teams', path: '/dashboard/teams', permission: 'teams.view' },
  { label: 'Organization', path: '/dashboard/masters/organization', permission: 'masters.read' },
  { label: 'Password', path: '/account/password', permission: 'password.change' }
];

export function Sidebar({ open, onClose }: SidebarProps) {
  const { user } = useAuth();
  const visible = links.filter((link) => !link.permission || can(user, link.permission));

  return (
    <>
      {open && <button type="button" aria-label="Close navigation" className="fixed inset-0 z-20 bg-black/50 md:hidden" onClick={onClose} />}
      <aside className={`${open ? 'flex' : 'hidden'} md:flex sidebar-panel fixed md:static inset-y-0 left-0 z-30 w-64 max-w-[80vw] flex-col p-4 space-y-2 min-h-screen`}>
        <div className="text-xs font-semibold uppercase tracking-widest px-3 py-2" style={{ color: 'var(--accent)' }}>Navigation</div>
        {visible.map((link) => (
          <NavLink
            key={link.path}
            to={link.path}
            end={link.path === '/dashboard'}
            onClick={onClose}
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}
          >
            {link.label}
          </NavLink>
        ))}
      </aside>
    </>
  );
}

import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3, Building2, ClipboardList, Contact, Eye, FileText, FolderKanban, Inbox,
  LayoutDashboard, LayoutGrid, Library, LifeBuoy, MapPin, Menu, Moon, PanelLeft, PieChart, ScrollText,
  Shield, Sun, Target, Trophy, Users, UsersRound
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../app/theme';
import { can } from '../../utils/permissions';
import { APP_NAME } from '../../constants';
import Footer from '../../components/common/Footer';
import { NotificationCenter } from './NotificationCenter';

const SIDEBAR_KEY = 'crm.sidebar';

type Item = { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean; permission?: string };

const GROUPS: { label: string; items: Item[] }[] = [
  { label: 'Overview', items: [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/dashboard/team-performance', label: 'Executive Performance', icon: Trophy, permission: 'reports.read' }
  ] },
  { label: 'Customers', items: [
    { to: '/dashboard/accounts', label: 'Accounts', icon: Building2, permission: 'accounts.read' },
    { to: '/dashboard/contacts', label: 'Contacts', icon: Contact, permission: 'contacts.read' },
    { to: '/dashboard/projects', label: 'Projects', icon: FolderKanban, permission: 'projects.read' },
    { to: '/dashboard/enquiries', label: 'Enquiries', icon: Inbox, permission: 'enquiries.read' }
  ] },
  { label: 'Sales', items: [
    { to: '/dashboard/visits', label: 'Visits', icon: MapPin, permission: 'visits.read' },
    { to: '/dashboard/activities', label: 'Activities', icon: ClipboardList, permission: 'activities.read' },
    { to: '/dashboard/opportunities', label: 'Opportunities', icon: Target, permission: 'opportunities.read' },
    { to: '/dashboard/quotations', label: 'Quotations', icon: FileText, permission: 'quotations.read' },
    { to: '/dashboard/tasks', label: 'Follow-ups & Tasks', icon: ClipboardList, permission: 'tasks.read' }
  ] },
  { label: 'Service', items: [{ to: '/dashboard/complaints', label: 'Complaints & Service Requests', icon: LifeBuoy, permission: 'complaints.read' }] },
  { label: 'Insights', items: [
    { to: '/dashboard/product-interest', label: 'Product Interest', icon: LayoutGrid, permission: 'product_interest.read' },
    { to: '/dashboard/competitors', label: 'Competitor Intelligence', icon: Eye, permission: 'competitor_intel.read' },
    { to: '/dashboard/products', label: 'Product Catalogue', icon: PieChart, permission: 'products.read' },
    { to: '/dashboard/reports', label: 'Reports & Analytics', icon: BarChart3, permission: 'reports.read' }
  ] }
];

const ADMIN: Item[] = [
  { to: '/dashboard/masters/organization', label: 'Organization Profile', icon: Building2, permission: 'masters.read' },
  { to: '/dashboard/masters', label: 'Masters', icon: Library, permission: 'masters.read', end: true },
  { to: '/dashboard/users', label: 'Users', icon: Users, permission: 'users.read' },
  { to: '/dashboard/roles', label: 'Role Management', icon: Shield, permission: 'roles.read' },
  { to: '/dashboard/teams', label: 'Teams', icon: UsersRound, permission: 'teams.view' },
  { to: '/dashboard/audit', label: 'Audit Logs', icon: ScrollText, permission: 'audit.read' }
];

function readCollapsed() {
  return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
}

export function CrmShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const initials = (user?.name || 'U').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const adminItems = ADMIN.filter((item) => !item.permission || can(user, item.permission));

  useEffect(() => {
    setMobileOpen(false);
    setMenu(false);
  }, [location.pathname]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'open');
      return next;
    });
  };

  return (
    <div className={`crm ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'nav-open' : ''}`}>
      <aside className="crm-side" aria-label="Main navigation">
        <div className="crm-brand"><img className="crm-mark" src="/swayam-logo.png" alt="" /><div className="nav-text">{APP_NAME}<small>WORKSPACE</small></div></div>
        <nav className="crm-nav">
        {GROUPS.map((group) => {
          const items = group.items.filter((item) => !item.permission || can(user, item.permission));
          if (items.length === 0) return null;
          return (
          <div key={group.label}>
            <div className="crm-label">{group.label}</div>
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} title={item.label} className={({ isActive }) => (isActive ? 'active' : '')}>
                <item.icon size={18} aria-hidden="true" />
                <span className="nav-text">{item.label}</span>
              </NavLink>
            ))}
          </div>
          );
        })}
        {adminItems.length > 0 ? (
          <div>
            <div className="crm-label">Administration</div>
            {adminItems.map((item) => (
              <NavLink key={item.to} to={item.to} title={item.label} className={({ isActive }) => (isActive ? 'active' : '')}>
                <item.icon size={18} aria-hidden="true" />
                <span className="nav-text">{item.label}</span>
              </NavLink>
            ))}
          </div>
        ) : null}
        </nav>
        <div className="crm-foot nav-text">Signed in</div>
      </aside>
      <button className="crm-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
      <div className="crm-main">
        <header className="crm-top">
          <button className="crm-icon mobile-only" type="button" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}>
            <Menu size={18} />
          </button>
          <button className="crm-icon desktop-only" type="button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} onClick={toggleCollapsed}>
            <PanelLeft size={18} />
          </button>
          <div className="crm-actions">
            {can(user, 'notifications.read') ? <NotificationCenter /> : null}
            <button className="crm-icon" type="button" aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="crm-avatar">
              <button type="button" aria-label="Account menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)} style={{ color: '#fff', background: 'none', border: 'none', fontWeight: 700 }}>{initials}</button>
              {menu ? (
                <div className="crm-menu">
                  <div className="small muted" style={{ padding: '8px 10px' }}>{user?.name}</div>
                  <NavLink to="/account/password" onClick={() => setMenu(false)}>Change password</NavLink>
                  <button type="button" onClick={() => logout()}>Sign out</button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <main className="crm-content"><Outlet /></main>
        <div className="crm-foot-wrap"><Footer /></div>
      </div>
    </div>
  );
}

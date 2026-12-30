import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import {
  LayoutDashboard,
  Inbox,
  Users,
  Layers,
  Calendar,
  QrCode,
  Wallet,
  MessageSquare,
  FileText,
  BarChart3,
  Settings,
  ChevronRight,
  Menu,
  X,
  LogOut,
  Tablet,
  ExternalLink,
} from 'lucide-react';
import { can, todayIstLocal, type StaffUser } from './api';
import { BrandLogo } from '../components/BrandLogo';

export type ErpRouteId =
  | 'overview'
  | 'admissions'
  | 'members'
  | 'programmes'
  | 'calendar'
  | 'checkin'
  | 'finance'
  | 'communications'
  | 'documents'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: ErpRouteId; label: string; module: string; icon: FC<{ size?: number }> }> = [
  { id: 'overview', label: 'Overview', module: 'overview', icon: LayoutDashboard },
  { id: 'admissions', label: 'Admissions', module: 'admissions', icon: Inbox },
  { id: 'members', label: 'Members', module: 'members', icon: Users },
  { id: 'programmes', label: 'Programmes & plans', module: 'programmes', icon: Layers },
  { id: 'calendar', label: 'Calendar', module: 'calendar', icon: Calendar },
  { id: 'checkin', label: 'Check-in', module: 'checkin', icon: QrCode },
  { id: 'finance', label: 'Finance', module: 'finance', icon: Wallet },
  { id: 'communications', label: 'Communications', module: 'communications', icon: MessageSquare },
  { id: 'documents', label: 'Documents', module: 'documents', icon: FileText },
  { id: 'reports', label: 'Reports', module: 'reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', module: 'settings', icon: Settings },
];

interface ErpShellProps {
  user: StaffUser;
  activeRoute: ErpRouteId;
  sandboxSeeded: boolean;
  onNavigate: (route: ErpRouteId, search?: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

export const ErpShell: FC<ErpShellProps> = ({
  user,
  activeRoute,
  sandboxSeeded,
  onNavigate,
  onLogout,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [receptionMode, setReceptionMode] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => can(user, item.module, 'read'));
  const roleLabel = user.roles.map((r) => r.display_name).join(' · ') || 'Staff';

  const handleSelect = (route: ErpRouteId) => {
    setDrawerOpen(false);
    onNavigate(route);
  };

  return (
    <div className={`erp-root ${receptionMode ? 'erp-reception-mode' : ''}`}>
      <div
        className={`erp-drawer-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      <aside className={`erp-sidebar ${drawerOpen ? 'open' : ''}`} aria-label="Operations navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="erp-brand">
            <BrandLogo variant="on-dark" size="sidebar" />
          </div>
          <button
            type="button"
            className="erp-mobile-menu-btn"
            style={{ background: 'rgba(255,255,255,0.1)', color: '#FFF', borderColor: 'rgba(255,255,255,0.2)', marginBottom: 14 }}
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="erp-nav-section-label">Operations</div>
        <ul className="erp-nav-list">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`erp-nav-btn ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSelect(item.id)}
                >
                  <span className="erp-nav-btn-left">
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </span>
                  <ChevronRight size={15} aria-hidden="true" style={{ opacity: active ? 1 : 0.45 }} />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="erp-sidebar-footer">
          <div className="erp-role-label">{roleLabel}</div>
          <div className="erp-user-email" title={user.email}>{user.fullName}</div>
          {can(user, 'settings', 'read') && (
            <button type="button" className="erp-perm-link" onClick={() => handleSelect('settings')}>
              <span>View permissions</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </aside>

      <div className="erp-main-wrap">
        <header className="erp-topbar">
          <div className="erp-topbar-left">
            <button
              type="button"
              className="erp-mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={18} aria-hidden="true" />
            </button>
            <h1 className="erp-topbar-title">Pool operations</h1>
          </div>

          <div className="erp-topbar-meta">
            {sandboxSeeded && <span className="erp-sample-pill">SAMPLE DATA</span>}
            <span>{todayIstLocal()} · IST</span>
            {can(user, 'checkin', 'create') && (
              <button
                type="button"
                className={`erp-btn erp-btn-sm ${receptionMode ? 'erp-btn-aqua' : 'erp-btn-outline'}`}
                onClick={() => {
                  const next = !receptionMode;
                  setReceptionMode(next);
                  if (next) onNavigate('checkin');
                }}
              >
                <Tablet size={14} aria-hidden="true" />
                <span>{receptionMode ? 'Exit Reception' : 'Reception Mode'}</span>
              </button>
            )}
            <a href="/" className="erp-btn erp-btn-outline erp-btn-sm" style={{ textDecoration: 'none' }}>
              <ExternalLink size={13} aria-hidden="true" />
              <span>Site</span>
            </a>
            <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={onLogout}>
              <LogOut size={14} aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        <main className="erp-content">{children}</main>
      </div>
    </div>
  );
};

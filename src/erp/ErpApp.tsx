import { useState, useEffect, useCallback } from 'react';
import type { FC } from 'react';
import './erp.css';
import { can, erpFetch, type AuthStatusResponse, type FeatureFlags, type StaffUser } from './api';
import { ErpAuthGate } from './ErpAuthGate';
import { ErpShell, type ErpRouteId } from './ErpShell';
import { OverviewPage } from './pages/OverviewPage';
import { AdmissionsPage } from './pages/AdmissionsPage';
import { MembersPage } from './pages/MembersPage';
import { ProgrammesPage } from './pages/ProgrammesPage';
import { CalendarPage } from './pages/CalendarPage';
import { CheckinPage } from './pages/CheckinPage';
import { FinancePage } from './pages/FinancePage';
import { CommunicationsPage } from './pages/CommunicationsPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

const VALID_ROUTES: ErpRouteId[] = [
  'overview',
  'admissions',
  'members',
  'programmes',
  'calendar',
  'checkin',
  'finance',
  'communications',
  'documents',
  'reports',
  'settings',
];

function parseRoute(pathname: string): ErpRouteId {
  const seg = pathname.replace(/^\/staff\/?/, '').split('/')[0] || 'overview';
  return VALID_ROUTES.includes(seg as ErpRouteId) ? (seg as ErpRouteId) : 'overview';
}

interface ErpAppProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

export const ErpApp: FC<ErpAppProps> = ({ pathname, onNavigate }) => {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<StaffUser | null>(null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [sandboxSeeded, setSandboxSeeded] = useState(false);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlags>({
    ENABLE_CUSTOM_ROLES: true,
    ENABLE_ADMISSIONS_INBOX: true,
    ENABLE_AI_SUPPORT: true,
    ENABLE_CALENDLY: true,
    ENABLE_ONLINE_PAYMENTS: true,
    WHATSAPP_ATTENDANCE_REMINDER_SENDING: false,
  });

  const refreshAuth = useCallback(async () => {
    try {
      const status = await erpFetch<AuthStatusResponse>('/api/staff/auth/status');
      setNeedsBootstrap(status.needsBootstrap);
      setSandboxSeeded(status.sandboxSeeded);
      setUser(status.authenticated ? status.user : null);
      if (status.featureFlags) setFeatureFlags(status.featureFlags);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const navigateRoute = useCallback((route: ErpRouteId, search = '') => {
    const target = `/staff/${route}${search}`;
    onNavigate(target);
  }, [onNavigate]);

  const handleLogout = async () => {
    await erpFetch('/api/staff/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    onNavigate('/staff/login');
  };

  if (loading) {
    return (
      <div className="erp-auth-page" style={{ color: '#FFFFFF' }}>
        Loading Swimora Pool Operations…
      </div>
    );
  }

  if (!user || pathname.startsWith('/staff/accept-invite')) {
    return (
      <ErpAuthGate
        needsBootstrap={needsBootstrap}
        sandboxSeeded={sandboxSeeded}
        pathname={pathname}
        onAuthenticated={(u) => {
          setUser(u);
          setNeedsBootstrap(false);
          onNavigate('/staff/overview');
        }}
        onNavigate={onNavigate}
      />
    );
  }

  const activeRoute = parseRoute(pathname);
  const allowed = can(user, activeRoute, 'read');

  return (
    <ErpShell
      user={user}
      activeRoute={activeRoute}
      sandboxSeeded={sandboxSeeded}
      onNavigate={navigateRoute}
      onLogout={() => void handleLogout()}
    >
      {!allowed ? (
        <div className="erp-card">
          <h2 style={{ fontSize: '1.2rem', marginBottom: 8 }}>Access Restricted</h2>
          <p style={{ color: '#4A5B6C', fontSize: '0.92rem' }}>
            Your current role does not include permission to view <strong>{activeRoute}</strong>.
          </p>
          <button type="button" className="erp-btn erp-btn-outline" style={{ marginTop: 12 }} onClick={() => navigateRoute('overview')}>
            Back to Overview
          </button>
        </div>
      ) : (
        <>
          {activeRoute === 'overview' && <OverviewPage user={user} onNavigate={navigateRoute} />}
          {activeRoute === 'admissions' && <AdmissionsPage user={user} onNavigate={navigateRoute} />}
          {activeRoute === 'members' && <MembersPage user={user} />}
          {activeRoute === 'programmes' && <ProgrammesPage user={user} />}
          {activeRoute === 'calendar' && <CalendarPage user={user} />}
          {activeRoute === 'checkin' && <CheckinPage user={user} />}
          {activeRoute === 'finance' && <FinancePage user={user} featureFlags={featureFlags} />}
          {activeRoute === 'communications' && <CommunicationsPage user={user} />}
          {activeRoute === 'documents' && <DocumentsPage user={user} />}
          {activeRoute === 'reports' && <ReportsPage user={user} />}
          {activeRoute === 'settings' && <SettingsPage user={user} featureFlags={featureFlags} />}
        </>
      )}
    </ErpShell>
  );
};

export default ErpApp;

import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { Lock, ArrowLeft } from 'lucide-react';
import { erpFetch, type StaffUser } from './api';
import { BrandLogo } from '../components/BrandLogo';

interface ErpAuthGateProps {
  needsBootstrap: boolean;
  sandboxSeeded: boolean;
  pathname: string;
  onAuthenticated: (user: StaffUser) => void;
  onNavigate: (path: string) => void;
}

export const ErpAuthGate: FC<ErpAuthGateProps> = ({
  needsBootstrap,
  sandboxSeeded,
  pathname,
  onAuthenticated,
  onNavigate,
}) => {
  const isInvite = pathname.startsWith('/staff/accept-invite');
  const inviteTokenFromUrl = new URLSearchParams(window.location.search).get('token') || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [inviteToken, setInviteToken] = useState(inviteTokenFromUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await erpFetch<{ user: StaffUser }>('/api/staff/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await erpFetch('/api/staff/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ setupToken, fullName, email, password }),
      });
      const loginRes = await erpFetch<{ user: StaffUser }>('/api/staff/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(loginRes.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await erpFetch('/api/staff/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: inviteToken, password }),
      });
      setNotice('Invitation accepted! Please sign in with your email and new password.');
      onNavigate('/staff/login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="erp-auth-page">
      <div className="erp-auth-card">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 18 }}>
          <BrandLogo variant="on-light" size="auth" />
          <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#0A7ECE', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            Pool Operations ERP
          </div>
        </div>

        {error && <div className="erp-alert erp-alert-err" role="alert">{error}</div>}
        {notice && <div className="erp-alert erp-alert-ok" role="status">{notice}</div>}

        {isInvite ? (
          <form onSubmit={handleAcceptInvite}>
            <h1 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Accept Staff Invitation</h1>
            <p style={{ fontSize: '0.86rem', color: '#4A5B6C', marginBottom: 16 }}>
              Set a strong password (10+ characters) to activate your account.
            </p>
            <div className="erp-field">
              <label htmlFor="inv-token">Invitation Token</label>
              <input id="inv-token" className="erp-input" value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} required />
            </div>
            <div className="erp-field">
              <label htmlFor="inv-pwd">New Password</label>
              <input id="inv-pwd" type="password" className="erp-input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required />
            </div>
            <button type="submit" className="erp-btn erp-btn-aqua" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'Activating…' : 'Activate Account'}
            </button>
          </form>
        ) : needsBootstrap ? (
          <form onSubmit={handleBootstrap}>
            <h1 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Initial Super Admin Setup</h1>
            <p style={{ fontSize: '0.86rem', color: '#4A5B6C', marginBottom: 16 }}>
              No staff accounts exist yet. Enter the one-time setup token printed by the server to create the first Super Admin.
            </p>
            <div className="erp-field">
              <label htmlFor="boot-token">One-time Setup Token</label>
              <input id="boot-token" className="erp-input" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} required />
            </div>
            <div className="erp-field">
              <label htmlFor="boot-name">Full Name</label>
              <input id="boot-name" className="erp-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            <div className="erp-field">
              <label htmlFor="boot-email">Email</label>
              <input id="boot-email" type="email" className="erp-input" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="erp-field">
              <label htmlFor="boot-pwd">Password (10+ characters)</label>
              <input id="boot-pwd" type="password" className="erp-input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required />
            </div>
            <button type="submit" className="erp-btn erp-btn-aqua" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'Creating…' : 'Create Super Admin'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin}>
            <h1 style={{ fontSize: '1.25rem', marginBottom: 6 }}>Staff Sign In</h1>
            <p style={{ fontSize: '0.86rem', color: '#4A5B6C', marginBottom: 16 }}>
              Sign in with your named Swimora staff account. Never share logins.
            </p>
            {sandboxSeeded && (
              <div className="erp-alert erp-alert-info" style={{ fontSize: '0.8rem' }}>
                <strong>Local Sandbox Mode:</strong> Synthetic sample data loaded. Use your configured development account credentials (no default passwords are shipped in production).
              </div>
            )}
            <div className="erp-field">
              <label htmlFor="staff-email">Email address</label>
              <input id="staff-email" type="email" autoComplete="username" className="erp-input" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="erp-field">
              <label htmlFor="staff-password">Password</label>
              <input id="staff-password" type="password" autoComplete="current-password" className="erp-input" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <button type="submit" className="erp-btn erp-btn-aqua" style={{ width: '100%', marginTop: 6 }} disabled={busy}>
              <Lock size={15} aria-hidden="true" />
              <span>{busy ? 'Signing in…' : 'Sign In'}</span>
            </button>
          </form>
        )}

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <a href="/" className="erp-btn erp-btn-outline erp-btn-sm" style={{ textDecoration: 'none' }}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Public website</span>
          </a>
          <span style={{ fontSize: '0.75rem', color: '#64748B' }}>Asia/Kolkata (IST)</span>
        </div>
      </div>
    </div>
  );
};

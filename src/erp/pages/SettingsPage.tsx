import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { Shield, RefreshCw } from 'lucide-react';
import { can, erpFetch, formatIstShort, type FeatureFlags, type StaffUser } from '../api';

interface SettingsData {
  settings: Record<string, unknown>;
  featureFlags: FeatureFlags;
  providers: Record<string, { mode: string; configured: boolean; [k: string]: unknown }>;
  users: Array<{ id: string; email: string; fullName: string; isActive: boolean; roles: Array<{ id: string; name: string; display_name: string }> }>;
  roles: Array<{ id: string; name: string; displayName: string; isProtected: boolean; userCount: number; permissions: Array<{ module: string; action: string; scope: string }> }>;
  auditEvents: Array<{ id: string; actor_email: string | null; action: string; entity_type: string; reason: string | null; created_at_utc: string }>;
}

export const SettingsPage: FC<{ user: StaffUser; featureFlags: FeatureFlags }> = ({ user, featureFlags }) => {
  const [tab, setTab] = useState<'roles' | 'users' | 'providers' | 'audit'>('roles');
  const [data, setData] = useState<SettingsData | null>(null);
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRoleId, setInvRoleId] = useState('');
  const [inviteResult, setInviteResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await erpFetch<SettingsData>('/api/staff/settings');
      setData(res);
      if (!invRoleId && res.roles.length > 0) setInvRoleId(res.roles.find((r) => r.name === 'reception')?.id || res.roles[0].id);
    } catch (e) { setError((e as Error).message); }
  }, [invRoleId]);

  useEffect(() => { void load(); }, [load]);

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await erpFetch<{ inviteUrl: string }>('/api/staff/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: invEmail, fullName: invName, roleId: invRoleId }),
      });
      setInviteResult(`Invitation created: ${res.inviteUrl}`);
      setInvEmail('');
      setInvName('');
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Settings, roles &amp; security</h2>
          <p className="erp-page-sub">Server-enforced RBAC with masked provider credentials and immutable audit log.</p>
        </div>
        <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /><span>Refresh</span></button>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {inviteResult && <div className="erp-alert erp-alert-ok">{inviteResult}</div>}

      <div className="erp-tabs">
        <button type="button" className={`erp-tab ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>Roles &amp; Permissions</button>
        <button type="button" className={`erp-tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>Staff Accounts</button>
        <button type="button" className={`erp-tab ${tab === 'providers' ? 'active' : ''}`} onClick={() => setTab('providers')}>Providers &amp; Flags</button>
        {can(user, 'settings', 'configure') && (
          <button type="button" className={`erp-tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>Audit Log</button>
        )}
      </div>

      {tab === 'roles' && (
        <div className="erp-grid-2">
          {(data?.roles || []).map((r) => (
            <div key={r.id} className="erp-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: '1.02rem' }}>
                  <Shield size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: '#0A7ECE' }} aria-hidden="true" />
                  {r.displayName}
                </strong>
                <span className={`erp-badge ${r.isProtected ? 'erp-badge-info' : 'erp-badge-muted'}`}>{r.userCount} users</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {r.permissions.map((p, idx) => (
                  <span key={idx} className="erp-badge erp-badge-muted" style={{ fontWeight: 500 }}>
                    {p.module}:{p.action} ({p.scope})
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <div>
          <div className="erp-card" style={{ marginBottom: 14 }}>
            <div className="erp-table-wrap"><table className="erp-table">
              <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th></tr></thead>
              <tbody>
                {(data?.users || []).map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.fullName}</strong></td>
                    <td>{u.email}</td>
                    <td>{u.roles.map((r) => <span key={r.id} className="erp-badge erp-badge-info" style={{ marginRight: 4 }}>{r.display_name}</span>)}</td>
                    <td><span className={`erp-badge ${u.isActive ? 'erp-badge-ok' : 'erp-badge-err'}`}>{u.isActive ? 'Active' : 'Disabled'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>

          {can(user, 'settings', 'configure') && (
            <div className="erp-card" style={{ maxWidth: 540 }}>
              <h3 style={{ fontSize: '1rem', marginBottom: 10 }}>Invite Named Staff Account</h3>
              <form onSubmit={handleInvite}>
                <div className="erp-field"><label htmlFor="inv-name">Full Name</label><input id="inv-name" className="erp-input" value={invName} onChange={(e) => setInvName(e.target.value)} required /></div>
                <div className="erp-field"><label htmlFor="inv-email">Email</label><input id="inv-email" type="email" className="erp-input" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} required /></div>
                <div className="erp-field">
                  <label htmlFor="inv-role">Role</label>
                  <select id="inv-role" className="erp-select" value={invRoleId} onChange={(e) => setInvRoleId(e.target.value)}>
                    {(data?.roles || []).map((r) => <option key={r.id} value={r.id}>{r.displayName}</option>)}
                  </select>
                </div>
                <button type="submit" className="erp-btn erp-btn-aqua">Generate One-Time Invite</button>
              </form>
            </div>
          )}
        </div>
      )}

      {tab === 'providers' && (
        <div className="erp-grid-2">
          <div className="erp-card">
            <h3 style={{ fontSize: '1rem', marginBottom: 10 }}>Provider Health (Secrets Masked)</h3>
            {Object.entries(data?.providers || {}).map(([name, info]) => (
              <div key={name} style={{ padding: '10px 0', borderBottom: '1px solid #EEF2F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong style={{ textTransform: 'capitalize' }}>{name}</strong>
                  <div style={{ fontSize: '0.78rem', color: '#64748B' }}>Credentials masked on server</div>
                </div>
                <span className={`erp-badge ${info.configured ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{info.mode}</span>
              </div>
            ))}
          </div>

          <div className="erp-card">
            <h3 style={{ fontSize: '1rem', marginBottom: 10 }}>Switchable Feature Flags</h3>
            {Object.entries(featureFlags).map(([flag, val]) => (
              <div key={flag} style={{ padding: '8px 0', borderBottom: '1px solid #EEF2F6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <code style={{ fontSize: '0.8rem' }}>{flag}</code>
                <span className={`erp-badge ${val ? 'erp-badge-ok' : 'erp-badge-muted'}`}>{val ? 'Enabled' : 'Disabled'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Time (IST)</th><th>Actor</th><th>Action</th><th>Entity</th><th>Reason</th></tr></thead>
          <tbody>
            {(data?.auditEvents || []).map((ev) => (
              <tr key={ev.id}>
                <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>{formatIstShort(ev.created_at_utc)}</td>
                <td>{ev.actor_email || 'system'}</td>
                <td><span className="erp-badge erp-badge-info">{ev.action}</span></td>
                <td>{ev.entity_type}</td>
                <td>{ev.reason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}
    </div>
  );
};

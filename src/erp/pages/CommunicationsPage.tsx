import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { RefreshCw, Play } from 'lucide-react';
import { can, erpFetch, formatIstShort, type StaffUser } from '../api';

interface CommsData {
  providerMode: string;
  templates: Array<{ id: string; templateKey: string; displayName: string; version: number; bodyTemplate: string; isApproved: boolean }>;
  outbox: Array<{ id: string; templateKey: string; recipientName: string; recipientPhone: string | null; status: string; suppressionReason: string | null; attemptCount: number; lastError: string | null; createdAtUtc: string }>;
  consents: Array<{ id: string; fullName: string; phone: string | null; whatsappOptIn: boolean; followUpConsent: boolean; linkedMembers: string }>;
  reminderPreview: { cutoffDateLocal: string; intervalDays: number; sendingEnabled: boolean; candidates: Array<{ member_code: string; full_name: string; batch_name: string; last_missed_date: string }> };
}

export const CommunicationsPage: FC<{ user: StaffUser }> = ({ user }) => {
  const initTab = (new URLSearchParams(window.location.search).get('tab') as 'outbox' | 'templates' | 'consents' | 'announcements' | 'reminders') || 'outbox';
  const [tab, setTab] = useState(initTab);
  const [data, setData] = useState<CommsData | null>(null);
  const [annMessage, setAnnMessage] = useState('');
  const [previewCount, setPreviewCount] = useState<{ eligibleCount: number; suppressedCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await erpFetch<CommsData>('/api/staff/communications')); }
    catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleProcessOutbox = async () => {
    try {
      const res = await erpFetch<{ processed: number; sent: number; suppressed: number; failed: number }>('/api/staff/communications/process-outbox', { method: 'POST' });
      setNotice(`Worker processed ${res.processed}: ${res.sent} sent (sandbox), ${res.suppressed} suppressed, ${res.failed} failed.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleToggleConsent = async (id: string, nextWa: boolean) => {
    try {
      await erpFetch(`/api/staff/communications/consents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ whatsappOptIn: nextWa }),
      });
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handlePreviewAnnouncement = async () => {
    const res = await erpFetch<{ eligibleCount: number; suppressedCount: number }>('/api/staff/communications/announcements/preview', {
      method: 'POST',
      body: JSON.stringify({ audienceType: 'active_members' }),
    });
    setPreviewCount(res);
  };

  const handleQueueAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await erpFetch<{ queued: number; suppressedCount: number }>('/api/staff/communications/announcements', {
        method: 'POST',
        body: JSON.stringify({ audienceType: 'active_members', message: annMessage }),
      });
      setAnnMessage('');
      setPreviewCount(null);
      setNotice(`Queued announcement to ${res.queued} opted-in recipients (${res.suppressedCount} suppressed).`);
      await load();
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Communications &amp; WhatsApp</h2>
          <p className="erp-page-sub">Mode: <strong>{data?.providerMode || 'sandbox'}</strong>. No real WhatsApp messages are dispatched during local development.</p>
        </div>
        <div className="erp-actions-row">
          <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /><span>Refresh</span></button>
          {can(user, 'communications', 'approve') && (
            <button type="button" className="erp-btn erp-btn-aqua" onClick={() => void handleProcessOutbox()}>
              <Play size={15} aria-hidden="true" /><span>Run Outbox Worker</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div className="erp-tabs">
        <button type="button" className={`erp-tab ${tab === 'outbox' ? 'active' : ''}`} onClick={() => setTab('outbox')}>Outbox ({data?.outbox.length || 0})</button>
        <button type="button" className={`erp-tab ${tab === 'templates' ? 'active' : ''}`} onClick={() => setTab('templates')}>Templates</button>
        <button type="button" className={`erp-tab ${tab === 'consents' ? 'active' : ''}`} onClick={() => setTab('consents')}>Consent</button>
        <button type="button" className={`erp-tab ${tab === 'announcements' ? 'active' : ''}`} onClick={() => setTab('announcements')}>Announcements</button>
        <button type="button" className={`erp-tab ${tab === 'reminders' ? 'active' : ''}`} onClick={() => setTab('reminders')}>3–5 Day Rule</button>
      </div>

      {tab === 'outbox' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Template</th><th>Recipient</th><th>Status</th><th>Attempts</th><th>Note</th><th>Created (IST)</th></tr></thead>
          <tbody>
            {(data?.outbox || []).map((m) => (
              <tr key={m.id}>
                <td><code>{m.templateKey}</code></td>
                <td>{m.recipientName}<div style={{ fontSize: '0.78rem', color: '#64748B' }}>{m.recipientPhone || '—'}</div></td>
                <td><span className={`erp-badge ${m.status === 'sent' ? 'erp-badge-ok' : m.status === 'failed' ? 'erp-badge-err' : m.status === 'pending' ? 'erp-badge-warn' : 'erp-badge-muted'}`}>{m.status}</span></td>
                <td>{m.attemptCount}</td>
                <td style={{ fontSize: '0.82rem' }}>{m.suppressionReason || m.lastError || '—'}</td>
                <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{formatIstShort(m.createdAtUtc)}</td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}

      {tab === 'templates' && (
        <div className="erp-grid-2">
          {(data?.templates || []).map((t) => (
            <div key={t.id} className="erp-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <strong>{t.displayName}</strong>
                <span className="erp-badge erp-badge-ok">v{t.version}</span>
              </div>
              <div style={{ fontSize: '0.76rem', color: '#64748B', marginBottom: 8 }}>Key: <code>{t.templateKey}</code></div>
              <p style={{ fontSize: '0.88rem', color: '#232323', margin: 0 }}>{t.bodyTemplate}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'consents' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Contact</th><th>Linked Members</th><th>WhatsApp Opt-in</th><th>Toggle</th></tr></thead>
          <tbody>
            {(data?.consents || []).map((c) => (
              <tr key={c.id}>
                <td><strong>{c.fullName}</strong><div style={{ fontSize: '0.78rem', color: '#64748B' }}>{c.phone || '—'}</div></td>
                <td>{c.linkedMembers || '—'}</td>
                <td><span className={`erp-badge ${c.whatsappOptIn ? 'erp-badge-ok' : 'erp-badge-err'}`}>{c.whatsappOptIn ? 'Opted in' : 'Opted out'}</span></td>
                <td>
                  {can(user, 'communications', 'edit') && (
                    <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => void handleToggleConsent(c.id, !c.whatsappOptIn)}>
                      {c.whatsappOptIn ? 'Opt out' : 'Opt in'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}

      {tab === 'announcements' && (
        <div className="erp-card" style={{ maxWidth: 640 }}>
          <form onSubmit={handleQueueAnnouncement}>
            <div className="erp-field">
              <label htmlFor="ann-msg">Announcement message (sent to opted-in active members/guardians)</label>
              <textarea id="ann-msg" className="erp-textarea" value={annMessage} onChange={(e) => setAnnMessage(e.target.value)} required />
            </div>
            {previewCount && (
              <div className="erp-alert erp-alert-info">
                Audience preview: <strong>{previewCount.eligibleCount}</strong> opted-in recipients eligible, <strong>{previewCount.suppressedCount}</strong> opted-out/missing phone suppressed.
              </div>
            )}
            <div className="erp-actions-row">
              <button type="button" className="erp-btn erp-btn-outline" onClick={() => void handlePreviewAnnouncement()}>Preview Audience</button>
              {can(user, 'communications', 'approve') && (
                <button type="submit" className="erp-btn erp-btn-aqua">Queue Announcement</button>
              )}
            </div>
          </form>
        </div>
      )}

      {tab === 'reminders' && (
        <div className="erp-card">
          <div className="erp-alert erp-alert-warn">
            <strong>Sending disabled pending Swimora business decision:</strong> Confirm whether the 3–5 day interval means absence after a missed eligible session (excluding closures, pauses, and cancellations) or another rule.
          </div>
          <p style={{ fontSize: '0.9rem' }}>Current interval: <strong>{data?.reminderPreview.intervalDays || 3} days</strong> · Candidates matching draft rule: <strong>{data?.reminderPreview.candidates.length || 0}</strong></p>
        </div>
      )}
    </div>
  );
};

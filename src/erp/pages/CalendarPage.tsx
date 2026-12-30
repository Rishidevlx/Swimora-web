import { useState, useEffect, useCallback } from 'react';
import type { FC } from 'react';
import { RefreshCw } from 'lucide-react';
import { can, erpFetch, type StaffUser } from '../api';

interface CalendarData {
  startDate: string;
  endDate: string;
  sessions: Array<{
    id: string;
    session_date_local: string;
    start_time_local: string;
    end_time_local: string;
    slot_group: string;
    batch_name: string;
    programme_name: string;
    trainer_name: string | null;
    resource_name: string | null;
    allocated_count: number;
    capacity: number;
    present_count: number;
    status: string;
  }>;
  closures: Array<{ id: string; title: string; closure_date_local: string; start_time_local: string; end_time_local: string; resource_name: string | null }>;
  corporateRequests: Array<{
    id: string;
    reference_id: string;
    organisation_name: string;
    coordinator_name: string;
    group_size: number;
    requested_date_local: string;
    start_time_local: string;
    end_time_local: string;
    resource_id: string | null;
    resource_name: string | null;
    status: string;
    exclusive_use: number;
  }>;
  consultations: Array<{ id: string; enquiry_ref: string | null; invitee_name: string | null; starts_at_utc: string | null; status: string }>;
}

export const CalendarPage: FC<{ user: StaffUser }> = ({ user }) => {
  const initTab = (new URLSearchParams(window.location.search).get('tab') as 'sessions' | 'corporate' | 'consultations') || 'sessions';
  const [tab, setTab] = useState<'sessions' | 'corporate' | 'consultations'>(initTab);
  const [slotFilter, setSlotFilter] = useState<'all' | 'morning' | 'evening'>('all');
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await erpFetch<CalendarData>(`/api/staff/calendar?slotFilter=${slotFilter}`);
      setData(res);
    } catch (e) { setError((e as Error).message); }
  }, [slotFilter]);

  useEffect(() => { void load(); }, [load]);

  const handleCorporateAction = async (id: string, action: 'hold' | 'confirm' | 'cancel' | 'complete', resourceId?: string | null) => {
    setError(null);
    try {
      await erpFetch(`/api/staff/corporate-requests/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, resourceId: resourceId || 'res-main-pool' }),
      });
      setNotice(`Corporate request ${action}ed.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Calendar &amp; resources</h2>
          <p className="erp-page-sub">Unified IST schedule for recurring classes, closures, corporate events, and Calendly consultations.</p>
        </div>
        <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div className="erp-tabs">
        <button type="button" className={`erp-tab ${tab === 'sessions' ? 'active' : ''}`} onClick={() => setTab('sessions')}>
          Sessions ({data?.sessions.length || 0})
        </button>
        {can(user, 'calendar', 'approve') && (
          <>
            <button type="button" className={`erp-tab ${tab === 'corporate' ? 'active' : ''}`} onClick={() => setTab('corporate')}>
              Corporate Requests ({data?.corporateRequests.length || 0})
            </button>
            <button type="button" className={`erp-tab ${tab === 'consultations' ? 'active' : ''}`} onClick={() => setTab('consultations')}>
              Calendly Consultations ({data?.consultations.length || 0})
            </button>
          </>
        )}
      </div>

      {tab === 'sessions' && (
        <div className="erp-card">
          <div className="erp-filter-bar">
            {(['all', 'morning', 'evening'] as const).map((f) => (
              <button key={f} type="button" className={`erp-btn erp-btn-sm ${slotFilter === f ? 'erp-btn-navy' : 'erp-btn-outline'}`} onClick={() => setSlotFilter(f)}>
                {f === 'all' ? 'All Slots' : f === 'morning' ? 'Morning' : 'Afternoon / Evening'}
              </button>
            ))}
          </div>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead><tr><th>Date</th><th>Time (IST)</th><th>Batch</th><th>Resource / Trainer</th><th>Seats</th><th>Present</th></tr></thead>
              <tbody>
                {(data?.sessions || []).slice(0, 40).map((s) => (
                  <tr key={s.id}>
                    <td>{s.session_date_local}</td>
                    <td>{s.start_time_local}–{s.end_time_local}</td>
                    <td><strong>{s.batch_name}</strong></td>
                    <td>{s.resource_name || '—'} · {s.trainer_name || '—'}</td>
                    <td><span className="erp-badge erp-badge-info">{s.allocated_count}/{s.capacity}</span></td>
                    <td>{s.present_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'corporate' && (
        <div className="erp-card">
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead><tr><th>Ref</th><th>Organisation</th><th>Date &amp; Time</th><th>Size</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {(data?.corporateRequests || []).map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.reference_id}</strong></td>
                    <td>{c.organisation_name}<div style={{ fontSize: '0.78rem', color: '#64748B' }}>{c.coordinator_name}</div></td>
                    <td>{c.requested_date_local} · {c.start_time_local}–{c.end_time_local}</td>
                    <td>{c.group_size}</td>
                    <td><span className={`erp-badge ${c.status === 'confirmed' ? 'erp-badge-ok' : c.status === 'held' ? 'erp-badge-info' : c.status === 'cancelled' ? 'erp-badge-err' : 'erp-badge-warn'}`}>{c.status}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {c.status === 'requested' && (
                          <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => void handleCorporateAction(c.id, 'hold', c.resource_id)}>Hold</button>
                        )}
                        {(c.status === 'requested' || c.status === 'held') && (
                          <button type="button" className="erp-btn erp-btn-aqua erp-btn-sm" onClick={() => void handleCorporateAction(c.id, 'confirm', c.resource_id)}>Confirm</button>
                        )}
                        {c.status !== 'cancelled' && c.status !== 'completed' && (
                          <button type="button" className="erp-btn erp-btn-danger erp-btn-sm" onClick={() => void handleCorporateAction(c.id, 'cancel')}>Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'consultations' && (
        <div className="erp-card">
          {(data?.consultations || []).length === 0 ? (
            <p style={{ color: '#64748B' }}>No Calendly consultations synchronized yet. Calls never allocate swimming class seats.</p>
          ) : (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead><tr><th>Enquiry Ref</th><th>Invitee</th><th>Time (UTC)</th><th>Status</th></tr></thead>
                <tbody>
                  {data?.consultations.map((co) => (
                    <tr key={co.id}>
                      <td>{co.enquiry_ref || 'Unlinked'}</td>
                      <td>{co.invitee_name || '—'}</td>
                      <td>{co.starts_at_utc || '—'}</td>
                      <td><span className={`erp-badge ${co.status === 'scheduled' ? 'erp-badge-ok' : co.status === 'needs_review' ? 'erp-badge-warn' : 'erp-badge-muted'}`}>{co.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

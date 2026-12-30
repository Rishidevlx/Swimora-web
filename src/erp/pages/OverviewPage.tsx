import { useState, useEffect } from 'react';
import type { FC } from 'react';
import { ChevronRight } from 'lucide-react';
import { can, erpFetch, formatInrMinor, formatIstShort, type StaffUser } from '../api';
import type { ErpRouteId } from '../ErpShell';

interface OverviewData {
  facilityDateLocal: string;
  facilityTimezone: string;
  kpis: {
    totalMembers: number;
    activeTerms: number;
    todayCheckIns: number;
    todaySessions: number;
    expiringSoon: number;
    outstandingMinor: number | null;
    openBalances: number | null;
  };
  todaySessions: Array<{
    id: string;
    start_time_local: string;
    end_time_local: string;
    capacity: number;
    batch_name: string;
    programme_name: string;
    seats_allocated: number;
    present_count: number;
  }>;
  needsAttention: {
    unassignedEnquiries: number;
    corporateRequests: number;
    checkinsToReview: number;
    remindersDue: number;
  };
  recentActivity: Array<{
    id: string;
    actor_email: string | null;
    action: string;
    entity_type: string;
    reason: string | null;
    created_at_utc: string;
  }>;
}

export const OverviewPage: FC<{
  user: StaffUser;
  onNavigate: (route: ErpRouteId, search?: string) => void;
}> = ({ user, onNavigate }) => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    erpFetch<OverviewData>('/api/staff/overview')
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <div className="erp-alert erp-alert-err">{error}</div>;
  if (!data) return <div className="erp-card">Loading today’s operations…</div>;

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Today at Swimora</h2>
          <p className="erp-page-sub">Facility date: {data.facilityDateLocal} ({data.facilityTimezone})</p>
        </div>
        <div className="erp-actions-row">
          {can(user, 'admissions', 'create') && (
            <button type="button" className="erp-btn erp-btn-outline" onClick={() => onNavigate('admissions', '?new=1')}>
              <span>New enquiry</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
          {can(user, 'checkin', 'create') && (
            <button type="button" className="erp-btn erp-btn-aqua" onClick={() => onNavigate('checkin')}>
              <span>QR check-in</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Cards matching Blueprint Page 1 */}
      <div className="erp-kpi-grid">
        <button type="button" className="erp-kpi-card" onClick={() => onNavigate('reports', '?type=members')}>
          <div className="erp-kpi-label">Members</div>
          <div className="erp-kpi-val">{data.kpis.totalMembers}</div>
          <div className="erp-kpi-sub">{data.kpis.activeTerms} active terms</div>
        </button>

        <button type="button" className="erp-kpi-card" onClick={() => onNavigate('reports', '?type=attendance')}>
          <div className="erp-kpi-label">Check-ins</div>
          <div className="erp-kpi-val">{data.kpis.todayCheckIns}</div>
          <div className="erp-kpi-sub">Across {data.kpis.todaySessions} sessions</div>
        </button>

        <button type="button" className="erp-kpi-card" onClick={() => onNavigate('reports', '?type=expiry')}>
          <div className="erp-kpi-label">Expiring soon</div>
          <div className="erp-kpi-val">{data.kpis.expiringSoon}</div>
          <div className="erp-kpi-sub">Next 7 days</div>
        </button>

        {data.kpis.outstandingMinor !== null ? (
          <button type="button" className="erp-kpi-card" onClick={() => onNavigate('finance')}>
            <div className="erp-kpi-label">Outstanding</div>
            <div className="erp-kpi-val">{formatInrMinor(data.kpis.outstandingMinor)}</div>
            <div className="erp-kpi-sub">{data.kpis.openBalances} open balances</div>
          </button>
        ) : (
          <button type="button" className="erp-kpi-card" onClick={() => onNavigate('calendar')}>
            <div className="erp-kpi-label">Today’s sessions</div>
            <div className="erp-kpi-val">{data.kpis.todaySessions}</div>
            <div className="erp-kpi-sub">Assigned view</div>
          </button>
        )}
      </div>

      {/* Middle Row: Today's Sessions + Needs Attention */}
      <div className="erp-grid-2-wide">
        <div className="erp-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ fontSize: '1.05rem', margin: 0 }}>Today’s sessions</h3>
            <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => onNavigate('calendar')}>
              <span>Calendar</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
          {data.todaySessions.length === 0 ? (
            <p style={{ color: '#64748B', fontSize: '0.9rem' }}>No scheduled sessions for today.</p>
          ) : (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Start</th>
                    <th>Programme</th>
                    <th>Seats</th>
                    <th>Present</th>
                  </tr>
                </thead>
                <tbody>
                  {data.todaySessions.map((s) => {
                    const isFull = s.seats_allocated >= s.capacity;
                    return (
                      <tr key={s.id}>
                        <td>{s.start_time_local}</td>
                        <td><strong>{s.programme_name}</strong></td>
                        <td>
                          <span className={`erp-badge ${isFull ? 'erp-badge-warn' : 'erp-badge-ok'}`}>
                            {s.seats_allocated}/{s.capacity}
                          </span>
                        </td>
                        <td><strong>{s.present_count}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="erp-card">
          <h3 style={{ fontSize: '1.05rem', margin: '0 0 12px' }}>Needs attention</h3>
          <div className="erp-attention-list">
            {can(user, 'admissions', 'read') && (
              <button type="button" className="erp-attention-item" onClick={() => onNavigate('admissions', '?status=new')}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="erp-count-pill">{String(data.needsAttention.unassignedEnquiries).padStart(2, '0')}</span>
                  <span>Unassigned enquiries</span>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
            {can(user, 'calendar', 'read') && (
              <button type="button" className="erp-attention-item" onClick={() => onNavigate('calendar', '?tab=corporate')}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="erp-count-pill">{String(data.needsAttention.corporateRequests).padStart(2, '0')}</span>
                  <span>Corporate requests</span>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
            {can(user, 'checkin', 'read') && (
              <button type="button" className="erp-attention-item" onClick={() => onNavigate('checkin', '?tab=review')}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="erp-count-pill">{String(data.needsAttention.checkinsToReview).padStart(2, '0')}</span>
                  <span>Check-ins to review</span>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
            {can(user, 'communications', 'read') && (
              <button type="button" className="erp-attention-item" onClick={() => onNavigate('communications', '?tab=outbox')}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="erp-count-pill">{String(data.needsAttention.remindersDue).padStart(2, '0')}</span>
                  <span>Outbox / reminders due</span>
                </span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="erp-card">
        <h3 style={{ fontSize: '1.05rem', margin: '0 0 12px' }}>Recent activity</h3>
        {data.recentActivity.length === 0 ? (
          <p style={{ color: '#64748B', fontSize: '0.9rem' }}>No recent actions recorded yet.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Time (IST)</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.recentActivity.map((ev) => (
                  <tr key={ev.id}>
                    <td style={{ whiteSpace: 'nowrap', color: '#4A5B6C' }}>{formatIstShort(ev.created_at_utc)}</td>
                    <td><span className="erp-badge erp-badge-info">{ev.action}</span></td>
                    <td>{ev.actor_email || 'system'}</td>
                    <td>{ev.reason || ev.entity_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

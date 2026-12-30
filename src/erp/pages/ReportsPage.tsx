import { useState, useEffect, useCallback } from 'react';
import type { FC } from 'react';
import { Download } from 'lucide-react';
import { can, erpFetch, formatInrMinor, todayIstLocal, type StaffUser } from '../api';

const REPORT_TYPES = [
  { id: 'members', label: 'Members' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'checkin_attempts', label: 'Check-in attempts' },
  { id: 'expiry', label: 'Expiry' },
  { id: 'payment_status', label: 'Payment status' },
  { id: 'batch_summary', label: 'Batch summary' },
];

interface ReportRes {
  reportType: string;
  totals: Record<string, unknown>;
  rows: Array<Record<string, unknown>>;
}

export const ReportsPage: FC<{ user: StaffUser }> = ({ user }) => {
  const params = new URLSearchParams(window.location.search);
  const initType = params.get('type') || 'members';
  const [reportType, setReportType] = useState(initType);
  const [startDate, setStartDate] = useState(params.get('startDate') || todayIstLocal());
  const [endDate, setEndDate] = useState(params.get('endDate') || todayIstLocal());
  const [report, setReport] = useState<ReportRes | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const qs = new URLSearchParams({ startDate, endDate }).toString();
    window.history.replaceState({}, '', `/staff/reports?type=${reportType}&${qs}`);
    try {
      setReport(await erpFetch<ReportRes>(`/api/staff/reports/${reportType}?${qs}`));
    } catch (e) { setError((e as Error).message); }
  }, [reportType, startDate, endDate]);

  useEffect(() => { void load(); }, [load]);

  const columns = report?.rows?.[0] ? Object.keys(report.rows[0]) : [];

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Reports &amp; reconciliation</h2>
          <p className="erp-page-sub">All six standard reports reconcile identically to Overview totals across IST date boundaries.</p>
        </div>
        {can(user, 'reports', 'export') && (
          <a
            href={`/api/staff/reports/${reportType}/export?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`}
            className="erp-btn erp-btn-outline"
            style={{ textDecoration: 'none' }}
          >
            <Download size={15} aria-hidden="true" />
            <span>Export CSV</span>
          </a>
        )}
      </div>

      <div className="erp-tabs">
        {REPORT_TYPES.filter((rt) => !(user.trainerId && !user.isSuperAdmin && rt.id === 'payment_status')).map((rt) => (
          <button key={rt.id} type="button" className={`erp-tab ${reportType === rt.id ? 'active' : ''}`} onClick={() => setReportType(rt.id)}>
            {rt.label}
          </button>
        ))}
      </div>

      <div className="erp-filter-bar">
        <label style={{ fontSize: '0.84rem', fontWeight: 600 }}>From (IST):</label>
        <input type="date" className="erp-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        <label style={{ fontSize: '0.84rem', fontWeight: 600 }}>To (IST):</label>
        <input type="date" className="erp-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}

      {report && (
        <div className="erp-card" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            {Object.entries(report.totals).map(([k, v]) => (
              <div key={k}>
                <div style={{ fontSize: '0.75rem', color: '#64748B', textTransform: 'uppercase', fontWeight: 700 }}>{k}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#0B1F3B' }}>
                  {k.toLowerCase().includes('minor') && typeof v === 'number'
                    ? formatInrMinor(v)
                    : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="erp-card">
        {!report ? <p>Loading report…</p> : report.rows.length === 0 ? (
          <p style={{ color: '#64748B' }}>No rows match the selected filters.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead><tr>{columns.map((col) => <th key={col}>{col}</th>)}</tr></thead>
              <tbody>
                {report.rows.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((col) => <td key={col}>{row[col] === null || row[col] === undefined ? '—' : String(row[col])}</td>)}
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

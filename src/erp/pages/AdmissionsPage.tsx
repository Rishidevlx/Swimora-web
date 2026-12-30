import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { Plus, RefreshCw, UserCheck } from 'lucide-react';
import { can, erpFetch, formatIstShort, type StaffUser } from '../api';
import type { ErpRouteId } from '../ErpShell';

interface EnquiryRow {
  id: string;
  referenceId: string;
  fullName: string;
  guardianName: string | null;
  contactNumber: string;
  email: string | null;
  programmeId: string;
  preferredSession: string;
  sourcePage: string;
  status: string;
  ownerUserId: string | null;
  ownerName: string | null;
  whatsappConsent: boolean;
  possibleDuplicates: number;
  scheduledCalls: number;
  createdAtUtc: string;
}

interface AdmissionsRes {
  total: number;
  countsByStatus: Record<string, number>;
  enquiries: EnquiryRow[];
}

const STATUS_TABS = [
  { id: '', label: 'All' },
  { id: 'new', label: 'New' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'callback_due', label: 'Callback due' },
  { id: 'booked', label: 'Booked' },
  { id: 'converted', label: 'Converted' },
  { id: 'closed', label: 'Closed' },
];

export const AdmissionsPage: FC<{
  user: StaffUser;
  onNavigate: (route: ErpRouteId, search?: string) => void;
}> = ({ user, onNavigate }) => {
  const initialStatus = new URLSearchParams(window.location.search).get('status') || '';
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<AdmissionsRes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(new URLSearchParams(window.location.search).get('new') === '1');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newProg, setNewProg] = useState('little-waves');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (search.trim()) params.set('q', search.trim());
    try {
      const res = await erpFetch<AdmissionsRes>(`/api/staff/admissions?${params.toString()}`);
      setData(res);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [status, search]);

  useEffect(() => { void load(); }, [load]);

  const handleStatusChange = async (id: string, nextStatus: string) => {
    try {
      await erpFetch(`/api/staff/admissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, note: `Status updated to ${nextStatus}` }),
      });
      setNotice(`Enquiry updated to ${nextStatus}.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleAssignToMe = async (id: string) => {
    try {
      await erpFetch(`/api/staff/admissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'assigned', ownerUserId: user.id, note: `Assigned to ${user.fullName}` }),
      });
      setNotice('Enquiry assigned to you.');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleConvert = async (id: string) => {
    try {
      await erpFetch(`/api/staff/admissions/${id}/convert`, { method: 'POST', body: JSON.stringify({}) });
      setNotice('Enquiry converted to a member profile (no plan activated automatically).');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await erpFetch('/api/staff/admissions', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'lets_talk',
          fullName: newName,
          contactNumber: newPhone,
          programmeId: newProg,
          followUpConsent: true,
          whatsappConsent: false,
          sourcePage: '/staff/admissions',
        }),
      });
      setShowCreate(false);
      setNewName('');
      setNewPhone('');
      setNotice('New enquiry created.');
      await load();
    } catch (err) { setError((err as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Admissions inbox</h2>
          <p className="erp-page-sub">Track source page, consent, follow-ups, duplicate flags, and conversion. Calls never activate plans.</p>
        </div>
        <div className="erp-actions-row">
          <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {can(user, 'admissions', 'create') && (
            <button type="button" className="erp-btn erp-btn-aqua" onClick={() => setShowCreate(true)}>
              <Plus size={15} aria-hidden="true" />
              <span>New enquiry</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div className="erp-tabs" role="tablist">
        {STATUS_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={status === t.id}
            className={`erp-tab ${status === t.id ? 'active' : ''}`}
            onClick={() => {
              setStatus(t.id);
              const u = new URL(window.location.href);
              if (t.id) u.searchParams.set('status', t.id); else u.searchParams.delete('status');
              window.history.replaceState({}, '', u.pathname + u.search);
            }}
          >
            {t.label} {t.id && data?.countsByStatus ? `(${data.countsByStatus[t.id] || 0})` : data ? `(${data.total})` : ''}
          </button>
        ))}
      </div>

      <div className="erp-filter-bar">
        <input
          className="erp-input"
          placeholder="Search name, ref, phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 240 }}
        />
      </div>

      <div className="erp-card">
        {!data ? (
          <p>Loading enquiries…</p>
        ) : data.enquiries.length === 0 ? (
          <p style={{ color: '#64748B' }}>No enquiries match the selected filter.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Learner / Guardian</th>
                  <th>Programme</th>
                  <th>Owner / Source</th>
                  <th>Consent</th>
                  <th>Status</th>
                  <th>Received (IST)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.enquiries.map((enq) => (
                  <tr key={enq.id}>
                    <td>
                      <strong>{enq.referenceId}</strong>
                      {enq.possibleDuplicates > 0 && (
                        <div><span className="erp-badge erp-badge-warn">Possible dup ({enq.possibleDuplicates})</span></div>
                      )}
                    </td>
                    <td>
                      <strong>{enq.fullName}</strong>
                      {enq.guardianName && <div style={{ fontSize: '0.78rem', color: '#4A5B6C' }}>Guardian: {enq.guardianName}</div>}
                      <div style={{ fontSize: '0.78rem', color: '#4A5B6C' }}>{enq.contactNumber}</div>
                    </td>
                    <td>{enq.programmeId}</td>
                    <td>
                      <div>{enq.ownerName || <em>Unassigned</em>}</div>
                      <div style={{ fontSize: '0.76rem', color: '#64748B' }}>{enq.sourcePage}</div>
                    </td>
                    <td>
                      <span className={`erp-badge ${enq.whatsappConsent ? 'erp-badge-ok' : 'erp-badge-muted'}`}>
                        {enq.whatsappConsent ? 'WA Opt-in' : 'No WA'}
                      </span>
                    </td>
                    <td>
                      <select
                        className="erp-select"
                        style={{ minHeight: 32, padding: '4px 8px', fontSize: '0.8rem' }}
                        value={enq.status}
                        disabled={!can(user, 'admissions', 'edit')}
                        onChange={(e) => void handleStatusChange(enq.id, e.target.value)}
                      >
                        {STATUS_TABS.filter((s) => s.id).map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>{formatIstShort(enq.createdAtUtc)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {!enq.ownerUserId && can(user, 'admissions', 'edit') && (
                          <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => void handleAssignToMe(enq.id)}>
                            Assign me
                          </button>
                        )}
                        {enq.status !== 'converted' && can(user, 'admissions', 'approve') && (
                          <button type="button" className="erp-btn erp-btn-navy erp-btn-sm" onClick={() => void handleConvert(enq.id)}>
                            <UserCheck size={13} aria-hidden="true" />
                            <span>Convert</span>
                          </button>
                        )}
                        {enq.status === 'converted' && (
                          <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => onNavigate('members')}>
                            View member
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="erp-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowCreate(false)}>
          <div className="erp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12 }}>Log New Enquiry</h3>
            <form onSubmit={handleCreate}>
              <div className="erp-field">
                <label htmlFor="new-enq-name">Name *</label>
                <input id="new-enq-name" className="erp-input" value={newName} onChange={(e) => setNewName(e.target.value)} required />
              </div>
              <div className="erp-field">
                <label htmlFor="new-enq-phone">Phone *</label>
                <input id="new-enq-phone" className="erp-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} required />
              </div>
              <div className="erp-field">
                <label htmlFor="new-enq-prog">Programme</label>
                <select id="new-enq-prog" className="erp-select" value={newProg} onChange={(e) => setNewProg(e.target.value)}>
                  <option value="little-waves">Little Waves</option>
                  <option value="the-first-stroke">The First Stroke</option>
                  <option value="aqua-fitness">Aqua Zumba &amp; Aquatic Fitness</option>
                  <option value="beyond-the-basics">Beyond the Basics</option>
                  <option value="swim-together">Swim Together</option>
                  <option value="family-splash">Family Splash</option>
                  <option value="recreational-swimming">Recreational Swimming</option>
                </select>
              </div>
              <div className="erp-actions-row" style={{ marginTop: 14 }}>
                <button type="submit" className="erp-btn erp-btn-aqua">Save Enquiry</button>
                <button type="button" className="erp-btn erp-btn-outline" onClick={() => setShowCreate(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

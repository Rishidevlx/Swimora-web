import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import QRCode from 'qrcode';
import { Plus, RefreshCw, QrCode, ArrowLeft } from 'lucide-react';
import { can, erpFetch, formatInrMinor, type StaffUser } from '../api';

interface MemberRow {
  id: string;
  memberCode: string;
  fullName: string;
  learnerAge: number | null;
  isMinor: boolean;
  status: string;
  primaryContactName: string | null;
  primaryPhone: string | null;
  latestTermEnd: string | null;
  latestTermStatus: string | null;
  currentBatchName: string | null;
  activePassToken: string | null;
}

interface MemberProfile {
  member: { id: string; member_code: string; full_name: string; learner_age: number | null; status: string; experience_level: string; is_minor: number };
  relationships: Array<{ rel_id: string; relationship_type: string; full_name: string; phone: string | null; email: string | null; whatsapp_opt_in: number }>;
  terms: Array<{ id: string; plan_name: string; agreed_amount_minor: number; start_date_local: string; end_date_local: string; status: string; fee_version_number: number }>;
  allocations: Array<{ id: string; batch_name: string; effective_from_local: string; effective_to_local: string; status: string; trainer_name: string | null }>;
  passes: Array<{ id: string; token: string; status: string; issued_at_utc: string; revoked_reason: string | null }>;
  attendance: Array<{ id: string; attendance_date_local: string; batch_name: string; status: string; source: string }>;
  finance: Array<{ id: string; charge_number: string; description: string; amount_minor: number; paidMinor: number; balanceMinor: number; status: string }> | null;
}

export const MembersPage: FC<{ user: StaffUser }> = ({ user }) => {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: string; fullName: string; phone: string | null }>>([]);
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Registration form
  const [regName, setRegName] = useState('');
  const [regAge, setRegAge] = useState('');
  const [regGuardianId, setRegGuardianId] = useState('');
  const [regGuardianName, setRegGuardianName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regWa, setRegWa] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const res = await erpFetch<{ members: MemberRow[] }>(`/api/staff/members${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      setMembers(res.members);
    } catch (e) { setError((e as Error).message); }
  }, [q]);

  const loadProfile = useCallback(async (id: string) => {
    try {
      const p = await erpFetch<MemberProfile>(`/api/staff/members/${id}`);
      setProfile(p);
      const activePass = p.passes.find((ps) => ps.status === 'active');
      if (activePass) {
        const url = await QRCode.toDataURL(activePass.token, { width: 200, margin: 2 });
        setQrDataUrl(url);
      } else {
        setQrDataUrl(null);
      }
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    if (can(user, 'members', 'create')) {
      erpFetch<{ contacts: Array<{ id: string; fullName: string; phone: string | null }> }>('/api/staff/contacts')
        .then((r) => setContacts(r.contacts))
        .catch(() => {});
    }
  }, [user]);
  useEffect(() => {
    if (selectedId) void loadProfile(selectedId);
  }, [selectedId, loadProfile]);

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch('/api/staff/members', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regName,
          learnerAge: regAge ? Number(regAge) : null,
          isMinor: regAge ? Number(regAge) < 18 : false,
          existingContactId: regGuardianId || null,
          guardianName: regGuardianName || null,
          contactNumber: regPhone || null,
          whatsappOptIn: regWa,
        }),
      });
      setShowRegister(false);
      setRegName(''); setRegAge(''); setRegGuardianId(''); setRegGuardianName(''); setRegPhone('');
      setNotice('Member registered with unique ID and individual QR pass.');
      await loadList();
    } catch (err) { setError((err as Error).message); }
  };

  const handleReplacePass = async () => {
    if (!selectedId) return;
    try {
      await erpFetch(`/api/staff/members/${selectedId}/replace-pass`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Staff reissued QR pass' }),
      });
      setNotice('Old QR pass revoked and replaced with a new opaque token.');
      await loadProfile(selectedId);
      await loadList();
    } catch (e) { setError((e as Error).message); }
  };

  if (selectedId && profile) {
    const activePass = profile.passes.find((p) => p.status === 'active');
    return (
      <div>
        <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" style={{ marginBottom: 14 }} onClick={() => { setSelectedId(null); setProfile(null); }}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to directory</span>
        </button>

        {error && <div className="erp-alert erp-alert-err">{error}</div>}
        {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

        <div className="erp-grid-2-wide">
          <div className="erp-card">
            <h2 className="erp-page-title">{profile.member.full_name}</h2>
            <p className="erp-page-sub">{profile.member.member_code} · Age {profile.member.learner_age ?? '—'} · {profile.member.experience_level}</p>

            <h3 style={{ fontSize: '0.96rem', margin: '18px 0 8px' }}>Guardian / Payer Relationships</h3>
            {profile.relationships.length === 0 ? <p style={{ color: '#64748B', fontSize: '0.88rem' }}>No linked contacts.</p> : (
              <ul style={{ paddingLeft: 18, fontSize: '0.88rem' }}>
                {profile.relationships.map((r) => (
                  <li key={r.rel_id}><strong>{r.full_name}</strong> ({r.relationship_type}) · {r.phone || '—'}</li>
                ))}
              </ul>
            )}

            <h3 style={{ fontSize: '0.96rem', margin: '18px 0 8px' }}>Membership Term Timeline</h3>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead><tr><th>Plan</th><th>Validity (IST)</th><th>Agreed Fee</th><th>Status</th></tr></thead>
                <tbody>
                  {profile.terms.map((t) => (
                    <tr key={t.id}>
                      <td>{t.plan_name} (v{t.fee_version_number})</td>
                      <td>{t.start_date_local} → {t.end_date_local}</td>
                      <td>{formatInrMinor(t.agreed_amount_minor)}</td>
                      <td><span className={`erp-badge ${t.status === 'active' ? 'erp-badge-ok' : 'erp-badge-muted'}`}>{t.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {profile.finance !== null && (
              <>
                <h3 style={{ fontSize: '0.96rem', margin: '18px 0 8px' }}>Payment Ledger Summary</h3>
                <div className="erp-table-wrap">
                  <table className="erp-table">
                    <thead><tr><th>Charge</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
                    <tbody>
                      {profile.finance.map((ch) => (
                        <tr key={ch.id}>
                          <td>{ch.charge_number}</td>
                          <td>{formatInrMinor(ch.amount_minor)}</td>
                          <td>{formatInrMinor(ch.paidMinor)}</td>
                          <td>{formatInrMinor(ch.balanceMinor)}</td>
                          <td><span className={`erp-badge ${ch.status === 'paid' ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{ch.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="erp-card" style={{ textAlign: 'center' }}>
            <h3 style={{ fontSize: '1rem', marginBottom: 10 }}>
              <QrCode size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
              Individual Revocable QR Pass
            </h3>
            {qrDataUrl && activePass ? (
              <>
                <img src={qrDataUrl} alt="Member opaque QR pass" style={{ margin: '0 auto 10px', border: '1px solid #E2E8F0', borderRadius: 12, padding: 6 }} />
                <div style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: '#0B1F3B', marginBottom: 6 }}>{activePass.token}</div>
                <div style={{ fontSize: '0.76rem', color: '#64748B', marginBottom: 14 }}>Contains opaque token only — zero personal or payment data.</div>
              </>
            ) : (
              <p style={{ color: '#64748B' }}>No active pass.</p>
            )}
            {can(user, 'checkin', 'create') && (
              <button type="button" className="erp-btn erp-btn-outline" onClick={() => void handleReplacePass()}>
                Revoke &amp; Replace Pass
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Members</h2>
          <p className="erp-page-sub">Searchable directory. One guardian can represent multiple distinct swimmers without merging by phone.</p>
        </div>
        <div className="erp-actions-row">
          <button type="button" className="erp-btn erp-btn-outline" onClick={() => void loadList()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {can(user, 'members', 'create') && (
            <button type="button" className="erp-btn erp-btn-aqua" onClick={() => setShowRegister(true)}>
              <Plus size={15} aria-hidden="true" />
              <span>Register member</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div className="erp-filter-bar">
        <input className="erp-input" placeholder="Search member code, name, or guardian…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 260 }} />
      </div>

      <div className="erp-card">
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr><th>Code</th><th>Swimmer</th><th>Guardian / Contact</th><th>Batch</th><th>Term End</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.memberCode}</strong></td>
                  <td>
                    <strong>{m.fullName}</strong>
                    {m.isMinor && <span className="erp-badge erp-badge-info" style={{ marginLeft: 6 }}>Minor</span>}
                  </td>
                  <td>
                    {m.primaryContactName || '—'}
                    <div style={{ fontSize: '0.78rem', color: '#64748B' }}>{m.primaryPhone || ''}</div>
                  </td>
                  <td>{m.currentBatchName || 'Unallocated'}</td>
                  <td>{m.latestTermEnd || '—'}</td>
                  <td>
                    <span className={`erp-badge ${m.latestTermStatus === 'active' ? 'erp-badge-ok' : m.latestTermStatus === 'expired' ? 'erp-badge-err' : 'erp-badge-muted'}`}>
                      {m.latestTermStatus || m.status}
                    </span>
                  </td>
                  <td>
                    <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => setSelectedId(m.id)}>
                      Profile
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showRegister && (
        <div className="erp-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowRegister(false)}>
          <div className="erp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12 }}>Register Swimmer</h3>
            <form onSubmit={handleRegister}>
              <div className="erp-grid-2">
                <div className="erp-field">
                  <label htmlFor="reg-name">Swimmer full name *</label>
                  <input id="reg-name" className="erp-input" value={regName} onChange={(e) => setRegName(e.target.value)} required />
                </div>
                <div className="erp-field">
                  <label htmlFor="reg-age">Age</label>
                  <input id="reg-age" type="number" className="erp-input" value={regAge} onChange={(e) => setRegAge(e.target.value)} />
                </div>
              </div>
              <div className="erp-field">
                <label htmlFor="reg-g-exist">Link existing guardian/payer (optional — for siblings)</label>
                <select id="reg-g-exist" className="erp-select" value={regGuardianId} onChange={(e) => setRegGuardianId(e.target.value)}>
                  <option value="">Create new contact below</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>{c.fullName} ({c.phone || 'no phone'})</option>
                  ))}
                </select>
              </div>
              {!regGuardianId && (
                <div className="erp-grid-2">
                  <div className="erp-field">
                    <label htmlFor="reg-g-name">Guardian / Contact name</label>
                    <input id="reg-g-name" className="erp-input" value={regGuardianName} onChange={(e) => setRegGuardianName(e.target.value)} />
                  </div>
                  <div className="erp-field">
                    <label htmlFor="reg-phone">Phone number</label>
                    <input id="reg-phone" className="erp-input" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} />
                  </div>
                </div>
              )}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.86rem', marginBottom: 14 }}>
                <input type="checkbox" checked={regWa} onChange={(e) => setRegWa(e.target.checked)} />
                <span>WhatsApp opt-in consent</span>
              </label>
              <div className="erp-actions-row">
                <button type="submit" className="erp-btn erp-btn-aqua">Register &amp; Issue QR</button>
                <button type="button" className="erp-btn erp-btn-outline" onClick={() => setShowRegister(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

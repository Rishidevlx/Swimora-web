import { useState, useEffect, useCallback } from 'react';
import type { FC } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { can, erpFetch, formatInrMinor, type StaffUser } from '../api';

interface FeeVersion {
  id: string;
  versionNumber: number;
  amountMinor: number;
  billingUnit: string;
  effectiveFromLocal: string;
  isPublic: boolean;
  approvalStatus: string;
  notes: string | null;
}

interface ProgrammeItem {
  id: string;
  shortTitle: string;
  title: string;
  levelLabel: string | null;
  isPublished: boolean;
  feePolicy: string;
  plans: Array<{ id: string; name: string; durationDays: number; coachingFormat: string; feeVersions: FeeVersion[] }>;
}

export const ProgrammesPage: FC<{ user: StaffUser }> = ({ user }) => {
  const [items, setItems] = useState<ProgrammeItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await erpFetch<{ programmes: ProgrammeItem[] }>('/api/staff/programmes');
      setItems(res.programmes);
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleApproveFee = async (fvId: string, makePublic: boolean) => {
    try {
      await erpFetch(`/api/staff/fee-versions/${fvId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ makePublic }),
      });
      setNotice(makePublic ? 'Fee version approved and published publicly.' : 'Fee version approved for internal use only.');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Programmes &amp; plans</h2>
          <p className="erp-page-sub">Versioned fees ensure past agreed enrolment terms never change when a new fee is published.</p>
        </div>
        <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {items.map((p) => (
          <div key={p.id} className="erp-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
              <div>
                <h3 style={{ fontSize: '1.08rem', margin: 0 }}>{p.title}</h3>
                <div style={{ fontSize: '0.82rem', color: '#4A5B6C', marginTop: 2 }}>
                  ID: <code>{p.id}</code> · Level: {p.levelLabel || '—'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className={`erp-badge ${p.isPublished ? 'erp-badge-ok' : 'erp-badge-muted'}`}>
                  {p.isPublished ? 'Published' : 'Draft'}
                </span>
                <span className={`erp-badge ${p.feePolicy === 'public_approved' ? 'erp-badge-info' : 'erp-badge-warn'}`}>
                  {p.feePolicy === 'public_approved' ? 'Public Approved Fee' : 'Team Confirmed Fee'}
                </span>
              </div>
            </div>

            {p.plans.length === 0 ? (
              <p style={{ color: '#64748B', fontSize: '0.86rem', margin: 0 }}>No billing plans linked yet.</p>
            ) : (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr><th>Plan</th><th>Term</th><th>Fee Versions</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {p.plans.map((pl) => (
                      <tr key={pl.id}>
                        <td><strong>{pl.name}</strong><div style={{ fontSize: '0.78rem', color: '#64748B' }}>{pl.coachingFormat}</div></td>
                        <td>{pl.durationDays} days</td>
                        <td>
                          {pl.feeVersions.map((fv) => (
                            <div key={fv.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                              <span>v{fv.versionNumber}: <strong>{formatInrMinor(fv.amountMinor)}</strong> {fv.billingUnit}</span>
                              <span className={`erp-badge ${fv.approvalStatus === 'approved' ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{fv.approvalStatus}</span>
                              <span className={`erp-badge ${fv.isPublic ? 'erp-badge-info' : 'erp-badge-muted'}`}>{fv.isPublic ? 'Public' : 'Private'}</span>
                            </div>
                          ))}
                        </td>
                        <td>
                          {can(user, 'programmes', 'approve') && pl.feeVersions.map((fv) => (
                            fv.approvalStatus !== 'approved' && (
                              <button key={fv.id} type="button" className="erp-btn erp-btn-navy erp-btn-sm" onClick={() => void handleApproveFee(fv.id, false)}>
                                <Check size={13} aria-hidden="true" />
                                <span>Approve v{fv.versionNumber}</span>
                              </button>
                            )
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

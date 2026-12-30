import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { X, Lock, RefreshCw, LogOut } from 'lucide-react';

interface StaffEnquiryRecord {
  id: string;
  referenceId: string;
  fullName: string;
  isChildEnquiry: boolean;
  guardianName: string | null;
  contactNumber: string;
  email: string | null;
  learnerAge: number;
  programmeId: string;
  experienceLevel: string;
  preferredSession: string;
  preferredTimeWindow: string | null;
  preferredCoachingFormat: string;
  message: string | null;
  createdAt: string;
}

interface StaffEnquiriesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatIstTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const StaffEnquiriesModal: FC<StaffEnquiriesModalProps> = ({ isOpen, onClose }) => {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [enquiries, setEnquiries] = useState<StaffEnquiryRecord[]>([]);

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/enquiries', { credentials: 'include' });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not load enquiries.');
        return;
      }
      setAuthenticated(true);
      setEnquiries(Array.isArray(data.enquiries) ? data.enquiries : []);
    } catch {
      setError('Could not connect to the staff enquiries endpoint.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch('/api/staff/session', { credentials: 'include' })
      .then((res) => res.json())
      .then(async (session) => {
        if (cancelled) return;
        if (!session?.authenticated) {
          setAuthenticated(false);
          setError(null);
          return;
        }
        const res = await fetch('/api/enquiries', { credentials: 'include' });
        if (cancelled) return;
        if (res.status === 401) {
          setAuthenticated(false);
          setError(null);
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error || 'Could not load enquiries.');
          return;
        }
        setError(null);
        setAuthenticated(true);
        setEnquiries(Array.isArray(data.enquiries) ? data.enquiries : []);
      })
      .catch(() => {
        if (!cancelled) setError('Could not connect to the staff enquiries endpoint.');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Invalid passcode.');
        return;
      }
      setPasscode('');
      await loadEnquiries();
    } catch {
      setError('Could not reach the authentication server.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/staff/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setAuthenticated(false);
    setEnquiries([]);
  };

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-portal-heading"
      onClick={onClose}
    >
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close staff portal">
          <X size={20} aria-hidden="true" />
        </button>

        <span className="section-eyebrow">Authorised Staff Only</span>
        <h2 id="staff-portal-heading" style={{ fontSize: '1.4rem', marginBottom: 10 }}>
          SWIMORA Enquiries Portal
        </h2>

        {error && (
          <div className="form-alert form-alert-error" role="alert">
            {error}
          </div>
        )}

        {authenticated ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
              <span style={{ fontSize: '0.92rem' }}>
                Showing <strong>{enquiries.length}</strong> persisted {enquiries.length === 1 ? 'enquiry' : 'enquiries'}.
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline-navy" style={{ minHeight: 40, padding: '6px 14px' }} onClick={() => void loadEnquiries()} disabled={loading}>
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button type="button" className="btn btn-navy" style={{ minHeight: 40, padding: '6px 14px' }} onClick={() => void handleLogout()}>
                  <LogOut size={15} aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            {enquiries.length === 0 ? (
              <p style={{ color: 'var(--muted-slate)', padding: '12px 0' }}>No enquiries have been submitted yet.</p>
            ) : (
              <div className="staff-table-wrap">
                <table className="staff-table">
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Learner</th>
                      <th>Guardian</th>
                      <th>Age</th>
                      <th>Contact</th>
                      <th>Programme</th>
                      <th>Format</th>
                      <th>Session / Window</th>
                      <th>Received (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enquiries.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.referenceId}</strong></td>
                        <td>
                          {item.fullName}
                          <div style={{ fontSize: '0.78rem', color: 'var(--muted-slate)' }}>{item.experienceLevel}</div>
                        </td>
                        <td>{item.guardianName || '—'}</td>
                        <td>{item.learnerAge}</td>
                        <td>
                          {item.contactNumber}
                          {item.email && <div style={{ fontSize: '0.78rem', color: 'var(--muted-slate)' }}>{item.email}</div>}
                        </td>
                        <td>{item.programmeId}</td>
                        <td>{item.preferredCoachingFormat}</td>
                        <td>
                          {item.preferredSession}
                          {item.preferredTimeWindow && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--pool-blue-dark)' }}>
                              {item.preferredTimeWindow}
                            </div>
                          )}
                        </td>
                        <td>{formatIstTimestamp(item.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleLogin} style={{ maxWidth: 420, marginTop: 12 }}>
            <div className="form-field">
              <label htmlFor="staff-passcode" className="form-label">Staff passcode</label>
              <input
                id="staff-passcode"
                type="password"
                className="form-input"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-navy" disabled={loading}>
              <Lock size={15} aria-hidden="true" />
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

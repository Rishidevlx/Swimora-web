import { useState, useEffect, useCallback, useRef } from 'react';
import type { FC, FormEvent } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { can, erpFetch, type StaffUser } from '../api';

interface DeskData {
  dateLocal: string;
  recentScans: Array<{ id: string; local_time: string; pass_token_prefix: string; member_name: string | null; batch_name: string | null; outcome: string; reason: string | null }>;
  reviewQueue: Array<{ id: string; local_date: string; local_time: string; member_name: string | null; batch_name: string | null; outcome: string; reason: string | null; dated_session_id: string | null }>;
  acceptedAttendance: Array<{ id: string; member_code: string; member_name: string; batch_name: string; status: string; source: string; check_in_at_utc: string }>;
  todaySessions: Array<{ id: string; batch_id: string; batch_name: string; start_time_local: string; end_time_local: string }>;
}

interface ScanResult {
  outcome: string;
  displayMessage: string;
  detail?: string;
  attendanceCreated: boolean;
}

export const CheckinPage: FC<{ user: StaffUser }> = ({ user }) => {
  const initTab = (new URLSearchParams(window.location.search).get('tab') as 'scan' | 'review' | 'attendance') || 'scan';
  const [tab, setTab] = useState<'scan' | 'review' | 'attendance'>(initTab);
  const [desk, setDesk] = useState<DeskData | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await erpFetch<DeskData>('/api/staff/checkin/desk');
      setDesk(d);
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const submitScan = useCallback(async (rawToken: string) => {
    setError(null);
    try {
      const res = await erpFetch<ScanResult>('/api/staff/checkin/scan', {
        method: 'POST',
        body: JSON.stringify({
          token: rawToken.trim(),
          datedSessionId: selectedSessionId || null,
        }),
      });
      setLastResult(res);
      setTokenInput('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }, [selectedSessionId, load]);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Use manual QR token lookup below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const tick = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height);
            if (code?.data) {
              stopCamera();
              void submitScan(code.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraError('Camera permission denied or unavailable. Please use manual QR token or member lookup below.');
      setCameraActive(false);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    void submitScan(tokenInput);
  };

  const handleReviewDecision = async (attemptId: string, decision: 'approve_override' | 'deny') => {
    const reason = window.prompt(decision === 'approve_override' ? 'Reason for override admission (required):' : 'Reason for denial (required):');
    if (!reason) return;
    try {
      await erpFetch(`/api/staff/checkin/attempts/${attemptId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">QR check-in &amp; attendance</h2>
          <p className="erp-page-sub">Tablet-friendly reception scanner. Every scan creates an attempt; only accepted scans mark attendance.</p>
        </div>
        <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}

      <div className="erp-tabs">
        <button type="button" className={`erp-tab ${tab === 'scan' ? 'active' : ''}`} onClick={() => setTab('scan')}>Scanner Desk</button>
        <button type="button" className={`erp-tab ${tab === 'review' ? 'active' : ''}`} onClick={() => setTab('review')}>Review Queue ({desk?.reviewQueue.length || 0})</button>
        <button type="button" className={`erp-tab ${tab === 'attendance' ? 'active' : ''}`} onClick={() => setTab('attendance')}>Accepted Attendance ({desk?.acceptedAttendance.length || 0})</button>
      </div>

      {tab === 'scan' && (
        <div className="erp-grid-2">
          <div className="erp-card">
            <h3 style={{ fontSize: '1.05rem', marginBottom: 10 }}>Camera Scanner</h3>
            <div className="erp-scanner-box">
              {cameraActive ? (
                <video ref={videoRef} className="erp-scanner-video" muted playsInline />
              ) : (
                <div style={{ textAlign: 'center', padding: 24 }}>
                  <Camera size={36} aria-hidden="true" style={{ margin: '0 auto 8px', color: '#00E5FF' }} />
                  <p style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.85)' }}>Start camera to scan member QR passes</p>
                </div>
              )}
              <canvas ref={canvasRef} style={{ display: 'none' }} />
            </div>

            {cameraError && (
              <div className="erp-alert erp-alert-warn" role="alert" style={{ marginTop: 12 }}>
                <CameraOff size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
                {cameraError}
              </div>
            )}

            <div className="erp-actions-row" style={{ marginTop: 12 }}>
              {cameraActive ? (
                <button type="button" className="erp-btn erp-btn-outline" onClick={stopCamera}>Stop Camera</button>
              ) : (
                <button type="button" className="erp-btn erp-btn-aqua" onClick={() => void startCamera()}>
                  <Camera size={16} aria-hidden="true" />
                  <span>Start Camera Scanner</span>
                </button>
              )}
            </div>
          </div>

          <div className="erp-card">
            <h3 style={{ fontSize: '1.05rem', marginBottom: 10 }}>Manual Lookup / Fallback</h3>
            <form onSubmit={handleManualSubmit}>
              <div className="erp-field">
                <label htmlFor="scan-session">Target Session (optional — auto-matches active batch)</label>
                <select id="scan-session" className="erp-select" value={selectedSessionId} onChange={(e) => setSelectedSessionId(e.target.value)}>
                  <option value="">Auto-detect member’s batch</option>
                  {(desk?.todaySessions || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.start_time_local} · {s.batch_name}</option>
                  ))}
                </select>
              </div>
              <div className="erp-field">
                <label htmlFor="scan-token">QR Pass Token</label>
                <input id="scan-token" className="erp-input" placeholder="e.g. SWMP-..." value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} required />
              </div>
              <button type="submit" className="erp-btn erp-btn-navy" style={{ width: '100%' }}>
                Validate &amp; Check In
              </button>
            </form>

            {lastResult && (
              <div className={`erp-alert ${lastResult.outcome === 'accepted' ? 'erp-alert-ok' : lastResult.outcome === 'duplicate' ? 'erp-alert-info' : 'erp-alert-err'}`} style={{ marginTop: 14 }} role="status">
                {lastResult.outcome === 'accepted' ? (
                  <CheckCircle2 size={16} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={16} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
                )}
                <strong>{lastResult.displayMessage}</strong>
                {lastResult.detail && <div style={{ fontSize: '0.82rem', marginTop: 4 }}>{lastResult.detail}</div>}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'review' && (
        <div className="erp-card">
          {(desk?.reviewQueue || []).length === 0 ? <p style={{ color: '#64748B' }}>No flagged check-ins awaiting review.</p> : (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead><tr><th>Time</th><th>Member</th><th>Outcome</th><th>Reason</th><th>Actions</th></tr></thead>
                <tbody>
                  {desk?.reviewQueue.map((r) => (
                    <tr key={r.id}>
                      <td>{r.local_date} {r.local_time}</td>
                      <td>{r.member_name || 'Unknown'}</td>
                      <td><span className="erp-badge erp-badge-warn">{r.outcome}</span></td>
                      <td>{r.reason}</td>
                      <td>
                        {can(user, 'checkin', 'approve') && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => void handleReviewDecision(r.id, 'approve_override')}>Override</button>
                            <button type="button" className="erp-btn erp-btn-danger erp-btn-sm" onClick={() => void handleReviewDecision(r.id, 'deny')}>Deny</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="erp-card">
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead><tr><th>Code</th><th>Member</th><th>Batch</th><th>Source</th><th>Status</th></tr></thead>
              <tbody>
                {(desk?.acceptedAttendance || []).map((a) => (
                  <tr key={a.id}>
                    <td><strong>{a.member_code}</strong></td>
                    <td>{a.member_name}</td>
                    <td>{a.batch_name}</td>
                    <td>{a.source}</td>
                    <td><span className="erp-badge erp-badge-ok">{a.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

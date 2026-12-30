import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';

export const CorporateRequestForm: FC = () => {
  const [organisationName, setOrganisationName] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [coordinatorPhone, setCoordinatorPhone] = useState('');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [groupSize, setGroupSize] = useState('15');
  const [requestedDateLocal, setRequestedDateLocal] = useState('');
  const [startTimeLocal, setStartTimeLocal] = useState('11:00');
  const [endTimeLocal, setEndTimeLocal] = useState('12:30');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refId, setRefId] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/corporate-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organisationName,
          coordinatorName,
          coordinatorPhone,
          coordinatorEmail,
          groupSize: Number(groupSize),
          requestedDateLocal,
          startTimeLocal,
          endTimeLocal,
          notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not submit corporate request.');
        return;
      }
      setRefId(String(data.referenceId));
    } catch {
      setError('Unable to connect. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (refId) {
    return (
      <div className="form-alert form-alert-success" role="status">
        <CheckCircle2 size={18} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
        Corporate request received! Reference: <strong>{refId}</strong>. All corporate slots remain pending until confirmed by the Swimora team.
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {error && (
        <div className="form-alert form-alert-error" role="alert">
          <AlertCircle size={16} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
          {error}
        </div>
      )}
      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="corp-org" className="form-label">Organisation name *</label>
          <input id="corp-org" className="form-input" value={organisationName} onChange={(e) => setOrganisationName(e.target.value)} required />
        </div>
        <div className="form-field">
          <label htmlFor="corp-coord" className="form-label">Coordinator name *</label>
          <input id="corp-coord" className="form-input" value={coordinatorName} onChange={(e) => setCoordinatorName(e.target.value)} required />
        </div>
      </div>
      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="corp-phone" className="form-label">Coordinator phone *</label>
          <input id="corp-phone" type="tel" className="form-input" value={coordinatorPhone} onChange={(e) => setCoordinatorPhone(e.target.value)} required />
        </div>
        <div className="form-field">
          <label htmlFor="corp-email" className="form-label">Email (optional)</label>
          <input id="corp-email" type="email" className="form-input" value={coordinatorEmail} onChange={(e) => setCoordinatorEmail(e.target.value)} />
        </div>
      </div>
      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="corp-size" className="form-label">Group size *</label>
          <input id="corp-size" type="number" min={1} max={200} className="form-input" value={groupSize} onChange={(e) => setGroupSize(e.target.value)} required />
        </div>
        <div className="form-field">
          <label htmlFor="corp-date" className="form-label">Preferred date *</label>
          <input id="corp-date" type="date" className="form-input" value={requestedDateLocal} onChange={(e) => setRequestedDateLocal(e.target.value)} required />
        </div>
      </div>
      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="corp-start" className="form-label">Start time (IST)</label>
          <input id="corp-start" type="time" className="form-input" value={startTimeLocal} onChange={(e) => setStartTimeLocal(e.target.value)} />
        </div>
        <div className="form-field">
          <label htmlFor="corp-end" className="form-label">End time (IST)</label>
          <input id="corp-end" type="time" className="form-input" value={endTimeLocal} onChange={(e) => setEndTimeLocal(e.target.value)} />
        </div>
      </div>
      <div className="form-field">
        <label htmlFor="corp-notes" className="form-label">Notes / pool lane preference</label>
        <textarea id="corp-notes" className="form-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-navy" disabled={submitting} style={{ width: '100%' }}>
        {submitting ? 'Submitting…' : 'Request Corporate Slot'}
      </button>
      <p className="privacy-note">Requests are pending until our team verifies pool availability and conflicts.</p>
    </form>
  );
};

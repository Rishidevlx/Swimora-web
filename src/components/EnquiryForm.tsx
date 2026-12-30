import { useState, useRef } from 'react';
import type { FC, FormEvent } from 'react';
import { CheckCircle2, AlertCircle, RotateCcw } from 'lucide-react';
import { SWIMORA_CONFIG, buildWhatsAppLink } from '../data/swimoraConfig';
import {
  COACHING_FORMAT_OPTIONS,
  ENQUIRY_PROGRAMME_OPTIONS,
  EXPERIENCE_LEVEL_OPTIONS,
  PREFERRED_SESSION_OPTIONS,
  createClientSubmissionId,
  requiresGuardian,
  validateEnquiryPayload,
  type CoachingFormatChoice,
  type EnquiryProgrammeId,
  type EnquiryValidationErrors,
  type ExperienceLevel,
  type PreferredSession,
} from '../utils/enquiryValidation';

export interface EnquiryPrefill {
  programmeId?: EnquiryProgrammeId;
  coachingFormat?: CoachingFormatChoice;
  preferredSession?: PreferredSession | '';
  preferredTimeWindow?: string;
  selectableSessions?: PreferredSession[];
  nonce?: number;
}

interface EnquiryFormProps {
  idPrefix: string;
  prefill?: EnquiryPrefill;
  simulateFailure?: boolean;
  onSuccess?: (referenceId: string) => void;
}

export const EnquiryForm: FC<EnquiryFormProps> = ({
  idPrefix,
  prefill,
  simulateFailure = false,
  onSuccess,
}) => {
  const [fullName, setFullName] = useState('');
  const [isChildExplicit, setIsChildExplicit] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [learnerAge, setLearnerAge] = useState('');
  const [programmeId, setProgrammeId] = useState<EnquiryProgrammeId>(
    prefill?.programmeId || 'not-sure'
  );
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>('Beginner');
  const [preferredSession, setPreferredSession] = useState<PreferredSession | ''>(
    prefill?.preferredSession ?? 'Flexible'
  );
  const [preferredTimeWindow, setPreferredTimeWindow] = useState(
    prefill?.preferredTimeWindow || ''
  );
  const [selectableSessions, setSelectableSessions] = useState<PreferredSession[] | null>(
    prefill?.selectableSessions || null
  );
  const [preferredCoachingFormat, setPreferredCoachingFormat] = useState<CoachingFormatChoice>(
    prefill?.coachingFormat || 'Need guidance'
  );
  const [message, setMessage] = useState('');

  const [lastPrefillNonce, setLastPrefillNonce] = useState<number | undefined>(prefill?.nonce);
  if (prefill && prefill.nonce !== undefined && prefill.nonce !== lastPrefillNonce) {
    setLastPrefillNonce(prefill.nonce);
    if (prefill.programmeId) setProgrammeId(prefill.programmeId);
    if (prefill.coachingFormat) setPreferredCoachingFormat(prefill.coachingFormat);
    if (prefill.preferredTimeWindow !== undefined) {
      setPreferredTimeWindow(prefill.preferredTimeWindow);
    }
    if (prefill.selectableSessions && prefill.selectableSessions.length > 0) {
      setSelectableSessions(prefill.selectableSessions);
      if (prefill.selectableSessions.length > 1) {
        setPreferredSession('');
      } else {
        setPreferredSession(prefill.selectableSessions[0]);
      }
    } else if (prefill.preferredSession !== undefined) {
      setSelectableSessions(null);
      setPreferredSession(prefill.preferredSession);
    }
  }

  const submissionIdRef = useRef<string>(createClientSubmissionId());
  const [errors, setErrors] = useState<EnquiryValidationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{ referenceId: string; deduplicated: boolean } | null>(null);

  const showGuardianField = requiresGuardian(programmeId, learnerAge, isChildExplicit);
  const isAdvancedSelected = programmeId === 'beyond-the-basics';
  const whatsappUrl = buildWhatsAppLink();
  const verifiedPhone = SWIMORA_CONFIG.contact.phone.verified ? SWIMORA_CONFIG.contact.phone.value : null;
  const verifiedEmail = SWIMORA_CONFIG.contact.email.verified ? SWIMORA_CONFIG.contact.email.value : null;

  const submitEnquiry = async () => {
    const payload = {
      fullName,
      isChildEnquiry: showGuardianField,
      guardianName: showGuardianField ? guardianName : '',
      contactNumber,
      email,
      learnerAge,
      programmeId,
      experienceLevel,
      preferredSession,
      preferredTimeWindow,
      preferredCoachingFormat,
      message,
      clientSubmissionId: submissionIdRef.current,
    };

    const clientErrors = validateEnquiryPayload(payload);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      setServerError('Please review the highlighted fields before sending your enquiry.');
      return;
    }

    setErrors({});
    setServerError(null);
    setIsSubmitting(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (simulateFailure) {
        headers['x-swimora-simulate-failure'] = '503';
      }

      const response = await fetch('/api/enquiries', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (data?.errors && typeof data.errors === 'object') {
          setErrors(data.errors as EnquiryValidationErrors);
        }
        setServerError(
          data?.error ||
            'We could not save your enquiry right now. Your details are still here — please retry.'
        );
        return;
      }

      const refId = String(data.referenceId || '');
      setSuccessInfo({ referenceId: refId, deduplicated: Boolean(data.deduplicated) });
      onSuccess?.(refId);
    } catch {
      setServerError(
        'Could not reach the admissions server. Your entered details have been kept — please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    void submitEnquiry();
  };

  const handleResetForAnother = () => {
    submissionIdRef.current = createClientSubmissionId();
    setSuccessInfo(null);
    setErrors({});
    setServerError(null);
    setFullName('');
    setGuardianName('');
    setContactNumber('');
    setEmail('');
    setLearnerAge('');
    setMessage('');
    setIsChildExplicit(false);
  };

  if (successInfo) {
    return (
      <div className="form-alert form-alert-success" role="status" aria-live="polite">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 6 }}>
          <CheckCircle2 size={19} aria-hidden="true" />
          <span>{SWIMORA_CONFIG.contactCopy.successMessage}</span>
        </div>
        <p style={{ fontSize: '0.9rem', marginBottom: 12 }}>
          Enquiry reference: <strong>{successInfo.referenceId}</strong>
          {successInfo.deduplicated ? ' (duplicate retry safely prevented)' : ''}.
        </p>
        <button type="button" className="btn btn-outline-navy" onClick={handleResetForAnother}>
          Send Another Enquiry
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {serverError && (
        <div className="form-alert form-alert-error" role="alert" aria-live="assertive">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontWeight: 600 }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{serverError}</span>
          </div>
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-outline-navy"
              style={{ minHeight: 40, padding: '6px 14px', fontSize: '0.85rem' }}
              disabled={isSubmitting}
              onClick={() => void submitEnquiry()}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Retry Submission</span>
            </button>
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                Contact via WhatsApp
              </a>
            )}
            {verifiedPhone && (
              <a href={`tel:${verifiedPhone.raw}`} style={{ textDecoration: 'underline' }}>
                Call {verifiedPhone.display}
              </a>
            )}
            {verifiedEmail && (
              <a href={`mailto:${verifiedEmail}`} style={{ textDecoration: 'underline' }}>
                Email {verifiedEmail}
              </a>
            )}
          </div>
        </div>
      )}

      {isAdvancedSelected && (
        <div className="form-alert form-alert-info" role="note">
          Intermediate and advanced swimmers, subject to coach assessment and programme availability.
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor={`${idPrefix}-fullName`} className="form-label">
            Full name <span className="form-required" aria-hidden="true">*</span>
          </label>
          <input
            id={`${idPrefix}-fullName`}
            name="fullName"
            type="text"
            autoComplete="name"
            className="form-input"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? `${idPrefix}-fullName-err` : undefined}
          />
          {errors.fullName && (
            <span id={`${idPrefix}-fullName-err`} className="form-error">{errors.fullName}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-learnerAge`} className="form-label">
            Age of learner <span className="form-required" aria-hidden="true">*</span>
          </label>
          <input
            id={`${idPrefix}-learnerAge`}
            name="learnerAge"
            type="number"
            min={1}
            max={100}
            step={1}
            inputMode="numeric"
            className="form-input"
            value={learnerAge}
            onChange={(e) => setLearnerAge(e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.learnerAge)}
            aria-describedby={errors.learnerAge ? `${idPrefix}-learnerAge-err` : undefined}
          />
          {errors.learnerAge && (
            <span id={`${idPrefix}-learnerAge-err`} className="form-error">{errors.learnerAge}</span>
          )}
        </div>
      </div>

      {!showGuardianField && (
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: 16, fontSize: '0.9rem', cursor: 'pointer', minHeight: 36 }}>
          <input
            type="checkbox"
            checked={isChildExplicit}
            onChange={(e) => setIsChildExplicit(e.target.checked)}
            style={{ width: 18, height: 18 }}
          />
          <span>Enquiry is for a child</span>
        </label>
      )}

      {showGuardianField && (
        <div className="form-field">
          <label htmlFor={`${idPrefix}-guardianName`} className="form-label">
            Parent / guardian name (if the enquiry is for a child){' '}
            <span className="form-required" aria-hidden="true">*</span>
          </label>
          <input
            id={`${idPrefix}-guardianName`}
            name="guardianName"
            type="text"
            className="form-input"
            value={guardianName}
            onChange={(e) => setGuardianName(e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.guardianName)}
            aria-describedby={errors.guardianName ? `${idPrefix}-guardianName-err` : undefined}
          />
          {errors.guardianName && (
            <span id={`${idPrefix}-guardianName-err`} className="form-error">{errors.guardianName}</span>
          )}
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor={`${idPrefix}-contactNumber`} className="form-label">
            Contact number <span className="form-required" aria-hidden="true">*</span>
          </label>
          <input
            id={`${idPrefix}-contactNumber`}
            name="contactNumber"
            type="tel"
            autoComplete="tel"
            className="form-input"
            value={contactNumber}
            onChange={(e) => setContactNumber(e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.contactNumber)}
            aria-describedby={errors.contactNumber ? `${idPrefix}-contactNumber-err` : undefined}
          />
          {errors.contactNumber && (
            <span id={`${idPrefix}-contactNumber-err`} className="form-error">{errors.contactNumber}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-email`} className="form-label">
            Email address (optional)
          </label>
          <input
            id={`${idPrefix}-email`}
            name="email"
            type="email"
            autoComplete="email"
            className="form-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? `${idPrefix}-email-err` : undefined}
          />
          {errors.email && (
            <span id={`${idPrefix}-email-err`} className="form-error">{errors.email}</span>
          )}
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor={`${idPrefix}-programmeId`} className="form-label">
            Programme of interest <span className="form-required" aria-hidden="true">*</span>
          </label>
          <select
            id={`${idPrefix}-programmeId`}
            name="programmeId"
            className="form-select"
            value={programmeId}
            onChange={(e) => setProgrammeId(e.target.value as EnquiryProgrammeId)}
            aria-invalid={Boolean(errors.programmeId)}
          >
            {ENQUIRY_PROGRAMME_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          {errors.programmeId && <span className="form-error">{errors.programmeId}</span>}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-experienceLevel`} className="form-label">
            Current swimming experience <span className="form-required" aria-hidden="true">*</span>
          </label>
          <select
            id={`${idPrefix}-experienceLevel`}
            name="experienceLevel"
            className="form-select"
            value={experienceLevel}
            onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
          >
            {EXPERIENCE_LEVEL_OPTIONS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {lvl}
              </option>
            ))}
          </select>
          {errors.experienceLevel && <span className="form-error">{errors.experienceLevel}</span>}
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor={`${idPrefix}-preferredSession`} className="form-label">
            Preferred session <span className="form-required" aria-hidden="true">*</span>
          </label>
          <select
            id={`${idPrefix}-preferredSession`}
            name="preferredSession"
            className="form-select"
            value={preferredSession}
            onChange={(e) => setPreferredSession(e.target.value as PreferredSession | '')}
            aria-invalid={Boolean(errors.preferredSession)}
          >
            <option value="">Choose...</option>
            {PREFERRED_SESSION_OPTIONS.map((sess) => (
              <option key={sess} value={sess}>
                {sess}
              </option>
            ))}
          </select>
          {selectableSessions && selectableSessions.length > 1 && (
            <div className="session-choice-pills" role="group" aria-label="Select Afternoon or Evening">
              {selectableSessions.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className={`session-choice-btn ${preferredSession === choice ? 'active' : ''}`}
                  onClick={() => setPreferredSession(choice)}
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          {errors.preferredSession && (
            <span id={`${idPrefix}-preferredSession-err`} className="form-error">{errors.preferredSession}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor={`${idPrefix}-preferredCoachingFormat`} className="form-label">
            Preferred coaching format <span className="form-required" aria-hidden="true">*</span>
          </label>
          <select
            id={`${idPrefix}-preferredCoachingFormat`}
            name="preferredCoachingFormat"
            className="form-select"
            value={preferredCoachingFormat}
            onChange={(e) => setPreferredCoachingFormat(e.target.value as CoachingFormatChoice)}
          >
            {COACHING_FORMAT_OPTIONS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt}
              </option>
            ))}
          </select>
          {errors.preferredCoachingFormat && (
            <span className="form-error">{errors.preferredCoachingFormat}</span>
          )}
        </div>
      </div>

      {preferredTimeWindow && (
        <div className="form-alert form-alert-info" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>
            <strong>Indicative window:</strong> {preferredTimeWindow}
          </span>
          <button
            type="button"
            className="btn btn-outline-navy"
            style={{ minHeight: 36, padding: '4px 12px', fontSize: '0.82rem' }}
            onClick={() => {
              setPreferredTimeWindow('');
              setSelectableSessions(null);
              if (!preferredSession) setPreferredSession('Flexible');
            }}
          >
            Clear
          </button>
        </div>
      )}

      <div className="form-field">
        <label htmlFor={`${idPrefix}-message`} className="form-label">
          Message or additional requirements
        </label>
        <textarea
          id={`${idPrefix}-message`}
          name="message"
          className="form-textarea"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          aria-invalid={Boolean(errors.message)}
        />
        {errors.message && <span className="form-error">{errors.message}</span>}
      </div>

      <button type="submit" className="btn btn-aqua" style={{ width: '100%', minHeight: 50 }} disabled={isSubmitting}>
        {isSubmitting ? 'Sending...' : SWIMORA_CONFIG.contactCopy.submitLabel}
      </button>

      <p className="privacy-note">
        {SWIMORA_CONFIG.contactCopy.privacyNote}{' '}
        {SWIMORA_CONFIG.contact.privacyPolicyUrl.verified && SWIMORA_CONFIG.contact.privacyPolicyUrl.value && (
          <a href={SWIMORA_CONFIG.contact.privacyPolicyUrl.value} className="text-link" style={{ minHeight: 24 }}>
            Privacy Policy
          </a>
        )}
      </p>
    </form>
  );
};

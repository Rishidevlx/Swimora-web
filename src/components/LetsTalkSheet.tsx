import { useState, useEffect, useRef } from 'react';
import type { FC, FormEvent } from 'react';
import { X, ChevronRight, ArrowLeft, CheckCircle2, AlertCircle, Calendar, MessageCircle, Send } from 'lucide-react';
import { SWIMORA_CONFIG, buildWhatsAppLink } from '../data/swimoraConfig';
import { createClientSubmissionId } from '../utils/enquiryValidation';

export interface PublicBatchItem {
  id: string;
  name: string;
  programmeId: string;
  slotGroup: string;
  startTimeLocal: string;
  endTimeLocal: string;
  trainerName: string;
  availabilityLabel: string;
}

export interface PublicProgrammeCatalogItem {
  id: string;
  shortTitle: string;
  title: string;
  feePolicy: 'team_confirmed' | 'public_approved';
  publicFee: { formatted: string; effectiveFromLocal: string } | null;
  availability: PublicBatchItem[];
}

export interface PublicCatalogData {
  programmes: PublicProgrammeCatalogItem[];
  trainers: Array<{ id: string; displayName: string; specialty: string | null; bio: string | null }>;
  batches: PublicBatchItem[];
  features: {
    aiSupportEnabled: boolean;
    calendlyEnabled: boolean;
    calendlyBookingUrl: string | null;
    onlinePaymentsEnabled: boolean;
  };
}

type SheetView = 'home' | 'fees' | 'batches' | 'book' | 'team';

interface LetsTalkSheetProps {
  isOpen: boolean;
  programmeId: string;
  sourcePage: string;
  catalog: PublicCatalogData | null;
  returnFocusEl?: HTMLElement | null;
  onChangeProgramme: (id: string) => void;
  onClose: () => void;
}

interface AssistantReply {
  answer: string;
  citations: Array<{ title: string; heading: string; effectiveDate: string }>;
  handoffSuggested: boolean;
  mode: string;
}

export const LetsTalkSheet: FC<LetsTalkSheetProps> = ({
  isOpen,
  programmeId,
  sourcePage,
  catalog,
  returnFocusEl,
  onChangeProgramme,
  onClose,
}) => {
  const [view, setView] = useState<SheetView>('home');
  const [selectedProgId, setSelectedProgId] = useState(programmeId);
  const [showProgPicker, setShowProgPicker] = useState(false);

  // Preserved form inputs across view switches
  const [fullName, setFullName] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('Beginner');
  const [preferredSession, setPreferredSession] = useState('Morning');
  const [message, setMessage] = useState('');
  const [followUpConsent, setFollowUpConsent] = useState(false);
  const [whatsappConsent, setWhatsappConsent] = useState(false);

  // Assistant state
  const [question, setQuestion] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantReply, setAssistantReply] = useState<AssistantReply | null>(null);

  // Submission state
  const submissionIdRef = useRef<string>(createClientSubmissionId());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [committedRef, setCommittedRef] = useState<string | null>(null);

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Sync originating programme whenever opened
  useEffect(() => {
    if (isOpen) {
      setSelectedProgId(programmeId || 'little-waves');
      setShowProgPicker(false);
      setView('home');
      setAssistantReply(null);
      setCommittedRef(null);
      setFormError(null);
      setFieldErrors({});
      submissionIdRef.current = createClientSubmissionId();
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      window.setTimeout(() => closeBtnRef.current?.focus(), 20);
      return () => {
        document.body.style.overflow = prevOverflow;
        if (returnFocusEl && typeof returnFocusEl.focus === 'function') {
          window.setTimeout(() => returnFocusEl.focus(), 10);
        }
      };
    }
  }, [isOpen, programmeId, returnFocusEl]);

  // Escape key & focus trap inside sheet
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusables = sheetRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const progList = SWIMORA_CONFIG.programmes;
  const activeProg = progList.find((p) => p.id === selectedProgId || p.enquiryProgrammeId === selectedProgId) || progList[0];
  const liveProg = catalog?.programmes.find((p) => p.id === activeProg.id) || null;
  const liveBatches = liveProg?.availability || [];
  const isChildProg = activeProg.id === 'little-waves';
  const whatsappUrl = buildWhatsAppLink(`Hi Swimora, I'd like to ask about ${activeProg.shortTitle}.`);

  const askAssistant = async (queryText: string) => {
    setAssistantLoading(true);
    try {
      const res = await fetch('/api/public/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: queryText, programmeId: activeProg.id }),
      });
      const data = await res.json();
      setAssistantReply(data);
    } catch {
      setAssistantReply({
        answer: 'The assistant is temporarily unavailable. Please use the enquiry form to talk directly with the Swimora team.',
        citations: [],
        handoffSuggested: true,
        mode: 'offline_fallback',
      });
    } finally {
      setAssistantLoading(false);
    }
  };

  const handleOpenFees = () => {
    setView('fees');
    void askAssistant(`What are the fees for ${activeProg.shortTitle}?`);
  };

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    void askAssistant(question.trim());
  };

  const handleEnquirySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'lets_talk',
          fullName,
          isChildEnquiry: isChildProg,
          guardianName: isChildProg ? guardianName : '',
          contactNumber,
          email,
          programmeId: activeProg.enquiryProgrammeId,
          experienceLevel,
          preferredSession,
          message,
          sourcePage,
          followUpConsent,
          whatsappConsent,
          clientSubmissionId: submissionIdRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.errors) setFieldErrors(data.errors);
        setFormError(data?.error || 'Could not submit enquiry. Please review highlighted fields.');
        return;
      }
      setCommittedRef(String(data.referenceId || ''));
    } catch {
      setFormError('Unable to reach Swimora right now. Your input has been preserved — please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const calendlyEnabled = Boolean(catalog?.features?.calendlyEnabled && catalog?.features?.calendlyBookingUrl);

  return (
    <div
      className="lt-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lets-talk-title"
      onClick={onClose}
    >
      <div className="lt-sheet" ref={sheetRef} onClick={(e) => e.stopPropagation()}>
        {/* Header — Navy panel matching Blueprint Page 2 */}
        <div className="lt-header">
          <div>
            <h2 id="lets-talk-title" className="lt-title">Let’s Talk</h2>
            <p className="lt-subtitle">Connect with Swimora</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="lt-close"
            onClick={onClose}
            aria-label="Close Let's Talk panel"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Originating Programme Context Bar */}
        <div className="lt-context">
          <div className="lt-context-row">
            <span className="lt-context-label">
              {activeProg.shortTitle.toUpperCase()} / {activeProg.pillarId.toUpperCase()}
            </span>
            <button
              type="button"
              className="lt-change-btn"
              onClick={() => setShowProgPicker((v) => !v)}
            >
              {showProgPicker ? 'Done' : 'Change programme'}
            </button>
          </div>
          {showProgPicker && (
            <div style={{ marginTop: 8 }}>
              <label htmlFor="lt-prog-select" className="sr-only">Choose programme</label>
              <select
                id="lt-prog-select"
                className="form-select"
                value={activeProg.id}
                onChange={(e) => {
                  setSelectedProgId(e.target.value);
                  onChangeProgramme(e.target.value);
                  setShowProgPicker(false);
                }}
              >
                {progList.map((p) => (
                  <option key={p.id} value={p.id}>{p.shortTitle}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="lt-body">
          {view !== 'home' && (
            <button type="button" className="lt-back-btn" onClick={() => setView('home')}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>All options</span>
            </button>
          )}

          {view === 'home' && (
            <div>
              <div className="lt-bubble">
                Interested in <strong>{activeProg.shortTitle}</strong>? I can help you find a batch or ask the team to confirm the fee.
              </div>
              <div className="lt-actions-stack">
                <button type="button" className="lt-action-btn lt-action-primary" onClick={handleOpenFees}>
                  <span>Ask about fees</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="lt-action-btn" onClick={() => setView('batches')}>
                  <span>View available batches</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="lt-action-btn" onClick={() => setView('book')}>
                  <span>{calendlyEnabled ? 'Book a call' : 'Request a callback'}</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
                <button type="button" className="lt-action-btn" onClick={() => setView('team')}>
                  <span>Talk to the team</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
              {whatsappUrl && (
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="lt-wa-link">
                  <MessageCircle size={16} aria-hidden="true" />
                  <span>Message on WhatsApp</span>
                </a>
              )}
              <p className="lt-footnote">
                {catalog?.features?.aiSupportEnabled === false ? 'Guided enquiry form' : 'AI assistant'} • Human help available
              </p>
            </div>
          )}

          {view === 'fees' && (
            <div>
              {assistantLoading ? (
                <div className="lt-bubble">Checking published Swimora information…</div>
              ) : assistantReply ? (
                <div className="lt-bubble" style={{ whiteSpace: 'pre-line' }}>
                  {assistantReply.answer}
                  {assistantReply.citations.length > 0 && (
                    <div className="lt-citations">
                      {assistantReply.citations.map((c, idx) => (
                        <div key={idx}>
                          Source: {c.title} — {c.heading} (effective {c.effectiveDate})
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              <form onSubmit={handleAskSubmit} className="lt-ask-row">
                <label htmlFor="lt-question" className="sr-only">Ask a question</label>
                <input
                  id="lt-question"
                  type="text"
                  className="form-input"
                  placeholder="Ask about fees, eligibility or timings…"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <button type="submit" className="btn btn-navy" aria-label="Send question" disabled={assistantLoading}>
                  <Send size={16} aria-hidden="true" />
                </button>
              </form>

              <button type="button" className="btn btn-aqua" style={{ width: '100%', marginTop: 14 }} onClick={() => setView('team')}>
                Ask Swimora team to confirm fee
              </button>
            </div>
          )}

          {view === 'batches' && (
            <div>
              <h3 className="lt-section-heading">Available batches (IST)</h3>
              {liveBatches.length === 0 ? (
                <p className="lt-muted">No open public batches are listed for {activeProg.shortTitle} right now. Send an enquiry and our team will share upcoming timings.</p>
              ) : (
                <div className="lt-batch-list">
                  {liveBatches.map((b) => (
                    <div key={b.id} className="lt-batch-card">
                      <div>
                        <div className="lt-batch-name">{b.name}</div>
                        <div className="lt-batch-meta">{b.startTimeLocal}–{b.endTimeLocal} IST · {b.trainerName}</div>
                      </div>
                      <span className={`lt-badge ${b.availabilityLabel.startsWith('Full') ? 'lt-badge-warn' : b.availabilityLabel.startsWith('Limited') ? 'lt-badge-amber' : 'lt-badge-ok'}`}>
                        {b.availabilityLabel}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="btn btn-aqua" style={{ width: '100%', marginTop: 16 }} onClick={() => setView('team')}>
                Enquire about a batch
              </button>
            </div>
          )}

          {view === 'book' && (
            <div>
              <h3 className="lt-section-heading">
                <Calendar size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
                {calendlyEnabled ? 'Book a consultation call' : 'Request a callback'}
              </h3>
              <p className="lt-muted" style={{ marginBottom: 14 }}>
                A consultation call helps confirm suitability and fees. A call alone never allocates a class seat or activates a plan.
              </p>
              {calendlyEnabled ? (
                <div>
                  <a
                    href={`${catalog?.features.calendlyBookingUrl}?utm_content=${encodeURIComponent(committedRef || activeProg.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-aqua"
                    style={{ width: '100%' }}
                  >
                    Open Calendly Booking Page
                  </a>
                  <p className="lt-footnote" style={{ marginTop: 10 }}>
                    Or leave your contact details below so our team can follow up.
                  </p>
                </div>
              ) : (
                <div className="lt-bubble">
                  Online call scheduling is not enabled yet. Leave your phone number via <strong>Request a callback</strong> and Swimora will reach out.
                </div>
              )}
              <button type="button" className="btn btn-outline-navy" style={{ width: '100%', marginTop: 12 }} onClick={() => setView('team')}>
                Request a callback
              </button>
            </div>
          )}

          {view === 'team' && (
            <div>
              {committedRef ? (
                <div className="form-alert form-alert-success" role="status">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 6 }}>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>Enquiry received!</span>
                  </div>
                  <p style={{ fontSize: '0.92rem' }}>
                    Reference: <strong>{committedRef}</strong> for <strong>{activeProg.shortTitle}</strong>.
                    Our team will follow up shortly.
                  </p>
                  <button type="button" className="btn btn-outline-navy" style={{ marginTop: 12, width: '100%' }} onClick={onClose}>
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleEnquirySubmit} noValidate>
                  {formError && (
                    <div className="form-alert form-alert-error" role="alert">
                      <AlertCircle size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
                      {formError}
                    </div>
                  )}

                  <div className="form-field">
                    <label htmlFor="lt-name" className="form-label">
                      {isChildProg ? 'Child swimmer name *' : 'Your name *'}
                    </label>
                    <input id="lt-name" type="text" className="form-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                    {fieldErrors.fullName && <span className="form-error">{fieldErrors.fullName}</span>}
                  </div>

                  {isChildProg && (
                    <div className="form-field">
                      <label htmlFor="lt-guardian" className="form-label">Parent / guardian name</label>
                      <input id="lt-guardian" type="text" className="form-input" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} />
                    </div>
                  )}

                  <div className="form-field">
                    <label htmlFor="lt-phone" className="form-label">Phone number *</label>
                    <input id="lt-phone" type="tel" className="form-input" value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} required />
                    {fieldErrors.contactNumber && <span className="form-error">{fieldErrors.contactNumber}</span>}
                  </div>

                  <div className="form-field">
                    <label htmlFor="lt-email" className="form-label">Email (optional)</label>
                    <input id="lt-email" type="email" className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} />
                    {fieldErrors.email && <span className="form-error">{fieldErrors.email}</span>}
                  </div>

                  <div className="form-grid-2">
                    <div className="form-field">
                      <label htmlFor="lt-skill" className="form-label">Skill level</label>
                      <select id="lt-skill" className="form-select" value={experienceLevel} onChange={(e) => setExperienceLevel(e.target.value)}>
                        <option value="Beginner">Beginner</option>
                        <option value="Some experience">Some experience</option>
                        <option value="Confident swimmer">Confident swimmer</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="lt-slot" className="form-label">Preferred slot</label>
                      <select id="lt-slot" className="form-select" value={preferredSession} onChange={(e) => setPreferredSession(e.target.value)}>
                        <option value="Morning">Morning</option>
                        <option value="Afternoon">Afternoon</option>
                        <option value="Evening">Evening</option>
                        <option value="Flexible">Flexible</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-field">
                    <label htmlFor="lt-msg" className="form-label">Message (optional)</label>
                    <textarea id="lt-msg" className="form-textarea" style={{ minHeight: 72 }} value={message} onChange={(e) => setMessage(e.target.value)} />
                  </div>

                  <label className="lt-checkbox">
                    <input type="checkbox" checked={followUpConsent} onChange={(e) => setFollowUpConsent(e.target.checked)} />
                    <span>I give permission for Swimora to contact me regarding this enquiry. *</span>
                  </label>
                  {fieldErrors.followUpConsent && <div className="form-error" style={{ marginBottom: 8 }}>{fieldErrors.followUpConsent}</div>}

                  <label className="lt-checkbox" style={{ marginBottom: 14 }}>
                    <input type="checkbox" checked={whatsappConsent} onChange={(e) => setWhatsappConsent(e.target.checked)} />
                    <span>Send me updates and confirmations on WhatsApp (optional, separate consent).</span>
                  </label>

                  <button type="submit" className="btn btn-aqua" style={{ width: '100%' }} disabled={submitting}>
                    {submitting ? 'Sending…' : 'Submit Enquiry'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

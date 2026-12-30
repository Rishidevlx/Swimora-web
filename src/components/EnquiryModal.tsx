import { useEffect } from 'react';
import type { FC } from 'react';
import { X } from 'lucide-react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';
import { EnquiryForm, type EnquiryPrefill } from './EnquiryForm';

interface EnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  prefill?: EnquiryPrefill;
  simulateFailure?: boolean;
}

export const EnquiryModal: FC<EnquiryModalProps> = ({
  isOpen,
  onClose,
  prefill,
  simulateFailure,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enquiry-modal-heading"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          aria-label="Close enquiry dialog"
        >
          <X size={20} aria-hidden="true" />
        </button>

        <span className="section-eyebrow">SWIMORA</span>
        <h2 id="enquiry-modal-heading" style={{ fontSize: '1.4rem', marginBottom: 6 }}>
          {SWIMORA_CONFIG.contactCopy.formHeading}
        </h2>
        <p style={{ fontSize: '0.9375rem', color: 'var(--charcoal)', marginBottom: 18 }}>
          {SWIMORA_CONFIG.contactCopy.formIntro}
        </p>

        <EnquiryForm
          idPrefix="modal-form"
          prefill={prefill}
          simulateFailure={simulateFailure}
        />
      </div>
    </div>
  );
};

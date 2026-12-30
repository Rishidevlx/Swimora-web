import { useState } from 'react';
import type { FC, FormEvent } from 'react';
import { ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  SWIMORA_CONFIG,
  TEST_MODE_APPROVED_INR_PLAN,
  type SwimmingProgramme,
} from '../data/swimoraConfig';
import { formatInrCurrency } from '../utils/currency';
import type { PublicCatalogData } from './LetsTalkSheet';

interface MembershipSectionProps {
  catalog?: PublicCatalogData | null;
  onOpenLetsTalk: (programmeId: string, triggerEl: HTMLElement | null) => void;
  enableTestBookingMode: boolean;
}

interface BookingReceipt {
  bookingRef: string;
  planName: string;
  currency: string;
  amountInr: number;
  unit: string;
  formattedAmount: string;
  customerName: string;
  createdAt: string;
}

export const MembershipSection: FC<MembershipSectionProps> = ({
  catalog,
  onOpenLetsTalk,
  enableTestBookingMode,
}) => {
  const { fees, programmes } = SWIMORA_CONFIG;

  const [customerName, setCustomerName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BookingReceipt | null>(null);

  const handleTestBookingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBookingError(null);
    setReceipt(null);
    setIsSubmittingBooking(true);

    try {
      const response = await fetch('/api/test-bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: customerName,
          contactNumber,
          plan: TEST_MODE_APPROVED_INR_PLAN,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setBookingError(data.error || 'Could not complete the test-mode booking.');
        return;
      }
      setReceipt(data.booking);
    } catch {
      setBookingError('Network error while contacting the booking endpoint.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const testPlanFormatted = formatInrCurrency(
    TEST_MODE_APPROVED_INR_PLAN.amountInr,
    TEST_MODE_APPROVED_INR_PLAN.unit
  );

  return (
    <section id="fees" className="section section-mist" aria-labelledby="fees-heading">
      <span id="membership" className="sr-only" aria-hidden="true" />

      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{fees.eyebrow}</span>
          <h2 id="fees-heading" className="section-title">
            {fees.heading}
          </h2>
          <p className="section-lead">{fees.intro}</p>
        </div>

        <div className="fees-grid">
          {programmes.map((prog: SwimmingProgramme) => {
            const live = catalog?.programmes.find((p) => p.id === prog.id);
            const publicFeeLabel =
              live?.feePolicy === 'public_approved' && live.publicFee
                ? live.publicFee.formatted
                : prog.feeStatus === 'confirmed'
                  ? formatInrCurrency(prog.amountInr, prog.feeUnit)
                  : null;

            return (
              <article key={prog.id} className="fee-card">
                <h3>{prog.title}</h3>
                {publicFeeLabel ? (
                  <p style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--ocean-navy)' }}>
                    {publicFeeLabel}
                  </p>
                ) : (
                  <p className="fee-note">Fee confirmed by the SWIMORA team.</p>
                )}

                <div style={{ marginTop: 'auto', paddingTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-outline-navy"
                    style={{ width: '100%' }}
                    onClick={(e) => onOpenLetsTalk(prog.id, e.currentTarget)}
                  >
                    <span>{fees.ctaLabel}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {enableTestBookingMode && (
          <div id="test-inr-booking" className="test-booking-panel" aria-label="Test Mode Confirmed INR Booking">
            <span className="section-eyebrow">Test Mode Only · Verified INR Plan Fixture</span>
            <h3 style={{ fontSize: '1.3rem', marginBottom: 6 }}>{TEST_MODE_APPROVED_INR_PLAN.name}</h3>
            <p style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--pool-blue-dark)', marginBottom: 10 }}>
              {testPlanFormatted}
            </p>
            <ul style={{ paddingLeft: 20, fontSize: '0.9rem', color: 'var(--charcoal)', marginBottom: 18 }}>
              {TEST_MODE_APPROVED_INR_PLAN.terms.map((term, idx) => (
                <li key={idx}>{term}</li>
              ))}
            </ul>

            {receipt ? (
              <div className="form-alert form-alert-success" role="status">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 6 }}>
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <span>Test-Mode Booking Confirmed ({receipt.bookingRef})</span>
                </div>
                <p>
                  Plan: <strong>{receipt.planName}</strong> · Currency: <strong>{receipt.currency}</strong> · Amount:{' '}
                  <strong>{receipt.formattedAmount}</strong> (numeric: {receipt.amountInr}).
                </p>
              </div>
            ) : (
              <form onSubmit={handleTestBookingSubmit} noValidate>
                {bookingError && (
                  <div className="form-alert form-alert-error" role="alert">
                    <AlertCircle size={16} style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
                    {bookingError}
                  </div>
                )}
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="test-booking-name" className="form-label">Full name</label>
                    <input
                      id="test-booking-name"
                      type="text"
                      className="form-input"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="test-booking-phone" className="form-label">Contact number</label>
                    <input
                      id="test-booking-phone"
                      type="tel"
                      className="form-input"
                      value={contactNumber}
                      onChange={(e) => setContactNumber(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-navy" disabled={isSubmittingBooking}>
                  {isSubmittingBooking
                    ? 'Processing test booking...'
                    : `Confirm Test Booking (${testPlanFormatted})`}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

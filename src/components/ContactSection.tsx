import { useState } from 'react';
import type { FC } from 'react';
import { MapPin, Phone, Mail, MessageCircle, ExternalLink } from 'lucide-react';
import { SWIMORA_CONFIG, buildWhatsAppLink } from '../data/swimoraConfig';
import { EnquiryForm, type EnquiryPrefill } from './EnquiryForm';
import { CorporateRequestForm } from './CorporateRequestForm';

interface ContactSectionProps {
  prefill?: EnquiryPrefill;
  simulateFailure?: boolean;
}

export const ContactSection: FC<ContactSectionProps> = ({ prefill, simulateFailure }) => {
  const { contact, contactCopy } = SWIMORA_CONFIG;
  const whatsappUrl = buildWhatsAppLink();
  const [formTab, setFormTab] = useState<'individual' | 'corporate'>('individual');

  const hasAnyVerifiedContact =
    contact.address.verified ||
    contact.phone.verified ||
    contact.whatsapp.verified ||
    contact.email.verified ||
    contact.googleMapsUrl.verified ||
    contact.socialLinks.instagram.verified ||
    contact.socialLinks.facebook.verified;

  return (
    <section id="contact" className="section section-white" aria-labelledby="contact-heading">
      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{contactCopy.eyebrow}</span>
          <h2 id="contact-heading" className="section-title">
            {contactCopy.heading}
          </h2>
          <p className="section-lead">{contactCopy.intro}</p>
        </div>

        <div className="contact-grid">
          <div className="contact-card" style={{ backgroundColor: 'var(--mist-grey)' }}>
            <h3 style={{ fontSize: '1.2rem', marginBottom: 8 }}>{contactCopy.contactHeading}</h3>

            {hasAnyVerifiedContact ? (
              <ul className="contact-list">
                {contact.address.verified && contact.address.value && (
                  <li>
                    <MapPin size={18} aria-hidden="true" />
                    <span>{contact.address.value}</span>
                  </li>
                )}
                {contact.phone.verified && contact.phone.value && (
                  <li>
                    <Phone size={18} aria-hidden="true" />
                    <a href={`tel:${contact.phone.value.raw}`} className="text-link" style={{ minHeight: 28 }}>
                      {contact.phone.value.display}
                    </a>
                  </li>
                )}
                {whatsappUrl && contact.whatsapp.value && (
                  <li>
                    <MessageCircle size={18} aria-hidden="true" />
                    <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="text-link" style={{ minHeight: 28 }}>
                      {contact.whatsapp.value.display}
                    </a>
                  </li>
                )}
                {contact.email.verified && contact.email.value && (
                  <li>
                    <Mail size={18} aria-hidden="true" />
                    <a href={`mailto:${contact.email.value}`} className="text-link" style={{ minHeight: 28 }}>
                      {contact.email.value}
                    </a>
                  </li>
                )}
                {contact.googleMapsUrl.verified && contact.googleMapsUrl.value && (
                  <li>
                    <ExternalLink size={18} aria-hidden="true" />
                    <a href={contact.googleMapsUrl.value} target="_blank" rel="noopener noreferrer" className="text-link" style={{ minHeight: 28 }}>
                      Google Maps
                    </a>
                  </li>
                )}
              </ul>
            ) : (
              <p style={{ color: 'var(--muted-slate)', lineHeight: 1.6, fontSize: '0.95rem' }}>
                Verified contact details will be published here once confirmed by the SWIMORA team. Use the enquiry form to reach us.
              </p>
            )}
          </div>

          <div className="contact-card">
            <div className="lt-tab-switch" role="tablist" aria-label="Enquiry type">
              <button
                type="button"
                role="tab"
                aria-selected={formTab === 'individual'}
                className={`lt-tab-btn ${formTab === 'individual' ? 'active' : ''}`}
                onClick={() => setFormTab('individual')}
              >
                General / Admissions
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={formTab === 'corporate'}
                className={`lt-tab-btn ${formTab === 'corporate' ? 'active' : ''}`}
                onClick={() => setFormTab('corporate')}
              >
                Corporate Swim Request
              </button>
            </div>

            {formTab === 'individual' ? (
              <>
                <h3 style={{ fontSize: '1.35rem', marginBottom: 6 }}>{contactCopy.formHeading}</h3>
                <p style={{ color: 'var(--charcoal)', fontSize: '0.95rem', marginBottom: 20 }}>
                  {contactCopy.formIntro}
                </p>
                <EnquiryForm
                  idPrefix="contact-form"
                  prefill={prefill}
                  simulateFailure={simulateFailure}
                />
              </>
            ) : (
              <>
                <h3 style={{ fontSize: '1.35rem', marginBottom: 6 }}>Request a Corporate Swim Slot</h3>
                <p style={{ color: 'var(--charcoal)', fontSize: '0.95rem', marginBottom: 20 }}>
                  Submit your organisation’s preferred date and group size. Our team will verify pool availability before confirming.
                </p>
                <CorporateRequestForm />
              </>
            )}
          </div>
        </div>

        <div className="final-cta-band">
          <h3 className="section-title" style={{ fontSize: 'clamp(1.6rem, 2.8vw, 2.3rem)' }}>
            {contactCopy.finalCtaHeading}
          </h3>
          <p className="section-lead">{contactCopy.finalCtaBody}</p>
          <p className="final-cta-signature">{contactCopy.finalCtaSignature}</p>
        </div>
      </div>
    </section>
  );
};

import type { FC } from 'react';
import { ArrowUp } from 'lucide-react';
import { SWIMORA_CONFIG, buildWhatsAppLink } from '../data/swimoraConfig';
import { BrandLogo } from './BrandLogo';

interface FooterProps {
  onOpenStaff: () => void;
}

const currentYear = new Date().getFullYear();

export const Footer: FC<FooterProps> = ({ onOpenStaff }) => {
  const { contact, brand, programmes } = SWIMORA_CONFIG;
  const whatsappUrl = buildWhatsAppLink();

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      {/* One restrained wave crest above the Ocean Navy footer */}
      <div className="footer-wave" aria-hidden="true" style={{ backgroundColor: 'var(--mist-grey)' }}>
        <svg viewBox="0 0 1440 56" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M0,28 C280,58 580,-2 920,28 C1180,50 1340,18 1440,26 L1440,56 L0,56 Z"
            fill="#0B1F3B"
          />
        </svg>
      </div>

      <footer className="site-footer" role="contentinfo">
        <div className="container">
          <div className="footer-grid">
            <div>
              <a href="#home" className="brand-logo-link" aria-label="SWIMORA Home">
                <BrandLogo variant="on-dark" size="footer" />
              </a>
              <p style={{ marginTop: 14, fontSize: '0.92rem', color: 'rgba(255,255,255,0.8)', maxWidth: 300 }}>
                {brand.tagline}
              </p>
            </div>

            <div>
              <h3 className="footer-heading">Explore</h3>
              <ul className="footer-links">
                <li><a href="#home" className="footer-link">Home</a></li>
                <li><a href="#about" className="footer-link">About SWIMORA</a></li>
                <li><a href="#find-your-programme" className="footer-link">Find your programme</a></li>
                <li><a href="#programmes" className="footer-link">All programmes</a></li>
                <li><a href="#coaching" className="footer-link">Coaching</a></li>
                <li><a href="#schedule" className="footer-link">Schedule</a></li>
                <li><a href="#fees" className="footer-link">Fees</a></li>
                <li><a href="#contact" className="footer-link">Contact</a></li>
              </ul>
            </div>

            <div>
              <h3 className="footer-heading">Programmes</h3>
              <ul className="footer-links">
                {programmes.map((prog) => (
                  <li key={prog.id}>
                    <a href={`#programme-${prog.id}`} className="footer-link">
                      {prog.shortTitle}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="footer-heading">Admissions</h3>
              <ul className="footer-links">
                <li><a href="#contact" className="footer-link">Enquire now</a></li>
                {contact.phone.verified && contact.phone.value && (
                  <li>
                    <a href={`tel:${contact.phone.value.raw}`} className="footer-link">
                      {contact.phone.value.display}
                    </a>
                  </li>
                )}
                {whatsappUrl && (
                  <li>
                    <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="footer-link">
                      WhatsApp
                    </a>
                  </li>
                )}
                {contact.email.verified && contact.email.value && (
                  <li>
                    <a href={`mailto:${contact.email.value}`} className="footer-link">
                      {contact.email.value}
                    </a>
                  </li>
                )}
                <li>
                  <button type="button" className="footer-link" onClick={onOpenStaff}>
                    Staff Portal
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© {currentYear} {brand.displayName}. All rights reserved.</span>
            <button
              type="button"
              onClick={scrollToTop}
              className="btn btn-outline-light"
              style={{ minHeight: 40, padding: '6px 14px', fontSize: '0.85rem' }}
              aria-label="Back to top"
            >
              <span>Back to top</span>
              <ArrowUp size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>
    </>
  );
};

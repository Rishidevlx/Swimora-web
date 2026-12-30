import type { FC } from 'react';
import { ArrowRight } from 'lucide-react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';
import type { CoachingFormatChoice, EnquiryProgrammeId } from '../utils/enquiryValidation';
import type { PublicCatalogData } from './LetsTalkSheet';

interface TrainersFacilitiesSectionProps {
  catalog?: PublicCatalogData | null;
  onEnquireCoaching: (coachingFormat: CoachingFormatChoice, programmeId?: EnquiryProgrammeId) => void;
}

export const TrainersFacilitiesSection: FC<TrainersFacilitiesSectionProps> = ({
  catalog,
  onEnquireCoaching,
}) => {
  const { coaching } = SWIMORA_CONFIG;
  const trainers = catalog?.trainers || [];

  return (
    <section id="coaching" className="section section-white" aria-labelledby="coaching-heading">
      <span id="facilities" className="sr-only" aria-hidden="true" />

      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{coaching.eyebrow}</span>
          <h2 id="coaching-heading" className="section-title">
            {coaching.heading}
          </h2>
          {coaching.introParagraphs.map((para, idx) => (
            <p key={idx} className="section-lead" style={{ marginBottom: 12 }}>
              {para}
            </p>
          ))}
        </div>

        <h3 style={{ fontSize: '1.35rem', marginBottom: 20 }}>{coaching.subheading}</h3>

        <div className="coaching-grid">
          {coaching.formats.map((format) => (
            <article key={format.id} className="coaching-card" style={{ backgroundColor: 'var(--mist-grey)' }}>
              <h3>{format.title}</h3>
              {format.tagline && <div className="coaching-tagline">{format.tagline}</div>}
              <p>{format.description}</p>
              <button
                type="button"
                className="btn btn-outline-navy"
                onClick={() => onEnquireCoaching(format.enquiryCoachingFormat, format.enquiryProgrammeId)}
              >
                <span>Enquire now</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>

        {trainers.length > 0 && (
          <div style={{ marginTop: 32 }}>
            <h3 style={{ fontSize: '1.25rem', marginBottom: 14 }}>Coaching Team</h3>
            <div className="coaching-grid">
              {trainers.map((t) => (
                <article key={t.id} className="coaching-card" style={{ backgroundColor: 'var(--white)', border: '1px solid var(--border-light)' }}>
                  <h4 style={{ fontSize: '1.08rem', marginBottom: 4 }}>{t.displayName}</h4>
                  {t.specialty && <div className="coaching-tagline">{t.specialty}</div>}
                  {t.bio && <p style={{ fontSize: '0.92rem' }}>{t.bio}</p>}
                </article>
              ))}
            </div>
          </div>
        )}

        <div className="info-card" style={{ marginTop: 28 }}>
          <h3>{coaching.environmentHeading}</h3>
          <p>{coaching.environmentText}</p>
        </div>
      </div>
    </section>
  );
};

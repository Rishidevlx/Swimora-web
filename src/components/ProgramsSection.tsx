import type { FC } from 'react';
import { ArrowRight, Link2, MessageSquare } from 'lucide-react';
import { SWIMORA_CONFIG, type SwimmingProgramme } from '../data/swimoraConfig';
import type { EnquiryProgrammeId } from '../utils/enquiryValidation';
import type { PublicCatalogData } from './LetsTalkSheet';

interface ProgramsSectionProps {
  highlightedProgrammeId?: string | null;
  catalog?: PublicCatalogData | null;
  onEnquireProgramme: (enquiryProgrammeId: EnquiryProgrammeId) => void;
  onOpenLetsTalk: (programmeId: string, triggerEl: HTMLElement | null) => void;
}

export const ProgramsSection: FC<ProgramsSectionProps> = ({
  highlightedProgrammeId,
  catalog,
  onEnquireProgramme,
  onOpenLetsTalk,
}) => {
  const { programmesIntro, programmes } = SWIMORA_CONFIG;

  return (
    <section id="programmes" className="section section-mist" aria-labelledby="programmes-heading">
      <span id="programs" className="sr-only" aria-hidden="true" />

      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{programmesIntro.eyebrow}</span>
          <h2 id="programmes-heading" className="section-title">
            {programmesIntro.heading}
          </h2>
          <p className="section-lead">{programmesIntro.lead}</p>
        </div>

        <p className="notice-bar" style={{ backgroundColor: 'var(--white)' }}>
          {programmesIntro.notice}
        </p>

        <div className="programmes-detail-list">
          {programmes.map((prog: SwimmingProgramme) => {
            const isHighlighted = highlightedProgrammeId === prog.id;
            const live = catalog?.programmes.find((p) => p.id === prog.id);
            const firstAvail = live?.availability?.[0];

            return (
              <article
                key={prog.id}
                id={`programme-${prog.id}`}
                className={`programme-detail-card ${isHighlighted ? 'highlighted' : ''}`}
              >
                <div className="programme-detail-media">
                  <img
                    src={prog.image}
                    alt={prog.imageAlt}
                    width={640}
                    height={420}
                    loading="lazy"
                  />
                </div>

                <div className="programme-detail-body">
                  <div className="programme-detail-top">
                    <span className="section-eyebrow" style={{ marginBottom: 0 }}>
                      Programme {prog.sourceCode}
                    </span>
                    <a
                      href={`#programme-${prog.id}`}
                      className="text-link"
                      style={{ minHeight: 36, fontSize: '0.85rem' }}
                      aria-label={`Direct link to ${prog.shortTitle}`}
                    >
                      <Link2 size={14} aria-hidden="true" />
                      <span>Direct link</span>
                    </a>
                  </div>

                  <h3 style={{ fontSize: 'clamp(1.25rem, 2vw, 1.55rem)', marginBottom: 6 }}>
                    {prog.title}
                  </h3>
                  <p className="programme-detail-tagline">{prog.subtitleTagline}</p>

                  {prog.descriptionParagraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}

                  {prog.learningFocus && prog.learningFocus.length > 0 && (
                    <>
                      <p style={{ fontWeight: 600, color: 'var(--ocean-navy)', marginTop: 6, marginBottom: 4 }}>
                        {prog.learningFocusTitle}
                      </p>
                      <ul className="programme-focus-list">
                        {prog.learningFocus.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </>
                  )}

                  {prog.audience && (
                    <div className="programme-audience-box">
                      <strong>For:</strong> {prog.audience}
                    </div>
                  )}

                  {prog.requiresCoachAssessment && (
                    <div className="assessment-alert" role="note">
                      Subject to coach assessment and programme availability.
                    </div>
                  )}

                  <div className="programme-detail-meta-row">
                    <span>
                      <strong>Fee:</strong>{' '}
                      {live?.feePolicy === 'public_approved' && live.publicFee
                        ? live.publicFee.formatted
                        : 'Confirmed by SWIMORA'}
                    </span>
                    {firstAvail && (
                      <span>
                        <strong>Next slot:</strong> {firstAvail.availabilityLabel}
                      </span>
                    )}
                    <a href="#schedule" className="text-link" style={{ minHeight: 32 }}>
                      View schedule
                    </a>
                  </div>

                  <div className="programme-action-row">
                    <button
                      type="button"
                      className="btn btn-aqua"
                      onClick={(e) => onOpenLetsTalk(prog.id, e.currentTarget)}
                    >
                      <MessageSquare size={16} aria-hidden="true" />
                      <span>Ask about fees &amp; admissions</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-navy"
                      onClick={() => onEnquireProgramme(prog.enquiryProgrammeId)}
                    >
                      <span>{prog.ctaLabel}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>

                    {prog.additionalEnquiryOptions?.map((extra) => (
                      <button
                        key={extra.enquiryProgrammeId}
                        type="button"
                        className="btn btn-outline-navy"
                        onClick={() => onEnquireProgramme(extra.enquiryProgrammeId)}
                      >
                        <span>{extra.label}</span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};

import type { FC, KeyboardEvent } from 'react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { SWIMORA_CONFIG, type ExperiencePillarId } from '../data/swimoraConfig';

interface ExperiencesSectionProps {
  activePillarId: ExperiencePillarId;
  onSelectPillar: (id: ExperiencePillarId) => void;
  onOpenEnquiry: () => void;
}

export const ExperiencesSection: FC<ExperiencesSectionProps> = ({
  activePillarId,
  onSelectPillar,
  onOpenEnquiry,
}) => {
  const { brand, introSection, experiencesHeading, experiencePillars, homeWhyPreview, homeClosingCta } =
    SWIMORA_CONFIG;
  const activePillar = experiencePillars.find((p) => p.id === activePillarId) || experiencePillars[0];

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectPillar(experiencePillars[(currentIndex + 1) % experiencePillars.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectPillar(
        experiencePillars[(currentIndex - 1 + experiencePillars.length) % experiencePillars.length].id
      );
    }
  };

  return (
    <section id="experiences" className="section section-mist" aria-labelledby="intro-heading">
      {experiencePillars.map((pillar) => (
        <span key={pillar.id} id={`pillar-${pillar.id}`} className="sr-only" aria-hidden="true" />
      ))}

      <div className="container">
        {/* Preserved original opening paragraphs + Introductory section */}
        <div className="intro-copy-grid">
          <h2 id="intro-heading" className="section-title">
            {introSection.heading}
          </h2>
          {introSection.openingParagraphs.map((paragraph, idx) => (
            <p key={`open-${idx}`}>{paragraph}</p>
          ))}
          {introSection.paragraphs.map((paragraph, idx) => (
            <p key={`intro-${idx}`}>{paragraph}</p>
          ))}
          <a href={introSection.ctaHref} className="btn btn-navy" style={{ marginTop: 8 }}>
            <span>{introSection.ctaLabel}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </a>
        </div>

        {/* Brand Snapshot & Five Experience Pillars */}
        <div className="snapshot-box" aria-label="SWIMORA Brand Snapshot">
          <h3 style={{ fontSize: '1.25rem', marginBottom: 4 }}>{brand.snapshotHeading}</h3>
          <p style={{ color: 'var(--pool-blue-dark)', fontWeight: 600, marginBottom: 8 }}>
            {brand.snapshotSubheading}
          </p>
          <p style={{ color: 'var(--charcoal)', maxWidth: '72ch' }}>{brand.snapshot}</p>
          <h4 style={{ fontSize: '1rem', marginTop: 18 }}>{brand.pillarsHeading}</h4>
          <div className="pillar-definitions-grid">
            {brand.pillarDefinitions.map((def) => (
              <div key={def.id} className="pillar-def-item">
                <strong>{def.label}</strong> — {def.text}
              </div>
            ))}
          </div>
        </div>

        {/* Explore the SWIMORA experience (tabs on desktop/tablet, accordions on mobile) */}
        <div className="section-header">
          <h2 id="experiences-heading" className="section-title">
            {experiencesHeading}
          </h2>
        </div>

        <div className="pillars-tablist" role="tablist" aria-label="The five experience pillars">
          {experiencePillars.map((pillar, idx) => {
            const isSelected = pillar.id === activePillar.id;
            return (
              <button
                key={pillar.id}
                type="button"
                id={`tab-pillar-${pillar.id}`}
                role="tab"
                aria-selected={isSelected}
                aria-controls={`panel-pillar-${pillar.id}`}
                tabIndex={isSelected ? 0 : -1}
                className={`pillar-tab ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectPillar(pillar.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {pillar.tabLabel}
              </button>
            );
          })}
        </div>

        <div
          id={`panel-pillar-${activePillar.id}`}
          role="tabpanel"
          aria-labelledby={`tab-pillar-${activePillar.id}`}
          className="pillar-panel"
        >
          <div className="pillar-panel-media">
            <img
              src={activePillar.image}
              alt={activePillar.imageAlt}
              width={640}
              height={400}
              loading="lazy"
            />
          </div>
          <div>
            <h3 className="pillar-panel-heading">{activePillar.heading}</h3>
            <p className="pillar-panel-desc">{activePillar.shortDesc}</p>
            <a href={activePillar.targetAnchor} className="btn btn-navy">
              <span>{activePillar.ctaLabel}</span>
              <ArrowRight size={17} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="pillars-accordion">
          {experiencePillars.map((pillar) => {
            const isExpanded = pillar.id === activePillar.id;
            return (
              <div key={pillar.id} className="pillar-accordion-item">
                <button
                  type="button"
                  className="pillar-accordion-trigger"
                  aria-expanded={isExpanded}
                  aria-controls={`acc-pillar-${pillar.id}`}
                  onClick={() => onSelectPillar(pillar.id)}
                >
                  <span>{pillar.heading}</span>
                  <ChevronDown
                    size={18}
                    aria-hidden="true"
                    style={{
                      transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>
                {isExpanded && (
                  <div id={`acc-pillar-${pillar.id}`} className="pillar-accordion-body">
                    <img
                      src={pillar.image}
                      alt={pillar.imageAlt}
                      width={640}
                      height={400}
                      loading="lazy"
                    />
                    <p className="pillar-panel-desc">{pillar.shortDesc}</p>
                    <a href={pillar.targetAnchor} className="btn btn-navy" style={{ width: '100%' }}>
                      <span>{pillar.ctaLabel}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Homepage Why SWIMORA? preview */}
        <div className="why-preview-box">
          <span className="section-eyebrow">{homeWhyPreview.eyebrow}</span>
          <h3 className="section-title" style={{ fontSize: 'clamp(1.5rem, 2.5vw, 2.1rem)' }}>
            {homeWhyPreview.heading}
          </h3>
          <p className="section-lead">{homeWhyPreview.intro}</p>
          <ul className="check-list">
            {homeWhyPreview.bullets.map((bullet, idx) => (
              <li key={idx} className="check-list-item">
                <Check size={18} aria-hidden="true" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
          <p style={{ color: 'var(--charcoal)', marginBottom: 20 }}>{homeWhyPreview.closing}</p>
          <a href={homeWhyPreview.ctaHref} className="btn btn-outline-navy">
            {homeWhyPreview.ctaLabel}
          </a>
        </div>

        {/* Homepage closing call to action */}
        <div className="closing-cta-card">
          <h3>{homeClosingCta.heading}</h3>
          <p>{homeClosingCta.body}</p>
          <div className="cta-row">
            <button type="button" onClick={onOpenEnquiry} className="btn btn-aqua">
              {homeClosingCta.primaryLabel}
            </button>
            <a href="#contact" className="btn btn-outline-light">
              {homeClosingCta.secondaryLabel}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};

import type { FC } from 'react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';

export const AboutSection: FC = () => {
  const { about } = SWIMORA_CONFIG;

  return (
    <section id="about" className="section section-white" aria-labelledby="about-heading">
      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{about.sectionTitle}</span>
          <p style={{ color: 'var(--pool-blue-dark)', fontWeight: 600, marginBottom: 6 }}>
            {about.storyEyebrow}
          </p>
          <h2 id="about-heading" className="section-title">
            {about.storyHeading}
          </h2>
        </div>

        <div className="about-grid">
          <div className="about-copy">
            {about.storyParagraphs.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
            <p className="about-closing-line">{about.closingLine}</p>
          </div>

          <div className="mission-stack">
            <div className="info-card">
              <h3>{about.missionTitle}</h3>
              <p>{about.missionText}</p>
            </div>
            <div className="info-card">
              <h3>{about.visionTitle}</h3>
              <p>{about.visionText}</p>
            </div>
          </div>
        </div>

        <div style={{ marginTop: 32 }}>
          <h3 className="section-title" style={{ fontSize: 'clamp(1.4rem, 2.3vw, 1.9rem)' }}>
            {about.coachingApproachTitle}
          </h3>
          {about.coachingApproachIntro.map((paragraph, idx) => (
            <p key={idx} className="section-lead" style={{ maxWidth: 820, marginBottom: 12 }}>
              {paragraph}
            </p>
          ))}

          <ul className="principles-grid">
            {about.coachingPrinciples.map((principle, idx) => (
              <li key={idx} className="principle-card">
                <strong style={{ color: 'var(--ocean-navy)' }}>{principle.title}</strong>{' '}
                {principle.description}
              </li>
            ))}
          </ul>
        </div>

        <div className="journey-callout">
          <h3 style={{ fontSize: '1.2rem', marginBottom: 8 }}>{about.journeyTitle}</h3>
          <p style={{ color: 'var(--charcoal)', lineHeight: 1.65 }}>{about.journeyText}</p>
        </div>
      </div>
    </section>
  );
};

import type { FC } from 'react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';

export const WhySwimoraSection: FC = () => {
  const { whySwimora } = SWIMORA_CONFIG;

  return (
    <section id="why-swimora" className="section section-mist" aria-labelledby="why-swimora-heading">
      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">{whySwimora.eyebrow}</span>
          <h2 id="why-swimora-heading" className="section-title">
            {whySwimora.heading}
          </h2>
          <p className="section-lead">{whySwimora.intro}</p>
        </div>

        <div className="reasons-grid">
          {whySwimora.reasons.map((reason, idx) => (
            <article key={idx} className="reason-card">
              <h3>{reason.title}</h3>
              <p>{reason.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

import type { FC } from 'react';
import { ArrowRight } from 'lucide-react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';

export const ProgrammeDiscoverySection: FC = () => {
  return (
    <section
      id="find-your-programme"
      className="section section-white"
      aria-labelledby="discovery-heading"
      style={{ paddingTop: 'clamp(32px, 4vw, 56px)' }}
    >
      <div className="container">
        <div className="discovery-header-row">
          <h2 id="discovery-heading" className="section-title" style={{ marginBottom: 0 }}>
            Find your programme
          </h2>
          <a href="#programmes" className="text-link">
            <span>All programmes</span>
            <ArrowRight size={17} aria-hidden="true" />
          </a>
        </div>

        <div className="discovery-grid">
          {SWIMORA_CONFIG.programmes.map((prog) => (
            <article key={prog.id} className="discovery-card">
              <div className="discovery-card-media">
                <img
                  src={prog.image}
                  alt={prog.imageAlt}
                  width={640}
                  height={400}
                  loading="lazy"
                />
              </div>
              <div className="discovery-card-body">
                <h3 className="discovery-card-title">{prog.shortTitle}</h3>
                <p className="discovery-card-goal">{prog.discoverySummary}</p>
                <a href={`#programme-${prog.id}`} className="text-link" style={{ marginTop: 'auto' }}>
                  <span>View details</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

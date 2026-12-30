import { useState, useEffect, useCallback } from 'react';
import type { FC } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { SWIMORA_CONFIG, type GalleryPhoto } from '../data/swimoraConfig';

export const GallerySection: FC = () => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const items = SWIMORA_CONFIG.gallery;

  const handleClose = useCallback(() => setActiveIndex(null), []);
  const handlePrev = useCallback(() => {
    setActiveIndex((prev) => (prev === null ? null : prev > 0 ? prev - 1 : items.length - 1));
  }, [items.length]);
  const handleNext = useCallback(() => {
    setActiveIndex((prev) => (prev === null ? null : prev < items.length - 1 ? prev + 1 : 0));
  }, [items.length]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      else if (e.key === 'ArrowLeft') handlePrev();
      else if (e.key === 'ArrowRight') handleNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, handleClose, handlePrev, handleNext]);

  const current = activeIndex !== null ? items[activeIndex] : null;

  return (
    <section id="gallery" className="section section-mist" aria-labelledby="gallery-heading">
      <div className="container">
        <div className="section-header">
          <span className="section-eyebrow">Gallery</span>
          <h2 id="gallery-heading" className="section-title">
            SWIMORA
          </h2>
          <p className="section-lead">Illustrative swimming photography.</p>
        </div>

        <div className="gallery-grid">
          {items.map((item: GalleryPhoto, idx) => (
            <button
              key={item.id}
              type="button"
              className="gallery-card"
              onClick={() => setActiveIndex(idx)}
              aria-label={`View illustrative photo: ${item.title}`}
            >
              <img src={item.image} alt={item.alt} width={640} height={480} loading="lazy" />
              <div className="gallery-card-meta">
                <div className="gallery-card-title">{item.title}</div>
                <div className="gallery-card-caption">{item.caption}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {current && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo preview: ${current.title}`}
          onClick={handleClose}
        >
          <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close-btn" onClick={handleClose} aria-label="Close photo preview">
              <X size={20} aria-hidden="true" />
            </button>

            <img
              src={current.image}
              alt={current.alt}
              style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 12, background: '#0B1F3B' }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', marginBottom: 4 }}>{current.title}</h3>
                <p style={{ fontSize: '0.88rem', color: 'var(--muted-slate)' }}>{current.caption}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline-navy" onClick={handlePrev} aria-label="Previous photo">
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-outline-navy" onClick={handleNext} aria-label="Next photo">
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

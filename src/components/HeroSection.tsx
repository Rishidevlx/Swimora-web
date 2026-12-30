import { useState, useEffect, useRef } from 'react';
import type { FC } from 'react';
import { ArrowRight, Calendar, Pause, Play } from 'lucide-react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';

function shouldUseStaticHero(): boolean {
  if (typeof window === 'undefined') return false;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  const saveData = Boolean(conn?.saveData);
  return reducedMotion || saveData;
}

export const HeroSection: FC = () => {
  const { hero } = SWIMORA_CONFIG;
  const heroRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const userPausedRef = useRef(false);

  const [useStaticFallback, setUseStaticFallback] = useState<boolean>(shouldUseStaticHero);
  const [userPaused, setUserPaused] = useState(false);

  // Sync changes to prefers-reduced-motion
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setUseStaticFallback(true);
        videoRef.current?.pause();
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Pause video offscreen; only resume when returning if the user did NOT manually pause
  useEffect(() => {
    if (useStaticFallback) return;
    const sectionEl = heroRef.current;
    const videoEl = videoRef.current;
    if (!sectionEl || !videoEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting) {
          if (!userPausedRef.current) {
            void videoEl.play().catch(() => {
              // Autoplay blocked silently; poster remains cleanly visible
            });
          }
        } else {
          videoEl.pause();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(sectionEl);
    return () => observer.disconnect();
  }, [useStaticFallback]);

  const handleTogglePlayback = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.paused || userPaused) {
      userPausedRef.current = false;
      setUserPaused(false);
      void videoEl.play().catch(() => {
        setUseStaticFallback(true);
      });
    } else {
      userPausedRef.current = true;
      setUserPaused(true);
      videoEl.pause();
    }
  };

  return (
    <section id="home" ref={heroRef} className="hero-section" aria-label="SWIMORA">
      {/* Layer 1: Underwater media (dive poster fallback or muted inline video) */}
      <div className="hero-media-layer" aria-hidden="true">
        {useStaticFallback ? (
          <img
            src="/images/hero-poster.png"
            alt=""
            className="hero-media"
            fetchPriority="high"
          />
        ) : (
          <video
            ref={videoRef}
            src="/hero.mp4"
            poster="/images/hero-poster.png"
            className="hero-media"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            onError={() => setUseStaticFallback(true)}
          />
        )}
      </div>

      {/* Layer 2: Directional shade keeping left diver crisp & blending smoothly to Ocean Navy */}
      <div className="hero-shade-layer" aria-hidden="true" />

      {/* Layer 3: Real HTML copy in the right column */}
      <div className="container hero-content-wrap">
        <div className="hero-grid">
          <div className="hero-copy-col">
            <h1 className="hero-h1">
              {hero.headingLine1}
              <br className="hero-line-break" />{' '}
              {hero.headingLine2Prefix}{' '}
              <span className="hero-aqua-word">{hero.headingHighlight}</span>
            </h1>
            <p className="hero-intro">{hero.intro}</p>
            <div className="hero-actions">
              <a href={hero.primaryCtaHref} className="btn btn-aqua">
                <span>{hero.primaryCtaLabel}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <a href={hero.secondaryCtaHref} className="hero-schedule-link">
                <Calendar size={18} aria-hidden="true" />
                <span>{hero.secondaryCtaLabel}</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Layer 4: Real Pause / Play motion control */}
      {!useStaticFallback && (
        <button
          type="button"
          className="hero-motion-btn"
          onClick={handleTogglePlayback}
          aria-label={userPaused ? 'Play background video' : 'Pause background video'}
          aria-pressed={userPaused}
        >
          {userPaused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
        </button>
      )}

      {/* Layer 5: Shallow asymmetric layered SVG wave */}
      <div className="hero-wave-wrap" aria-hidden="true">
        <svg viewBox="0 0 1440 96" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          {/* Aqua Blue crest */}
          <path
            d="M0,48 C180,14 340,76 560,56 C780,36 1060,6 1440,34 L1440,96 L0,96 Z"
            fill="#00E5FF"
          />
          {/* Sky Aqua second layer */}
          <path
            d="M0,62 C220,24 410,82 680,58 C960,34 1180,22 1440,48 L1440,96 L0,96 Z"
            fill="#BBF7FF"
          />
          {/* Crisp White opening into programme discovery */}
          <path
            d="M0,74 C240,42 460,92 780,62 C1080,34 1260,36 1440,62 L1440,96 L0,96 Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    </section>
  );
};

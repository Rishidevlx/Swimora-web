import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { ProgrammeDiscoverySection } from './components/ProgrammeDiscoverySection';
import { ExperiencesSection } from './components/ExperiencesSection';
import { AboutSection } from './components/AboutSection';
import { ProgramsSection } from './components/ProgramsSection';
import { TrainersFacilitiesSection } from './components/TrainersFacilitiesSection';
import { WhySwimoraSection } from './components/WhySwimoraSection';
import { ScheduleSection } from './components/ScheduleSection';
import { MembershipSection } from './components/MembershipSection';
import { ContactSection } from './components/ContactSection';
import { GallerySection } from './components/GallerySection';
import { Footer } from './components/Footer';
import { FloatingWhatsApp } from './components/FloatingWhatsApp';
import { EnquiryModal } from './components/EnquiryModal';
import { LetsTalkSheet, type PublicCatalogData } from './components/LetsTalkSheet';
import type { EnquiryPrefill } from './components/EnquiryForm';
import type { ExperiencePillarId, ScheduleWindow } from './data/swimoraConfig';
import type { CoachingFormatChoice, EnquiryProgrammeId } from './utils/enquiryValidation';

// Lazy-load the protected Staff Control Panel so public hero video & ERP code stay cleanly separated
const ErpApp = lazy(() => import('./erp/ErpApp'));

const PILLAR_HASH_MAP: Record<string, ExperiencePillarId> = {
  '#pillar-learn': 'learn',
  '#pillar-train': 'train',
  '#pillar-move': 'move',
  '#pillar-connect': 'connect',
  '#pillar-unwind': 'unwind',
};

const OBSERVED_SECTIONS = [
  'home',
  'find-your-programme',
  'about',
  'programmes',
  'coaching',
  'why-swimora',
  'schedule',
  'fees',
  'contact',
  'gallery',
];

function isStaffRoutePath(pathname: string): boolean {
  return pathname === '/staff' || pathname.startsWith('/staff/');
}

export function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (isStaffRoutePath(pathname)) {
    return (
      <Suspense fallback={<div style={{ padding: 32, fontFamily: 'Inter, sans-serif' }}>Loading Swimora Pool Operations…</div>}>
        <ErpApp pathname={pathname} onNavigate={navigate} />
      </Suspense>
    );
  }

  return <PublicWebsite onOpenStaff={() => navigate('/staff/overview')} />;
}

function PublicWebsite({ onOpenStaff }: { onOpenStaff: () => void }) {
  const [activeSection, setActiveSection] = useState<string>('home');
  const [activePillarId, setActivePillarId] = useState<ExperiencePillarId>('learn');
  const [highlightedProgrammeId, setHighlightedProgrammeId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [prefill, setPrefill] = useState<EnquiryPrefill>({ nonce: 0 });
  const [catalog, setCatalog] = useState<PublicCatalogData | null>(null);

  // Accessible "Let's Talk" sheet shared across every programme card & fee card
  const [letsTalkOpen, setLetsTalkOpen] = useState(false);
  const [letsTalkProgrammeId, setLetsTalkProgrammeId] = useState<string>('little-waves');
  const [letsTalkTriggerEl, setLetsTalkTriggerEl] = useState<HTMLElement | null>(null);

  const searchParams = new URLSearchParams(window.location.search);
  const previewDraftSchedules = searchParams.get('scheduleMode') !== 'public-approved';
  const enableTestBookingMode = searchParams.get('testMode') === 'approved-inr-plan';
  const simulateEnquiryFailure = searchParams.get('simulateFailure') === '503';

  // Fetch allowlisted public catalog (gracefully falls back to SWIMORA_CONFIG if offline)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.programmes)) {
          setCatalog(data as PublicCatalogData);
        }
      })
      .catch(() => {
        // Static config remains usable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Track active navigation location accurately on scroll
  useEffect(() => {
    const onScroll = () => {
      const marker = window.scrollY + 140;
      let current = 'home';
      for (const id of OBSERVED_SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= marker) {
          current = id;
        }
      }
      setActiveSection(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToContact = useCallback(() => {
    const el = document.getElementById('contact');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      setModalOpen(true);
    }
  }, []);

  const updatePrefill = useCallback((next: Omit<EnquiryPrefill, 'nonce'>) => {
    setPrefill((prev) => ({
      ...prev,
      ...next,
      nonce: (prev.nonce || 0) + 1,
    }));
  }, []);

  // Support direct load, refresh, and browser back/forward for all hash targets including /#programme-little-waves
  useEffect(() => {
    const applyHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#programme-')) {
        const progId = hash.slice('#programme-'.length);
        setHighlightedProgrammeId(progId);
        const targetEl = document.getElementById(`programme-${progId}`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
        return;
      }
      setHighlightedProgrammeId(null);

      const mappedPillar = PILLAR_HASH_MAP[hash];
      if (mappedPillar) {
        setActivePillarId(mappedPillar);
        document.getElementById('experiences')?.scrollIntoView({ behavior: 'smooth' });
      } else if (hash === '#staff') {
        onOpenStaff();
      } else if (hash === '#programs') {
        document.getElementById('programmes')?.scrollIntoView({ behavior: 'smooth' });
      } else if (hash === '#membership') {
        document.getElementById('fees')?.scrollIntoView({ behavior: 'smooth' });
      } else if (hash === '#facilities') {
        document.getElementById('coaching')?.scrollIntoView({ behavior: 'smooth' });
      }
    };

    const timer = window.setTimeout(applyHash, 40);
    window.addEventListener('hashchange', applyHash);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('hashchange', applyHash);
    };
  }, [onOpenStaff]);

  const handleEnquireProgramme = (programmeId: EnquiryProgrammeId) => {
    updatePrefill({ programmeId });
    scrollToContact();
  };

  const handleOpenLetsTalk = (programmeId: string, triggerEl: HTMLElement | null) => {
    setLetsTalkProgrammeId(programmeId);
    setLetsTalkTriggerEl(triggerEl);
    setLetsTalkOpen(true);
  };

  const handleEnquireCoaching = (
    coachingFormat: CoachingFormatChoice,
    programmeId?: EnquiryProgrammeId
  ) => {
    updatePrefill({
      coachingFormat,
      ...(programmeId ? { programmeId } : {}),
    });
    scrollToContact();
  };

  const handleCheckAvailability = (win: ScheduleWindow | null) => {
    if (!win) {
      updatePrefill({
        preferredTimeWindow: '',
        selectableSessions: undefined,
        preferredSession: 'Flexible',
      });
    } else {
      updatePrefill({
        preferredTimeWindow: `${win.sessionGroup} · ${win.timeLabel}`,
        selectableSessions: win.selectableSessions,
        preferredSession: win.selectableSessions.length === 1 ? win.selectableSessions[0] : '',
      });
    }
    scrollToContact();
  };

  return (
    <div className="swimora-app">
      <a href="#main-content" className="skip-to-content">
        Skip to main content
      </a>

      <Navbar
        activeSection={activeSection}
        onOpenStaff={onOpenStaff}
      />

      <main id="main-content">
        <HeroSection />
        <ProgrammeDiscoverySection />
        <ExperiencesSection
          activePillarId={activePillarId}
          onSelectPillar={setActivePillarId}
          onOpenEnquiry={() => setModalOpen(true)}
        />
        <AboutSection />
        <ProgramsSection
          highlightedProgrammeId={highlightedProgrammeId}
          catalog={catalog}
          onEnquireProgramme={handleEnquireProgramme}
          onOpenLetsTalk={handleOpenLetsTalk}
        />
        <TrainersFacilitiesSection
          catalog={catalog}
          onEnquireCoaching={handleEnquireCoaching}
        />
        <WhySwimoraSection />
        <ScheduleSection
          previewDrafts={previewDraftSchedules}
          catalog={catalog}
          onCheckAvailability={handleCheckAvailability}
        />
        <MembershipSection
          catalog={catalog}
          onOpenLetsTalk={handleOpenLetsTalk}
          enableTestBookingMode={enableTestBookingMode}
        />
        <ContactSection
          prefill={prefill}
          simulateFailure={simulateEnquiryFailure}
        />
        <GallerySection />
      </main>

      <Footer onOpenStaff={onOpenStaff} />

      <FloatingWhatsApp />

      <EnquiryModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        prefill={prefill}
        simulateFailure={simulateEnquiryFailure}
      />

      <LetsTalkSheet
        isOpen={letsTalkOpen}
        programmeId={letsTalkProgrammeId}
        sourcePage={`${window.location.pathname}${window.location.hash || `#programme-${letsTalkProgrammeId}`}`}
        catalog={catalog}
        returnFocusEl={letsTalkTriggerEl}
        onChangeProgramme={setLetsTalkProgrammeId}
        onClose={() => setLetsTalkOpen(false)}
      />
    </div>
  );
}

export default App;

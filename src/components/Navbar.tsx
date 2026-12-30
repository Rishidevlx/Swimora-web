import { useState, useEffect, useRef } from 'react';
import type { FC } from 'react';
import { Menu, X, ChevronDown, ArrowUpRight } from 'lucide-react';
import { SWIMORA_CONFIG } from '../data/swimoraConfig';
import { BrandLogo } from './BrandLogo';

interface NavbarProps {
  activeSection: string;
  onOpenStaff: () => void;
}

export const Navbar: FC<NavbarProps> = ({ activeSection, onOpenStaff }) => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'about' | 'programmes' | null>(null);

  const headerRef = useRef<HTMLElement>(null);
  const aboutToggleRef = useRef<HTMLButtonElement>(null);
  const programmesToggleRef = useRef<HTMLButtonElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close menus on Escape (returning focus to trigger) and click-outside
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openDropdown === 'about') {
          setOpenDropdown(null);
          aboutToggleRef.current?.focus();
        } else if (openDropdown === 'programmes') {
          setOpenDropdown(null);
          programmesToggleRef.current?.focus();
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
          mobileToggleRef.current?.focus();
        }
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [openDropdown, mobileMenuOpen]);

  // Lock background scroll and focus close control when mobile drawer opens
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const closeAll = () => {
    setOpenDropdown(null);
    setMobileMenuOpen(false);
  };

  const isAboutActive = activeSection === 'about' || activeSection === 'why-swimora' || activeSection === 'gallery';
  const isProgrammesActive =
    activeSection === 'find-your-programme' || activeSection === 'programmes' || activeSection === 'coaching';

  return (
    <>
      <header ref={headerRef} className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="container header-inner">
          <a href="#home" className="brand-logo-link" aria-label="SWIMORA Home" onClick={closeAll}>
            <BrandLogo variant="on-dark" size="header" />
          </a>

          <nav className="desktop-nav" aria-label="Main navigation">
            <ul className="nav-list">
              <li className="nav-item">
                <a
                  href="#home"
                  className={`nav-link ${activeSection === 'home' ? 'active' : ''}`}
                  aria-current={activeSection === 'home' ? 'location' : undefined}
                  onClick={closeAll}
                >
                  Home
                </a>
              </li>

              {/* About: navigating link + separate accessible dropdown toggle */}
              <li className="nav-item">
                <a
                  href="#about"
                  className={`nav-link ${isAboutActive ? 'active' : ''}`}
                  aria-current={isAboutActive ? 'location' : undefined}
                  onClick={closeAll}
                >
                  About
                </a>
                <button
                  ref={aboutToggleRef}
                  type="button"
                  className="nav-dropdown-btn"
                  aria-label="Toggle About menu"
                  aria-expanded={openDropdown === 'about'}
                  aria-haspopup="menu"
                  aria-controls="nav-menu-about"
                  onClick={() => setOpenDropdown(openDropdown === 'about' ? null : 'about')}
                >
                  <ChevronDown size={15} aria-hidden="true" />
                </button>
                {openDropdown === 'about' && (
                  <ul id="nav-menu-about" className="nav-dropdown-menu" role="menu">
                    <li role="none">
                      <a href="#about" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        About SWIMORA
                      </a>
                    </li>
                    <li role="none">
                      <a href="#why-swimora" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        Why SWIMORA?
                      </a>
                    </li>
                    <li role="none">
                      <a href="#gallery" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        Gallery
                      </a>
                    </li>
                  </ul>
                )}
              </li>

              {/* Programmes: navigating link + separate accessible dropdown toggle */}
              <li className="nav-item">
                <a
                  href="#programmes"
                  className={`nav-link ${isProgrammesActive ? 'active' : ''}`}
                  aria-current={isProgrammesActive ? 'location' : undefined}
                  onClick={closeAll}
                >
                  Programmes
                </a>
                <button
                  ref={programmesToggleRef}
                  type="button"
                  className="nav-dropdown-btn"
                  aria-label="Toggle Programmes menu"
                  aria-expanded={openDropdown === 'programmes'}
                  aria-haspopup="menu"
                  aria-controls="nav-menu-programmes"
                  onClick={() => setOpenDropdown(openDropdown === 'programmes' ? null : 'programmes')}
                >
                  <ChevronDown size={15} aria-hidden="true" />
                </button>
                {openDropdown === 'programmes' && (
                  <ul id="nav-menu-programmes" className="nav-dropdown-menu" role="menu">
                    <li role="none">
                      <a href="#find-your-programme" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        Find your programme
                      </a>
                    </li>
                    <li role="none">
                      <a href="#programmes" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        All programmes
                      </a>
                    </li>
                    <li role="none">
                      <a href="#coaching" role="menuitem" className="nav-dropdown-link" onClick={closeAll}>
                        Coaching &amp; Learning Environment
                      </a>
                    </li>
                    <li role="separator" className="nav-dropdown-divider" />
                    {SWIMORA_CONFIG.programmes.map((prog) => (
                      <li key={prog.id} role="none">
                        <a
                          href={`#programme-${prog.id}`}
                          role="menuitem"
                          className="nav-dropdown-link"
                          onClick={closeAll}
                        >
                          {prog.shortTitle}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>

              <li className="nav-item">
                <a
                  href="#schedule"
                  className={`nav-link ${activeSection === 'schedule' ? 'active' : ''}`}
                  aria-current={activeSection === 'schedule' ? 'location' : undefined}
                  onClick={closeAll}
                >
                  Schedule
                </a>
              </li>

              <li className="nav-item">
                <a
                  href="#fees"
                  className={`nav-link ${activeSection === 'fees' ? 'active' : ''}`}
                  aria-current={activeSection === 'fees' ? 'location' : undefined}
                  onClick={closeAll}
                >
                  Fees
                </a>
              </li>

              <li className="nav-item">
                <a
                  href="#contact"
                  className={`nav-link ${activeSection === 'contact' ? 'active' : ''}`}
                  aria-current={activeSection === 'contact' ? 'location' : undefined}
                  onClick={closeAll}
                >
                  Contact
                </a>
              </li>
            </ul>
          </nav>

          <div className="header-actions">
            <a href="#contact" className="btn-header-pill" onClick={closeAll}>
              <span>Enquire now</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>

            <button
              ref={mobileToggleRef}
              type="button"
              className="mobile-menu-toggle"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation-drawer"
            >
              <Menu size={20} aria-hidden="true" />
              <span>Menu</span>
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <>
          <div className="mobile-nav-backdrop" onClick={() => { setMobileMenuOpen(false); mobileToggleRef.current?.focus(); }} aria-hidden="true" />
          <div
            id="mobile-navigation-drawer"
            className="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation menu"
          >
            <div className="mobile-nav-header">
              <BrandLogo variant="on-dark" size="mobile" />
              <button
                ref={drawerCloseRef}
                type="button"
                className="mobile-menu-toggle"
                style={{ display: 'inline-flex' }}
                onClick={() => {
                  setMobileMenuOpen(false);
                  mobileToggleRef.current?.focus();
                }}
                aria-label="Close menu"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile navigation links">
              <ul className="mobile-nav-list">
                <li>
                  <a href="#home" className="mobile-nav-link" onClick={closeAll}>Home</a>
                </li>
                <li>
                  <a href="#about" className="mobile-nav-link" onClick={closeAll}>About</a>
                  <ul className="mobile-nav-sublist">
                    <li><a href="#about" className="mobile-nav-sublink" onClick={closeAll}>About SWIMORA</a></li>
                    <li><a href="#why-swimora" className="mobile-nav-sublink" onClick={closeAll}>Why SWIMORA?</a></li>
                    <li><a href="#gallery" className="mobile-nav-sublink" onClick={closeAll}>Gallery</a></li>
                  </ul>
                </li>
                <li>
                  <a href="#programmes" className="mobile-nav-link" onClick={closeAll}>Programmes</a>
                  <ul className="mobile-nav-sublist">
                    <li><a href="#find-your-programme" className="mobile-nav-sublink" onClick={closeAll}>Find your programme</a></li>
                    <li><a href="#coaching" className="mobile-nav-sublink" onClick={closeAll}>Coaching &amp; Learning Environment</a></li>
                    {SWIMORA_CONFIG.programmes.map((prog) => (
                      <li key={prog.id}>
                        <a href={`#programme-${prog.id}`} className="mobile-nav-sublink" onClick={closeAll}>
                          {prog.shortTitle}
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
                <li>
                  <a href="#schedule" className="mobile-nav-link" onClick={closeAll}>Schedule</a>
                </li>
                <li>
                  <a href="#fees" className="mobile-nav-link" onClick={closeAll}>Fees</a>
                </li>
                <li>
                  <a href="#contact" className="mobile-nav-link" onClick={closeAll}>Contact</a>
                </li>
              </ul>
            </nav>

            <div className="mobile-nav-footer">
              <a href="#contact" className="btn btn-aqua" style={{ width: '100%' }} onClick={closeAll}>
                Enquire now
                <ArrowUpRight size={17} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="btn btn-outline-light"
                style={{ width: '100%' }}
                onClick={() => {
                  closeAll();
                  onOpenStaff();
                }}
              >
                Staff Portal
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
};

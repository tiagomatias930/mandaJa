'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LANG_KEY, landingTranslations } from './translations';
import './landing.css';

function Sparkle({ size = 20, className = '' }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 1.5C12.9 7.8 16.2 11.1 22.5 12C16.2 12.9 12.9 16.2 12 22.5C11.1 16.2 7.8 12.9 1.5 12C7.8 11.1 11.1 7.8 12 1.5Z" />
    </svg>
  );
}

const FEATURE_ICONS = [
  {
    badge: 'blue',
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
      </svg>
    ),
  },
  {
    badge: 'cyan',
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
      </svg>
    ),
  },
  {
    badge: 'holo',
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="5" width="20" height="14" rx="3" />
        <path d="M2 10h20" />
      </svg>
    ),
  },
  {
    badge: 'green',
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="2" width="12" height="20" rx="3" />
        <path d="M11 18h2" />
      </svg>
    ),
  },
];

export default function LandingPage() {
  const [lang, setLang] = useState('pt');
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(1);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      if (saved === 'en' || saved === 'pt') {
        setLang(saved);
        document.documentElement.lang = saved === 'en' ? 'en' : 'pt-AO';
      }
    } catch {}
  }, []);

  const changeLang = (next) => {
    setLang(next);
    document.documentElement.lang = next === 'en' ? 'en' : 'pt-AO';
    try {
      window.localStorage.setItem(LANG_KEY, next);
    } catch {}
  };

  const t = landingTranslations[lang];
  const testimonials = t.testimonials.items;

  const prev = () => setActiveIndex((i) => (i - 1 + testimonials.length) % testimonials.length);
  const next = () => setActiveIndex((i) => (i + 1) % testimonials.length);

  return (
    <div className="lp-root">
      {/* Header */}
      <header className="lp-header" id="inicio">
        <div className="lp-container lp-nav-row">
          <Link href="/" className="lp-brand">
            <img src="/logo.png" alt="MandaJá" />
            <div>Manda<span>Já</span></div>
          </Link>

          <nav className={`lp-nav${menuOpen ? ' open' : ''}`} aria-label={t.nav.ariaMain}>
            <a href="#inicio" className="active" onClick={() => setMenuOpen(false)}>{t.nav.home}</a>
            <a href="#funcionalidades" onClick={() => setMenuOpen(false)}>{t.nav.features}</a>
            <a href="#como-funciona" onClick={() => setMenuOpen(false)}>{t.nav.howItWorks}</a>
            <a href="#depoimentos" onClick={() => setMenuOpen(false)}>{t.nav.testimonials}</a>
          </nav>

          <div className="lp-header-actions">
            <div className="lp-lang-switch" role="group" aria-label={t.nav.ariaLang}>
              <button
                type="button"
                className={lang === 'pt' ? 'active' : ''}
                onClick={() => changeLang('pt')}
                aria-pressed={lang === 'pt'}
              >
                PT
              </button>
              <button
                type="button"
                className={lang === 'en' ? 'active' : ''}
                onClick={() => changeLang('en')}
                aria-pressed={lang === 'en'}
              >
                EN
              </button>
            </div>
            <Link href="/application" className="lp-btn-outline">{t.nav.openApp}</Link>
            <button
              type="button"
              className="lp-menu-toggle"
              aria-label={t.nav.ariaMenu}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                {menuOpen ? (
                  <>
                    <path d="M6 6l12 12" />
                    <path d="M18 6L6 18" />
                  </>
                ) : (
                  <>
                    <path d="M4 7h16" />
                    <path d="M4 12h16" />
                    <path d="M4 17h16" />
                  </>
                )}
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="lp-hero">
        <div className="lp-container lp-hero-grid">
          <div>
            <h1 className="lp-hero-title">
              {t.hero.titleLine1}<br />
              <span className="lp-highlight-pill">{t.hero.titleHighlight}</span>{t.hero.titleLine2After}<br />
              {t.hero.titleLine3}
            </h1>
            <p className="lp-hero-copy">{t.hero.copy}</p>
            <div className="lp-hero-ctas">
              <Link href="/application" className="lp-btn-primary">{t.hero.ctaPrimary}</Link>
              <a href="#como-funciona" className="lp-btn-text">{t.hero.ctaSecondary} <span aria-hidden="true">→</span></a>
            </div>
          </div>

          <div className="lp-hero-visual" aria-label={t.hero.cardAria}>
            <div className="lp-hero-ring" aria-hidden="true" />
            <div className="lp-hero-dot-lg" aria-hidden="true" />
            <div className="lp-hero-dot-sm" aria-hidden="true" />
            <div className="lp-hero-stamp" aria-hidden="true">
              {t.hero.stampLine1}<br />{t.hero.stampLine2}<br />{t.hero.stampLine3}
            </div>
            <Sparkle size={22} className="lp-sparkle lp-sparkle-hero-1" />
            <Sparkle size={18} className="lp-sparkle lp-sparkle-hero-2" />
            <Sparkle size={16} className="lp-sparkle lp-sparkle-hero-3" />

            <div className="lp-holo-card">
              <div className="lp-card-top">
                <div className="lp-card-chip-mark">
                  <span className="lp-pill-duo" aria-hidden="true"><i /><i /></span>
                  <span className="lp-card-label" style={{ fontWeight: 800, color: '#16224a' }}>MandaJá</span>
                </div>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#16224a" strokeWidth="1.9" strokeLinecap="round" opacity="0.65" aria-hidden="true">
                  <path d="M8.5 16.5a6.5 6.5 0 0 1 0-9" />
                  <path d="M12 18.5a9.5 9.5 0 0 1 0-13" />
                  <path d="M15.5 20a12.5 12.5 0 0 1 0-16" />
                </svg>
              </div>

              <div className="lp-card-middle">
                <span className="lp-card-label">{t.hero.cardHolderLabel}</span>
                <span className="lp-card-name">{t.hero.cardHolderName}</span>
              </div>

              <div className="lp-card-bottom">
                <div>
                  <span className="lp-card-label">{t.hero.cardNumberLabel}</span>
                  <div className="lp-card-number">1234 5678 9101</div>
                </div>
                <span className="lp-card-currency">AOA</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trusted By & Stats */}
      <section className="lp-trust-section" aria-label={t.trust.aria}>
        <div className="lp-container">
          <div className="lp-trust-bar">
            <div className="lp-trust-row">
              <div className="lp-trust-label">
                <Sparkle size={16} />
                <span>{t.trust.label}</span>
                <span className="arrow" aria-hidden="true" />
              </div>
              <div className="lp-partners">
                <span className="lp-partner">MandaJá</span>
                <span className="lp-partner">Multicaixa</span>
                <span className="lp-partner mono">EMIS</span>
                <span className="lp-partner mono">IBAN AOA</span>
                <span className="lp-partner">PWA Ready</span>
              </div>
            </div>
          </div>

          <div className="lp-stats-grid">
            {t.trust.stats.map((stat) => (
              <div key={stat.value} className="lp-stat-pill">
                <strong>{stat.value}</strong>
                <span>{stat.line1}<br />{stat.line2}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* What we provide */}
      <section className="lp-features-section" id="funcionalidades">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2 className="lp-section-title">
              {t.features.titleBefore}<span className="accent">{t.features.titleAccent}</span>
            </h2>
            <p className="lp-section-sub">{t.features.sub}</p>
          </div>
        </div>

        <div className="lp-ribbon-wrap">
          <svg
            className="lp-ribbon-svg"
            viewBox="0 0 1440 220"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M-40 165 C220 40, 480 40, 740 110 C980 175, 1240 165, 1480 45"
              stroke="url(#lp-ribbon-grad)"
              strokeWidth="86"
              strokeLinecap="round"
            />
            <defs>
              <linearGradient id="lp-ribbon-grad" x1="0" y1="110" x2="1440" y2="110" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2f6bff" />
                <stop offset="48%" stopColor="#21c2e8" />
                <stop offset="100%" stopColor="#1f4fd6" />
              </linearGradient>
            </defs>
          </svg>

          <div className="lp-container">
            <div className="lp-features-grid">
              {t.features.items.map((item, idx) => (
                <article key={item.title} className="lp-feature-card">
                  <div className={`lp-feature-badge ${FEATURE_ICONS[idx].badge}`}>
                    {FEATURE_ICONS[idx].icon}
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Mobile App Showcase */}
      <section className="lp-mobile-section" id="como-funciona">
        <div className="lp-container lp-mobile-grid">
          <div className="lp-mobile-copy">
            <h2>
              {t.mobile.titleBefore}<span>{t.mobile.titleAccent}</span><br />
              {t.mobile.titleAfter}
            </h2>
            <p>{t.mobile.copy}</p>
            <div className="lp-store-buttons">
              <Link href="/application" className="lp-store-btn">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="3" width="20" height="14" rx="2" />
                  <path d="M8 21h8M12 17v4" />
                </svg>
                <span>
                  <small>{t.mobile.webSmall}</small>
                  <strong>{t.mobile.webStrong}</strong>
                </span>
              </Link>
              <Link href="/application" className="lp-store-btn">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="6" y="2" width="12" height="20" rx="3" />
                  <path d="M12 6v7m0 0-3-3m3 3 3-3" />
                </svg>
                <span>
                  <small>{t.mobile.pwaSmall}</small>
                  <strong>{t.mobile.pwaStrong}</strong>
                </span>
              </Link>
            </div>
          </div>

          <div className="lp-phone-stage" aria-label={t.mobile.previewAria}>
            <div className="lp-phone-backdrop" aria-hidden="true" />
            <svg className="lp-phone-swirl" viewBox="0 0 460 240" fill="none" aria-hidden="true">
              <path
                d="M190 120 C260 20, 390 20, 440 110 C400 210, 270 210, 190 120Z"
                stroke="url(#lp-swirl-1)"
                strokeWidth="20"
                strokeLinecap="round"
                opacity="0.82"
              />
              <path
                d="M210 132 C280 55, 385 55, 420 126 C380 185, 290 185, 210 132Z"
                stroke="url(#lp-swirl-2)"
                strokeWidth="12"
                strokeLinecap="round"
                opacity="0.72"
              />
              <defs>
                <linearGradient id="lp-swirl-1" x1="190" y1="60" x2="440" y2="180" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#2f6bff" />
                  <stop offset="0.5" stopColor="#21c2e8" />
                  <stop offset="1" stopColor="#16b87a" />
                </linearGradient>
                <linearGradient id="lp-swirl-2" x1="210" y1="80" x2="420" y2="170" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#4b84ff" />
                  <stop offset="1" stopColor="#21c2e8" />
                </linearGradient>
              </defs>
            </svg>

            <div className="lp-phone-frame">
              <div className="lp-phone-screen">
                <div className="lp-phone-notch" />
                <div className="lp-phone-header">
                  <span>{t.mobile.hello} <strong>Carlos</strong></span>
                  <span className="lp-phone-avatar">C</span>
                </div>
                <div className="lp-mini-balance">
                  <span>{t.mobile.balanceLabel}</span>
                  <strong>245.000,00 <small>AOA</small></strong>
                  <small>{t.mobile.depositsConfirmed}</small>
                </div>
                <div className="lp-mini-actions">
                  <div><i>↓</i>{t.mobile.actions[0]}</div>
                  <div><i>≡</i>{t.mobile.actions[1]}</div>
                  <div><i>↗</i>{t.mobile.actions[2]}</div>
                  <div><i>↑</i>{t.mobile.actions[3]}</div>
                </div>
                <div className="lp-mini-tx">
                  <span className="lp-mini-tx-ic">✓</span>
                  <div>
                    <b>{t.mobile.txTitle}</b>
                    <small>{t.mobile.txSub}</small>
                  </div>
                  <span>+50.000</span>
                </div>
              </div>
            </div>

            <div className="lp-float-pill bottom-left">
              <i>✓</i>
              <span>{t.mobile.floatConfirmed}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Dark Highlight Banner */}
      <section className="lp-banner-section">
        <div className="lp-container">
          <div className="lp-dark-banner">
            <div className="lp-dual-cards" aria-hidden="true">
              <div className="lp-banner-card front">
                <div className="lp-card-top">
                  <span className="lp-pill-duo"><i /><i /></span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#2f6bff' }}>MandaJá</span>
                </div>
                <div>
                  <span className="lp-banner-card-label">{t.banner.frontLabel}</span>
                  <span className="lp-banner-card-name">{t.banner.frontName}</span>
                </div>
                <div className="lp-card-bottom">
                  <span className="lp-banner-card-num">1234 5678 9101</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#16224a' }}>AOA</span>
                </div>
              </div>

              <div className="lp-banner-card back">
                <div className="lp-card-top">
                  <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.9 }}>{t.banner.backTop}</span>
                </div>
                <div>
                  <span className="lp-banner-card-label">{t.banner.backLabel}</span>
                  <span className="lp-banner-card-name">{t.banner.backName}</span>
                </div>
                <div className="lp-card-bottom">
                  <span className="lp-banner-card-num">5678 9012 3456</span>
                  <span style={{ fontSize: 11, fontWeight: 800 }}>AOA</span>
                </div>
              </div>

              <div className="lp-banner-dot" />
            </div>

            <div className="lp-banner-copy">
              <h2>
                {t.banner.titleLine1}<br />
                <span>{t.banner.titleAccent}</span>
              </h2>
              <p>{t.banner.copy}</p>
              <div className="lp-banner-ctas">
                <Link href="/application" className="lp-btn-primary">{t.banner.ctaPrimary}</Link>
                <a href="#como-funciona" className="lp-btn-text light">{t.banner.ctaSecondary} <span aria-hidden="true">→</span></a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="lp-testimonials-section" id="depoimentos">
        <div className="lp-container">
          <div className="lp-section-head">
            <h2 className="lp-section-title">
              {t.testimonials.titleLine1}<br />
              <span className="accent">{t.testimonials.titleAccent}</span>{t.testimonials.titleAfter}
            </h2>
            <p className="lp-section-sub">{t.testimonials.sub}</p>
          </div>

          <div className="lp-carousel-wrap">
            <button type="button" className="lp-carousel-btn" onClick={prev} aria-label={t.testimonials.prevAria}>
              ←
            </button>

            <div className="lp-testimonials-grid">
              {testimonials.map((item, idx) => (
                <article
                  key={item.name}
                  className={`lp-testimonial-card${idx === activeIndex ? ' active' : ''}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <div className="lp-testimonial-head">
                    <span className={`lp-t-avatar ${item.avatarClass}`}>{item.initials}</span>
                    <div>
                      <strong>{item.name}</strong>
                      <span>{item.role}</span>
                    </div>
                  </div>
                  <p>{item.quote}</p>
                  <small>{item.date}</small>
                </article>
              ))}
            </div>

            <button type="button" className="lp-carousel-btn" onClick={next} aria-label={t.testimonials.nextAria}>
              →
            </button>
          </div>

          <div className="lp-dots" role="tablist" aria-label={t.testimonials.tabListAria}>
            {testimonials.map((item, idx) => (
              <button
                key={item.name}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={`${t.testimonials.viewAria} ${item.name}`}
                className={`lp-dot${idx === activeIndex ? ' active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="lp-footer">
        <div className="lp-container">
          <div className="lp-footer-top">
            <div className="lp-footer-brand">
              <Link href="/" className="lp-brand">
                <img src="/logo.png" alt="MandaJá" />
                <div>Manda<span>Já</span></div>
              </Link>
              <p>{t.footer.copy}</p>
            </div>

            <div className="lp-footer-right">
              <div className="lp-footer-links">
                <a href="#inicio">{t.nav.home}</a>
                <a href="#funcionalidades">{t.nav.features}</a>
                <a href="#como-funciona">{t.nav.howItWorks}</a>
                <Link href="/application">{t.footer.app}</Link>
              </div>
              <div className="lp-footer-socials" aria-label={t.nav.ariaMain}>
                <Link href="/application" className="lp-social-btn" title={t.footer.openAppTitle}>A</Link>
                <Link href="/legal" className="lp-social-btn" title={t.footer.legalTitle}>§</Link>
              </div>
            </div>
          </div>

          <div className="lp-footer-bottom">
            <span>{t.footer.copyright}</span>
            <div className="lp-footer-legal">
              <Link href="/legal">{t.footer.terms}</Link>
              <Link href="/legal">{t.footer.privacy}</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

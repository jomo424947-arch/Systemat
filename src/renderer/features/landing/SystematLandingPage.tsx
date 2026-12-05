import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Database,
  Download,
  Globe,
  KeyRound,
  Lock,
  Maximize2,
  Menu,
  MessageCircle,
  Monitor,
  Moon,
  Printer,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { BusinessType } from '../../../shared/types/systemat.types';
import { getPublicCloudConfig } from '../../../shared/config/cloud.config';
import { useSystemat } from '../../lib/SystematContext';
import { sounds } from '../../lib/sounds';
import { BrandMark } from './BrandMark';
import { HeroShowcase } from './HeroMockup';
import {
  AuthEntryMethod,
  FAQ_ITEMS,
  LAUNCH_STEPS,
  SYSTEM_PRODUCTS,
  SystemProductMeta,
  WORKFLOW_TABS,
} from './landingCopy';
import './systemat-portal.css';

interface SystematLandingPageProps {
  onStartRegister: (preselectedType?: BusinessType, preferredMethod?: AuthEntryMethod) => void;
  onOpenCloudLogin: (preferredMethod?: AuthEntryMethod) => void;
  onBackToLocalLogin?: () => void;
  onOpenSuperAdmin?: () => void;
  onOpenLegal?: (page: 'privacy' | 'terms') => void;
}

function GoogleMark({ size = 16 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}

export function SystematLandingPage({
  onStartRegister,
  onOpenCloudLogin,
  onBackToLocalLogin,
  onOpenSuperAdmin,
  onOpenLegal,
}: SystematLandingPageProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const [heroSystem, setHeroSystem] = useState<BusinessType>('mobile_shop');
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [detailModal, setDetailModal] = useState<SystemProductMeta | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string; badge: string } | null>(null);

  const isAr = language === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;
  const activeWorkflow = WORKFLOW_TABS[activeWorkflowIdx] || WORKFLOW_TABS[0];
  const cloudConfig = getPublicCloudConfig();
  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean((window as any).electron && !(window as any).electron.isWebBridge);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightbox(null);
        setDetailModal(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const scrollTo = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openImage = (src: string, title: string, badge: string) => {
    sounds.playClick();
    setLightbox({ src, title, badge });
  };

  const navLinks = [
    { id: 'sp-systems', ar: 'الأنظمة', en: 'Systems' },
    { id: 'sp-workflows', ar: 'شاشات النظام', en: 'Screens' },
    { id: 'sp-steps', ar: 'إزاي تبدأ', en: 'How it works' },
    { id: 'sp-download', ar: 'التحميل', en: 'Download' },
    { id: 'sp-faq', ar: 'الأسئلة الشائعة', en: 'FAQ' },
  ];

  return (
    <div className="sp-scope">
      {/* Skip to Content for Accessibility */}
      <a href="#sp-main" className="sp-skip-link">
        {bi('تخطي إلى المحتوى الرئيسي', 'Skip to main content')}
      </a>

      {/* Sticky Navigation Bar */}
      <header className="sp-nav">
        <div className="sp-wrap sp-nav-inner">
          <button type="button" className="sp-brand" onClick={() => scrollTo('sp-main')}>
            <BrandMark size={36} />
            <div style={{ textAlign: 'start' }}>
              <div className="sp-brand-row">
                <span className="sp-brand-name">{bi('سيستمات', 'Systemat')}</span>
                <span className="sp-brand-en" translate="no">
                  {isAr ? 'Systemat' : 'سيستمات'}
                </span>
              </div>
              <div className="sp-brand-sub">
                {bi('منصة إدارة المحلات والصيدليات', 'Unified Store & POS Platform')}
              </div>
            </div>
          </button>

          <nav className="sp-nav-links" aria-label={bi('التنقل الرئيسي', 'Main navigation')}>
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                className="sp-nav-link"
                onClick={() => scrollTo(item.id)}
              >
                {isAr ? item.ar : item.en}
              </button>
            ))}
          </nav>

          <div className="sp-nav-actions">
            <button
              type="button"
              className="sp-icon-pill"
              onClick={() => {
                sounds.playClick();
                toggleLanguage();
              }}
              aria-label={bi('التبديل إلى الإنجليزية', 'Switch to Arabic')}
            >
              <Globe size={14} />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              className="sp-icon-pill sp-icon-circle"
              onClick={() => {
                sounds.playClick();
                toggleTheme();
              }}
              aria-label={isDark ? bi('الوضع الفاتح', 'Light mode') : bi('الوضع الداكن', 'Dark mode')}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <div className="sp-nav-desktop-ctas">
              {onBackToLocalLogin && (
                <button
                  type="button"
                  className="sp-btn sp-btn-ghost sp-btn-sm"
                  onClick={() => {
                    sounds.playClick();
                    onBackToLocalLogin();
                  }}
                >
                  {bi('دخول الموظفين', 'Staff Login')}
                </button>
              )}

              <button
                type="button"
                className="sp-btn sp-btn-secondary sp-btn-sm"
                onClick={() => {
                  sounds.playClick();
                  onOpenCloudLogin('google');
                }}
              >
                {bi('تسجيل الدخول', 'Sign in')}
              </button>

              <button
                type="button"
                className="sp-btn sp-btn-primary sp-btn-sm"
                onClick={() => {
                  sounds.playClick();
                  onStartRegister(heroSystem, 'google');
                }}
              >
                <span>{bi('ابدأ الآن', 'Get started')}</span>
                <ArrowIcon size={14} />
              </button>
            </div>

            <button
              type="button"
              className="sp-icon-pill sp-icon-circle sp-mobile-toggle"
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? bi('إغلاق القائمة', 'Close menu') : bi('فتح القائمة', 'Open menu')}
              onClick={() => {
                sounds.playClick();
                setMobileMenuOpen((v) => !v);
              }}
            >
              {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="sp-mobile-drawer">
            <div className="sp-wrap sp-mobile-drawer-inner">
              <div className="sp-mobile-nav-list">
                {navLinks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="sp-mobile-nav-item"
                    onClick={() => scrollTo(item.id)}
                  >
                    {isAr ? item.ar : item.en}
                  </button>
                ))}
              </div>
              <div className="sp-mobile-drawer-ctas">
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onStartRegister(heroSystem, 'google');
                  }}
                >
                  <GoogleMark size={16} />
                  <span>{bi('ابدأ بحساب Google', 'Continue with Google')}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onStartRegister(heroSystem, 'code');
                  }}
                >
                  <KeyRound size={15} />
                  <span>{bi('الدخول بكود التفعيل', 'Sign in with Activation Code')}</span>
                </button>
                {onBackToLocalLogin && (
                  <button
                    type="button"
                    className="sp-btn sp-btn-ghost"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onBackToLocalLogin();
                    }}
                  >
                    {bi('رجوع لشاشة دخول الموظفين', 'Back to Staff PIN Login')}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main id="sp-main">
        {/* ============================================================
            SECTION 1: HERO + INTERACTIVE LIVE PRODUCT SHOWCASE
           ============================================================ */}
        <section className="sp-hero">
          <div className="sp-wrap sp-hero-grid">
            <div className="sp-hero-copy">
              <div className="sp-hero-badge">
                <span className="sp-live-dot" aria-hidden="true" />
                <span>
                  {bi(
                    'منصة مصرية وعربية موحدة · ويندوز + أندرويد + ويب',
                    'Unified Store Platform · Windows + Android + Web'
                  )}
                </span>
              </div>

              <h1 className="sp-hero-title">
                {bi(
                  'سيستم واحد يظبّط بيعك ومخزنك وصافي مكسبك كل يوم.',
                  'One unified system built to run your counter, stock, and real daily profit.'
                )}
              </h1>

              <p className="sp-hero-lead">
                {bi(
                  'سواء بتدير محل موبايلات وصيانة، صيدلية بيطرية، أو محل تجاري — سيستمات بيشتغل معاك بكامل سرعته أوفلاين بدون إنترنت، ويحفظ بياناتك سحابياً ومعزولة 100%.',
                  'Whether you run a mobile & repair shop, a veterinary pharmacy, or a retail store — Systemat runs at full speed offline and backs up your isolated store data to the cloud.'
                )}
              </p>

              {/* Primary CTAs aligned strictly with Google + Activation Code auth */}
              <div className="sp-hero-cta">
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'google');
                  }}
                >
                  <GoogleMark size={17} />
                  <span>{bi('ابدأ مجاناً بحساب Google', 'Start with Google')}</span>
                </button>

                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'code');
                  }}
                >
                  <KeyRound size={16} />
                  <span>{bi('لدي كود تفعيل', 'Use Activation Code')}</span>
                </button>
              </div>

              <div className="sp-hero-proof-list">
                <span className="sp-hero-proof-item">
                  <Check size={15} />
                  <span>{bi('بدون كلمات مرور معقدة', 'No password friction')}</span>
                </span>
                <span className="sp-hero-proof-item">
                  <Check size={15} />
                  <span>{bi('شغّال 100% لو النت فصل', 'Zero downtime offline')}</span>
                </span>
                <span className="sp-hero-proof-item">
                  <Check size={15} />
                  <span>{bi('جاهز لطابعات 80mm والباركود', '80mm printer & barcode ready')}</span>
                </span>
              </div>
            </div>

            <HeroShowcase
              isAr={isAr}
              activeSystem={heroSystem}
              onSelectSystem={(sys) => {
                sounds.playClick();
                setHeroSystem(sys);
              }}
              onExpandImage={openImage}
            />
          </div>
        </section>

        {/* ============================================================
            SECTION 2: CAPABILITY & HARDWARE GUARANTEE STRIP
           ============================================================ */}
        <section className="sp-strip" aria-label={bi('ضمانات التشغيل', 'Operational guarantees')}>
          <div className="sp-wrap">
            <div className="sp-strip-grid">
              <div className="sp-strip-item">
                <span className="sp-strip-icon">
                  <WifiOff size={18} />
                </span>
                <div>
                  <strong>{bi('أوفلاين بالكامل', '100% Offline-First')}</strong>
                  <span>{bi('البيع والطباعة لا يتوقفان أبداً', 'Billing never stops without Wi-Fi')}</span>
                </div>
              </div>

              <div className="sp-strip-item">
                <span className="sp-strip-icon">
                  <Printer size={18} />
                </span>
                <div>
                  <strong>{bi('طابعات 80mm وباركود', '80mm & Barcode Ready')}</strong>
                  <span>{bi('طباعة إيصالات واستيكرات EAN-13', 'Thermal receipts & EAN-13 labels')}</span>
                </div>
              </div>

              <div className="sp-strip-item">
                <span className="sp-strip-icon">
                  <Database size={18} />
                </span>
                <div>
                  <strong>{bi('عزل تام لكل متجر', 'Per-Store Isolation')}</strong>
                  <span>{bi('قاعدة بيانات مستقلة ومحمية بـ RLS', 'Isolated SQLite + cloud RLS')}</span>
                </div>
              </div>

              <div className="sp-strip-item">
                <span className="sp-strip-icon">
                  <RefreshCw size={18} />
                </span>
                <div>
                  <strong>{bi('كمبيوتر + أندرويد + ويب', 'PC + Android + Web')}</strong>
                  <span>{bi('مزامنة لحظية بين كل أجهزتك', 'Real-time multi-device sync')}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 3: SPECIALIZED VERTICAL SYSTEMS (MOBIX / VETRA / RETAIL)
           ============================================================ */}
        <section className="sp-section" id="sp-systems">
          <div className="sp-wrap">
            <div className="sp-sh">
              <h2>{bi('3 أنظمة متخصصة متفصلة على مقاس نشاطك', 'Three specialized systems built for your exact trade')}</h2>
              <p>
                {bi(
                  'بمجرد اختيار نوع نشاطك أثناء التسجيل، بتتظبط الشاشات والوحدات والتقارير والباركود أوتوماتيك على طريقة شغلك الحقيقية.',
                  'Pick your business type once — screens, units, categories, and reports configure themselves around your actual workflow.'
                )}
              </p>
            </div>

            <div className="sp-grid-3">
              {SYSTEM_PRODUCTS.map((sys) => {
                const caption = isAr ? sys.previewCaptionAr : sys.previewCaptionEn;
                return (
                  <article
                    key={sys.id}
                    className={`sp-card sp-sys-card ${heroSystem === sys.id ? 'sp-sys-card-featured' : ''}`}
                  >
                    <button
                      type="button"
                      className="sp-sys-thumb"
                      onClick={() => openImage(sys.previewImg, caption, sys.brandName)}
                      aria-label={bi(`تكبير معاينة ${sys.brandName}`, `Inspect ${sys.brandName} screen`)}
                    >
                      <img
                        src={sys.previewImg}
                        alt={caption}
                        width={1710}
                        height={1020}
                        loading="lazy"
                        decoding="async"
                      />
                      <span className="sp-sys-thumb-zoom" aria-hidden="true">
                        <Maximize2 size={13} />
                      </span>
                    </button>

                    <div className="sp-sys-body">
                      <span className={`sp-sys-pill ${sys.isEmeraldPill ? 'sp-sys-pill-emerald' : ''}`}>
                        {isAr ? sys.pillAr : sys.pillEn}
                      </span>
                      <h3 translate="no">{sys.brandName}</h3>
                      <p>{isAr ? sys.descAr : sys.descEn}</p>

                      <div className="sp-chip-row">
                        {(isAr ? sys.chipsAr : sys.chipsEn).map((chip, i) => (
                          <span key={i} className="sp-chip">
                            {chip}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="sp-sys-actions">
                      <button
                        type="button"
                        className="sp-btn sp-btn-primary sp-btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => {
                          sounds.playClick();
                          onStartRegister(sys.id, 'google');
                        }}
                      >
                        <span>{bi('ابدأ بالنظام ده', 'Start with this')}</span>
                        <ArrowIcon size={13} />
                      </button>
                      <button
                        type="button"
                        className="sp-btn sp-btn-ghost sp-btn-sm"
                        onClick={() => {
                          sounds.playClick();
                          setDetailModal(sys);
                        }}
                      >
                        {bi('التفاصيل', 'Details')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 4: INTERACTIVE DAILY WORKFLOWS WITH REAL SCREENS
           ============================================================ */}
        <section className="sp-section sp-section-alt" id="sp-workflows">
          <div className="sp-wrap">
            <div className="sp-sh">
              <h2>{bi('شوف بنفسك الشغل اليومي جوه سيستمات', 'Inspect real screens from daily store operations')}</h2>
              <p>
                {bi(
                  'اختار أي جزء من دورة شغل محلك واضغط على أي شاشة لتكبيرها ومراجعة كل تفصيلة.',
                  'Switch across daily operations and click any screen to inspect it full-size.'
                )}
              </p>
            </div>

            <div className="sp-tabs" role="tablist" aria-label={bi('وظائف النظام', 'Daily workflows')}>
              {WORKFLOW_TABS.map((tab, idx) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeWorkflowIdx === idx}
                  className={`sp-tab-btn ${activeWorkflowIdx === idx ? 'active' : ''}`}
                  onClick={() => {
                    sounds.playClick();
                    setActiveWorkflowIdx(idx);
                  }}
                >
                  {isAr ? tab.tabAr : tab.tabEn}
                </button>
              ))}
            </div>

            <div className="sp-workflow-pane">
              <div className="sp-workflow-copy">
                <span className="sp-sys-pill sp-sys-pill-emerald">
                  {isAr ? activeWorkflow.badgeAr : activeWorkflow.badgeEn}
                </span>
                <h3>{isAr ? activeWorkflow.titleAr : activeWorkflow.titleEn}</h3>
                <p className="sp-pane-desc">{isAr ? activeWorkflow.descAr : activeWorkflow.descEn}</p>

                <ul className="sp-check-list">
                  {(isAr ? activeWorkflow.bulletsAr : activeWorkflow.bulletsEn).map((b, i) => (
                    <li key={i}>
                      <Check size={15} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div className="sp-mini-metrics">
                  {activeWorkflow.highlights.map((h, i) => (
                    <div key={i} className="sp-mini-metric">
                      <strong className="sp-num">{h.value}</strong>
                      <span>{isAr ? h.labelAr : h.labelEn}</span>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 22 }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn-primary"
                    onClick={() => {
                      sounds.playClick();
                      onStartRegister(heroSystem, 'google');
                    }}
                  >
                    <span>{bi('جرّب السيستم دلوقتي', 'Try Systemat now')}</span>
                    <ArrowIcon size={14} />
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn-secondary"
                    onClick={() =>
                      openImage(
                        activeWorkflow.image,
                        isAr ? activeWorkflow.titleAr : activeWorkflow.titleEn,
                        isAr ? activeWorkflow.tabAr : activeWorkflow.tabEn
                      )
                    }
                  >
                    <Maximize2 size={14} />
                    <span>{bi('تكبير الشاشة', 'Full screen')}</span>
                  </button>
                </div>
              </div>

              <div className="sp-workflow-media">
                <button
                  type="button"
                  className="sp-app-frame sp-workflow-shot-btn"
                  onClick={() =>
                    openImage(
                      activeWorkflow.image,
                      isAr ? activeWorkflow.titleAr : activeWorkflow.titleEn,
                      isAr ? activeWorkflow.tabAr : activeWorkflow.tabEn
                    )
                  }
                  aria-label={isAr ? activeWorkflow.imageAltAr : activeWorkflow.imageAltEn}
                >
                  <div className="sp-app-frame-bar">
                    <div className="sp-frame-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                    <span className="sp-frame-caption">
                      {isAr ? activeWorkflow.badgeAr : activeWorkflow.badgeEn}
                    </span>
                    <Maximize2 size={14} color="var(--sp-text-3)" />
                  </div>
                  <div className="sp-app-viewport">
                    <img
                      src={activeWorkflow.image}
                      alt={isAr ? activeWorkflow.imageAltAr : activeWorkflow.imageAltEn}
                      width={1710}
                      height={1020}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 5: 3-STEP SEQUENTIAL ONBOARDING
           ============================================================ */}
        <section className="sp-section" id="sp-steps">
          <div className="sp-wrap">
            <div className="sp-sh">
              <h2>{bi('من التسجيل لأول فاتورة في 3 خطوات فقط', 'From sign-in to your first receipt in 3 steps')}</h2>
              <p>
                {bi(
                  'مفيش تعقيد ولا إعدادات فنية طويلة — جهّز محلك وابدأ البيع خلال دقيقة واحدة.',
                  'Zero complex setup — configure your shop and start selling in under a minute.'
                )}
              </p>
            </div>

            <div className="sp-steps-grid">
              {LAUNCH_STEPS.map((st) => (
                <article key={st.num} className="sp-card sp-step-card">
                  <div className="sp-step-index sp-num">{st.num}</div>
                  <h3>{isAr ? st.titleAr : st.titleEn}</h3>
                  <p>{isAr ? st.descAr : st.descEn}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 6: MULTI-PLATFORM DOWNLOAD HUB (DEEP INDIGO ANCHOR)
           ============================================================ */}
        <section className="sp-section sp-download-band" id="sp-download">
          <div className="sp-wrap">
            <div className="sp-sh sp-sh-inverted">
              <h2>{bi('شغّل سيستمات على الكمبيوتر والموبايل والمتصفح', 'Run Systemat on Windows, Android, and Web')}</h2>
              <p>
                {bi(
                  'نفس حساب محلك يشتغل على جهاز الكاشير في المحل، وعلى موبايلك الأندرويد، أو مباشرة من المتصفح بمزامنة لحظية.',
                  'One store account runs on your counter PC, your Android phone, or directly in the browser with real-time cloud sync.'
                )}
              </p>
            </div>

            <div className="sp-grid-3">
              {/* Windows Card */}
              <article className="sp-dl-card">
                <div className="sp-dl-icon">
                  <Monitor size={22} />
                </div>
                <h3>{bi('تطبيق سطح المكتب (Windows)', 'Windows Desktop App')}</h3>
                <p>
                  {bi(
                    'أعلى سرعة للكاشير مع قاعدة SQLite محلية، طباعة حرارية مباشرة 80mm، وعمل أوفلاين كامل.',
                    'Fastest counter experience with local SQLite, direct 80mm thermal printing, and full offline mode.'
                  )}
                </p>
                <div className="sp-dl-actions">
                  {isElectronDesktop ? (
                    <span className="sp-dl-current-badge">
                      <Check size={14} />
                      <span>{bi('أنت تعمل على نسخة سطح المكتب الآن', 'Running Desktop App')}</span>
                    </span>
                  ) : (
                    <>
                      <a
                        href={cloudConfig.downloads.winX64}
                        className="sp-btn sp-btn-emerald"
                        download
                      >
                        <Download size={15} />
                        <span>{bi('تحميل Windows 64-bit', 'Download Windows x64')}</span>
                      </a>
                      <div className="sp-dl-sublinks">
                        <a href={cloudConfig.downloads.winIa32} download>
                          {bi('نسخة 32-bit للأجهزة القديمة', '32-bit Installer')}
                        </a>
                        <span>·</span>
                        <a href={cloudConfig.downloads.winPortable} download>
                          {bi('نسخة محمولة Portable', 'Portable EXE')}
                        </a>
                      </div>
                    </>
                  )}
                </div>
              </article>

              {/* Android Card */}
              <article className="sp-dl-card">
                <div className="sp-dl-icon">
                  <Smartphone size={22} />
                </div>
                <h3>{bi('تطبيق الأندرويد (Android APK)', 'Android Mobile App')}</h3>
                <p>
                  {bi(
                    'تابع المبيعات والمخزون وصافي الأرباح من جيبك، أو استخدمه كنقطة بيع متنقلة داخل المحل.',
                    'Track sales, inventory, and net profit from your phone — or operate as a mobile POS counter.'
                  )}
                </p>
                <div className="sp-dl-actions">
                  <a
                    href={cloudConfig.downloads.androidApk}
                    className="sp-btn sp-btn-emerald"
                    download
                  >
                    <Download size={15} />
                    <span>{bi('تحميل Android APK', 'Download Android APK')}</span>
                  </a>
                  <span className="sp-dl-meta">{bi('يدعم Android 8.0 فأحدث · تثبيت مباشر', 'Android 8.0+ · Direct install')}</span>
                </div>
              </article>

              {/* Web PWA Card */}
              <article className="sp-dl-card">
                <div className="sp-dl-icon">
                  <Globe size={22} />
                </div>
                <h3>{bi('تطبيق الويب الفوري (Web PWA)', 'Instant Web App (PWA)')}</h3>
                <p>
                  {bi(
                    'افتح متجرك فوراً من أي متصفح على الكمبيوتر أو الموبايل أو الآيفون وثبّته على الشاشة الرئيسية.',
                    'Launch your store right from any browser on desktop, Android, or iOS — installable to Home Screen.'
                  )}
                </p>
                <div className="sp-dl-actions">
                  <button
                    type="button"
                    className="sp-btn sp-btn-light-solid"
                    onClick={() => {
                      sounds.playClick();
                      onStartRegister(heroSystem, 'google');
                    }}
                  >
                    <span>{bi('فتح تطبيق الويب الآن', 'Launch Web App Now')}</span>
                    <ArrowIcon size={14} />
                  </button>
                  <span className="sp-dl-meta">{bi('جاهز للتشغيل الفوري بدون تحميل', 'Runs immediately with zero install')}</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 7: ACCESS MODES (GOOGLE VS ACTIVATION CODE) & SECURITY
           ============================================================ */}
        <section className="sp-section" id="sp-plans">
          <div className="sp-wrap">
            <div className="sp-sh">
              <h2>{bi('طريقتان آمنتان وبسيطتان للبدء فوراً', 'Two clean, secure ways to get started')}</h2>
              <p>
                {bi(
                  'لغينا تعقيد البريد وكلمات المرور المنسية — سجّل بضغطة واحدة بحساب Google أو فعّل باقتك مباشرة بكود الاشتراك.',
                  'We eliminated forgotten passwords — launch with one click via Google or unlock your full license via Activation Code.'
                )}
              </p>
            </div>

            <div className="sp-access-grid">
              <article className="sp-card sp-access-card">
                <div className="sp-access-head">
                  <span className="sp-access-icon">
                    <GoogleMark size={20} />
                  </span>
                  <div>
                    <h3>{bi('الدخول بحساب Google', 'Sign in with Google')}</h3>
                    <span>{bi('الأسرع لبدء التجربة والمزامنة السحابية', 'Fastest way to start & sync across devices')}</span>
                  </div>
                </div>
                <ul className="sp-check-list">
                  <li>
                    <Check size={15} />
                    <span>{bi('إنشاء حساب متجر جديد خلال 30 ثانية بدون رسائل تأكيد مزعجة', 'Create a store in 30 seconds with zero email confirmation hassle')}</span>
                  </li>
                  <li>
                    <Check size={15} />
                    <span>{bi('تجربة مجانية كاملة لكل شاشات النظام المختار', 'Full trial access to every screen in your chosen system')}</span>
                  </li>
                  <li>
                    <Check size={15} />
                    <span>{bi('استرجاع تلقائي لبيانات متجرك على أي جهاز جديد بضغطة زر', 'One-click cloud restore on any new computer or phone')}</span>
                  </li>
                </ul>
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  style={{ width: '100%' }}
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'google');
                  }}
                >
                  <GoogleMark size={16} />
                  <span>{bi('المتابعة بحساب Google', 'Continue with Google')}</span>
                </button>
              </article>

              <article className="sp-card sp-access-card sp-access-card-accent">
                <div className="sp-access-head">
                  <span className="sp-access-icon sp-access-icon-emerald">
                    <KeyRound size={20} />
                  </span>
                  <div>
                    <h3>{bi('التفعيل بكود الاشتراك', 'Activate with License Code')}</h3>
                    <span>{bi('للباقات المفعّلة وأصحاب الاشتراكات القائمة', 'For full plans & multi-device store owners')}</span>
                  </div>
                </div>
                <ul className="sp-check-list">
                  <li>
                    <Check size={15} />
                    <span>{bi('تفعيل فوري للباقة الكاملة والوحدات المخصصة لمحلك (SYS-2026-XXXX-XXXX)', 'Instant activation of your full plan & store modules')}</span>
                  </li>
                  <li>
                    <Check size={15} />
                    <span>{bi('ربط أكثر من جهاز (كمبيوتر الكاشير + موبايل المالك) على نفس المتجر', 'Link multiple devices (counter PC + owner phone) under one store')}</span>
                  </li>
                  <li>
                    <Check size={15} />
                    <span>{bi('نسخ احتياطي سحابي مشفر ومزامنة ثنائية تلقائية محمية بـ RLS', 'Encrypted cloud backups and RLS-protected automatic sync')}</span>
                  </li>
                </ul>
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  style={{ width: '100%' }}
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'code');
                  }}
                >
                  <KeyRound size={16} />
                  <span>{bi('إدخال كود التفعيل الآن', 'Enter Activation Code')}</span>
                </button>
              </article>
            </div>

            {/* Security Guarantees Row */}
            <div className="sp-security-row">
              <div className="sp-security-pill">
                <ShieldCheck size={16} />
                <span>{bi('عزل فيزيائي كامل لقاعدة بيانات كل محل', 'Physically isolated database per store')}</span>
              </div>
              <div className="sp-security-pill">
                <Lock size={16} />
                <span>{bi('كود PIN مستقل لكل موظف وصلاحيات محكمة', 'Dedicated staff PINs & strict role permissions')}</span>
              </div>
              <div className="sp-security-pill">
                <RefreshCw size={16} />
                <span>{bi('حفظ سحابي تلقائي يحمي شغلك 24/7', 'Automatic 24/7 encrypted cloud backup')}</span>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================
            SECTION 8: INTERACTIVE FAQ ACCORDION
           ============================================================ */}
        <section className="sp-section sp-section-alt" id="sp-faq">
          <div className="sp-wrap" style={{ maxWidth: 840 }}>
            <div className="sp-sh">
              <h2>{bi('أسئلة شائعة من أصحاب المحلات', 'Frequently asked questions')}</h2>
              <p>
                {bi(
                  'إجابات واضحة ومباشرة على أهم الأسئلة قبل ما تبدأ شغلك على سيستمات.',
                  'Straight answers to the most common questions before getting started.'
                )}
              </p>
            </div>

            <div className="sp-faq-list">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={idx} className={`sp-faq-item ${isOpen ? 'open' : ''}`}>
                    <button
                      type="button"
                      className="sp-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => {
                        sounds.playClick();
                        setOpenFaqIdx(isOpen ? null : idx);
                      }}
                    >
                      <span>{isAr ? item.qAr : item.qEn}</span>
                      <ChevronDown size={18} className="sp-faq-chevron" />
                    </button>
                    {isOpen && (
                      <div className="sp-faq-body">
                        <p>{isAr ? item.aAr : item.aEn}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Final Conversion Banner */}
            <div className="sp-cta-banner" style={{ marginTop: 44 }}>
              <h2>{bi('جاهز تظبّط محلك وتعرف صافي مكسبك كل يوم؟', 'Ready to run your store with full clarity?')}</h2>
              <p>
                {bi(
                  'سجّل الآن بحساب Google أو بكود التفعيل، وابدأ البيع والطباعة خلال دقيقة واحدة.',
                  'Sign in with Google or your Activation Code and start billing in under a minute.'
                )}
              </p>
              <div className="sp-cta-banner-actions">
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'google');
                  }}
                >
                  <GoogleMark size={16} />
                  <span>{bi('ابدأ بحساب Google', 'Start with Google')}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister(heroSystem, 'code');
                  }}
                >
                  <KeyRound size={15} />
                  <span>{bi('لدي كود تفعيل', 'Use Activation Code')}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ============================================================
          FOOTER (WITH PRIVACY & TERMS LINKS FOR GOOGLE VERIFICATION)
         ============================================================ */}
      <footer className="sp-footer">
        <div className="sp-wrap sp-footer-grid">
          <div className="sp-footer-brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BrandMark size={30} />
              <div>
                <div className="sp-brand-name">{bi('سيستمات — Systemat', 'Systemat')}</div>
                <div className="sp-brand-sub">
                  {bi('أنظمة إدارة المحلات والصيدليات ونقاط البيع', 'Unified Retail, Mobile & Vet POS Platform')}
                </div>
              </div>
            </div>
            <p className="sp-footer-copy">
              © {new Date().getFullYear()} {bi('سيستمات (Systemat). جميع الحقوق محفوظة.', 'Systemat. All rights reserved.')}
            </p>
          </div>

          <div className="sp-footer-links">
            <button type="button" onClick={() => scrollTo('sp-systems')}>
              Mobix · Vetra · Retail
            </button>
            <button type="button" onClick={() => scrollTo('sp-download')}>
              {bi('تحميل التطبيق', 'Downloads')}
            </button>
            <a
              href="/privacy"
              onClick={(e) => {
                if (onOpenLegal) {
                  e.preventDefault();
                  onOpenLegal('privacy');
                }
              }}
            >
              {bi('سياسة الخصوصية', 'Privacy Policy')}
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                if (onOpenLegal) {
                  e.preventDefault();
                  onOpenLegal('terms');
                }
              }}
            >
              {bi('شروط الاستخدام', 'Terms of Service')}
            </a>
            {cloudConfig.supportWhatsapp && (
              <a
                href={`https://wa.me/${cloudConfig.supportWhatsapp.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="sp-footer-wa"
              >
                <MessageCircle size={14} />
                <span>{bi('تواصل واتساب', 'WhatsApp Support')}</span>
              </a>
            )}
            {onOpenSuperAdmin && (
              <button
                type="button"
                className="sp-footer-admin-btn"
                onClick={() => {
                  sounds.playClick();
                  onOpenSuperAdmin();
                }}
              >
                <ShieldCheck size={13} />
                <span>{bi('لوحة الإدارة', 'Admin')}</span>
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* System Details Modal (with Real Product Screenshot) */}
      {detailModal && (
        <div
          className="sp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={detailModal.brandName}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailModal(null);
          }}
        >
          <div className="sp-modal-box">
            <button
              type="button"
              className="sp-icon-pill sp-icon-circle"
              onClick={() => setDetailModal(null)}
              aria-label={bi('إغلاق', 'Close')}
              style={{ position: 'absolute', top: 16, insetInlineEnd: 16 }}
            >
              <X size={15} />
            </button>

            <span className={`sp-sys-pill ${detailModal.isEmeraldPill ? 'sp-sys-pill-emerald' : ''}`}>
              {isAr ? detailModal.pillAr : detailModal.pillEn}
            </span>
            <h3 translate="no" style={{ fontSize: 21, fontWeight: 700, marginBottom: 6 }}>
              {detailModal.brandName}
            </h3>
            <p style={{ fontSize: 13.5, color: 'var(--sp-text-2)', marginBottom: 14 }}>
              {isAr ? detailModal.descAr : detailModal.descEn}
            </p>

            <div className="sp-modal-preview">
              <img
                src={detailModal.previewImg}
                alt={isAr ? detailModal.previewCaptionAr : detailModal.previewCaptionEn}
                width={1710}
                height={1020}
              />
            </div>

            <ul className="sp-check-list" style={{ marginBottom: 20 }}>
              {(isAr ? detailModal.featuresAr : detailModal.featuresEn).map((feat, idx) => (
                <li key={idx} style={{ alignItems: 'flex-start' }}>
                  <Check size={15} style={{ marginTop: 3 }} />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="sp-btn sp-btn-primary sp-btn-lg"
                style={{ flex: 1 }}
                onClick={() => {
                  const chosen = detailModal.id;
                  setDetailModal(null);
                  onStartRegister(chosen, 'google');
                }}
              >
                <GoogleMark size={16} />
                <span>{bi(`ابدأ بنظام ${detailModal.brandName} بجوجل`, `Start ${detailModal.brandName} with Google`)}</span>
              </button>
              <button
                type="button"
                className="sp-btn sp-btn-secondary sp-btn-lg"
                onClick={() => {
                  const chosen = detailModal.id;
                  setDetailModal(null);
                  onStartRegister(chosen, 'code');
                }}
              >
                <KeyRound size={15} />
                <span>{bi('بكود التفعيل', 'With Code')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox for Real Screenshots */}
      {lightbox && (
        <div
          className="sp-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightbox(null);
          }}
        >
          <div className="sp-lightbox-inner">
            <div className="sp-lightbox-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span className="sp-sys-pill sp-sys-pill-emerald" style={{ margin: 0 }}>
                  {lightbox.badge}
                </span>
                <strong style={{ color: '#F8FAFC', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {lightbox.title}
                </strong>
              </div>
              <button
                type="button"
                className="sp-icon-pill sp-icon-circle"
                onClick={() => setLightbox(null)}
                aria-label={bi('إغلاق التكبير', 'Close preview')}
              >
                <X size={16} />
              </button>
            </div>
            <img src={lightbox.src} alt={lightbox.title} className="sp-lightbox-img" />
          </div>
        </div>
      )}
    </div>
  );
}

export default SystematLandingPage;

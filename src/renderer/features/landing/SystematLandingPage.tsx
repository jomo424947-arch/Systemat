import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Globe,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { BusinessType } from '../../../shared/types/systemat.types';
import { useSystemat } from '../../lib/SystematContext';
import { sounds } from '../../lib/sounds';
import { BrandMark } from './BrandMark';
import { HeroMockup } from './HeroMockup';
import { JOB_TABS, SYSTEM_PRODUCTS, SystemProductMeta } from './landingCopy';
import './systemat-portal.css';

interface SystematLandingPageProps {
  onStartRegister: (preselectedType?: BusinessType) => void;
  onOpenCloudLogin: () => void;
  onBackToLocalLogin?: () => void;
  onOpenSuperAdmin?: () => void;
}

export function SystematLandingPage({
  onStartRegister,
  onOpenCloudLogin,
  onBackToLocalLogin,
  onOpenSuperAdmin,
}: SystematLandingPageProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const [detailModal, setDetailModal] = useState<SystemProductMeta | null>(null);

  const isAr = language === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;
  const activeTab = JOB_TABS[activeTabIdx] || JOB_TABS[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="sp-scope">
      {/* Navbar */}
      <header className="sp-nav">
        <div className="sp-wrap sp-nav-inner">
          <button type="button" className="sp-brand" onClick={() => scrollTo('sp-top')}>
            <BrandMark size={32} />
            <div style={{ textAlign: 'start' }}>
              <div className="sp-brand-name">{bi('سيستمات', 'Systemat')}</div>
              <div className="sp-brand-sub">{bi('إدارة ذكية لمحلك', 'Smart Shop Software')}</div>
            </div>
          </button>

          <nav className="sp-nav-links" aria-label={bi('التنقل الرئيسي', 'Main navigation')}>
            <button type="button" className="sp-nav-link" onClick={() => scrollTo('sp-way')}>
              {bi('المنصة', 'Platform')}
            </button>
            <button type="button" className="sp-nav-link" onClick={() => scrollTo('sp-jobs')}>
              {bi('الوظائف', 'Workflows')}
            </button>
            <button type="button" className="sp-nav-link" onClick={() => scrollTo('sp-systems')}>
              {bi('الأنظمة', 'Systems')}
            </button>
            <button type="button" className="sp-nav-link" onClick={() => scrollTo('sp-why')}>
              {bi('ليه سيستمات', 'Why Systemat')}
            </button>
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

            {onBackToLocalLogin && (
              <button
                type="button"
                className="sp-btn sp-btn-ghost sp-btn-sm"
                onClick={onBackToLocalLogin}
              >
                {bi('رجوع للدخول', 'Back to Login')}
              </button>
            )}

            <button
              type="button"
              className="sp-btn sp-btn-secondary sp-btn-sm"
              onClick={() => {
                sounds.playClick();
                onOpenCloudLogin();
              }}
            >
              {bi('دخول', 'Sign in')}
            </button>

            <button
              type="button"
              className="sp-btn sp-btn-primary sp-btn-sm"
              onClick={() => {
                sounds.playClick();
                onStartRegister('mobile_shop');
              }}
            >
              {bi('ابدأ دلوقتي', 'Start now')}
            </button>
          </div>
        </div>
      </header>

      <main id="sp-top">
        {/* Hero Section */}
        <section className="sp-hero">
          <div className="sp-wrap sp-hero-grid">
            <div>
              <span className="sp-eyebrow">
                <Sparkles size={13} />
                <span>{bi('منصة إدارة محلات مصرية · بسيطة وسريعة', 'Store Management Platform · Egypt')}</span>
              </span>

              <h1 className="sp-hero-title">
                {isAr ? (
                  <>
                    سيستم واحد <em>يلمّ شغلك</em>، ويخلّيك شايف مكسبك لحظة بلحظة.
                  </>
                ) : (
                  <>
                    Software for <em>every shop</em>, built to run your daily business.
                  </>
                )}
              </h1>

              <p className="sp-hero-lead">
                {bi(
                  'سواء عندك محل موبايلات وصيانة، صيدلية بيطرية، أو محل تجاري — سيستمات بيظبّطلك الكاشير والمخزن والحسابات في شاشة هادية ومريحة، وشغّال معاك طول اليوم حتى لو النت قطع.',
                  'Whether you run a mobile & repair shop, a veterinary pharmacy, or a retail store — Systemat keeps your sales, stock, and daily profits organized, even offline.'
                )}
              </p>

              <div className="sp-hero-cta">
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  onClick={() => {
                    sounds.playClick();
                    onStartRegister('mobile_shop');
                  }}
                >
                  <span>{bi('ابدأ محلك في دقيقة', 'Create store account')}</span>
                  <ArrowIcon size={15} />
                </button>

                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  onClick={() => scrollTo('sp-systems')}
                >
                  {bi('اتفرج على الأنظمة', 'Explore systems')}
                </button>
              </div>

              <div className="sp-trust-row">
                <div className="sp-trust-item">
                  <strong className="sp-num">3</strong>
                  <span>{bi('أنظمة متخصصة جاهزة', 'Specialized systems')}</span>
                </div>
                <div className="sp-trust-item">
                  <strong className="sp-num">100%</strong>
                  <span>{bi('شغّال أوفلاين بدون نت', 'Offline ready')}</span>
                </div>
                <div className="sp-trust-item">
                  <strong className="sp-num">24/7</strong>
                  <span>{bi('نسخ سحابي وحماية تلقائية', 'Auto cloud backup')}</span>
                </div>
              </div>
            </div>

            <HeroMockup isAr={isAr} />
          </div>
        </section>

        {/* Section 1: The Systemat Way (Odoo 3-Pillar Clarity) */}
        <section className="sp-section" id="sp-way">
          <div className="sp-wrap">
            <div className="sp-sh">
              <span className="sp-eyebrow">{bi('طريقة سيستمات', 'The Systemat way')}</span>
              <h2>{bi('شغّل محلك على رواقة. اربط أدواتك. طمّن بالك على حساباتك.', 'Run your shop smoothly. Connect your tools. Protect your data.')}</h2>
              <p>
                {bi(
                  'من غير شاشات معقدة ولا خطوات كتير — كل حاجة مترتبة على قد شغل المحل الفعلي.',
                  'No cluttered menus or steep learning curve — structured around how shops actually operate.'
                )}
              </p>
            </div>

            <div className="sp-grid-3">
              <article className="sp-card">
                <div className="sp-card-num sp-num">1</div>
                <h3>{bi('بيع ومخزون في مكان واحد', 'Sales & stock in one place')}</h3>
                <p>
                  {bi(
                    'كل فاتورة بتخصم من المخزن لحظتها وتسمّع في تقارير الأرباح والوردية من غير ما تراجع ورا حد.',
                    'Every sale updates inventory instantly and feeds straight into shift closing and profit reports.'
                  )}
                </p>
              </article>

              <article className="sp-card">
                <div className="sp-card-num sp-num">2</div>
                <h3>{bi('متوافق مع طابعتك والباركود', 'Works with your hardware')}</h3>
                <p>
                  {bi(
                    'وصل سكانر الباركود وطابعة الفواتير 80mm وابدأ طباعة في ثواني من غير تعريفات متعبة.',
                    'Plug in your barcode scanner and 80mm thermal printer and start issuing receipts right away.'
                  )}
                </p>
              </article>

              <article className="sp-card">
                <div className="sp-card-num sp-num">3</div>
                <h3>{bi('بياناتك محفوظة ومعزولة', 'Isolated & backed up')}</h3>
                <p>
                  {bi(
                    'كل محل ليه قاعدة بيانات خاصة بيه على جهازك، مع مزامنة سحابية تحفظ شغلك لو غيرت الكمبيوتر.',
                    'Each store has its own isolated local database plus cloud sync so you never lose a record.'
                  )}
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Section 2: Odoo-style Job-by-Job Interactive Tabs */}
        <section className="sp-section sp-section-alt" id="sp-jobs">
          <div className="sp-wrap">
            <div className="sp-sh">
              <span className="sp-eyebrow">{bi('السيستم بيعمل إيه؟', 'What Systemat does')}</span>
              <h2>{bi('كل شغل المحل متقسم خطوة بخطوة', 'Organized job by job')}</h2>
              <p>
                {bi(
                  'اختار الجزء اللي يهمك في شغلك وشوف إزاي سيستمات بيختصر وقتك كل يوم.',
                  'Pick any part of your daily workflow to see how Systemat simplifies it.'
                )}
              </p>
            </div>

            <div className="sp-tabs" role="tablist" aria-label={bi('وظائف النظام', 'System workflows')}>
              {JOB_TABS.map((tab, idx) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTabIdx === idx}
                  className={`sp-tab-btn ${activeTabIdx === idx ? 'active' : ''}`}
                  onClick={() => {
                    sounds.playClick();
                    setActiveTabIdx(idx);
                  }}
                >
                  {isAr ? tab.tabAr : tab.tabEn}
                </button>
              ))}
            </div>

            <div className="sp-pane">
              <div>
                <h3>{isAr ? activeTab.titleAr : activeTab.titleEn}</h3>
                <p className="sp-pane-desc">{isAr ? activeTab.descAr : activeTab.descEn}</p>
                <ul className="sp-check-list">
                  {(isAr ? activeTab.bulletsAr : activeTab.bulletsEn).map((b, i) => (
                    <li key={i}>
                      <Check size={15} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="sp-btn sp-btn-primary"
                  onClick={() => onStartRegister('mobile_shop')}
                >
                  <span>{bi('جرّب السيستم دلوقتي', 'Get started')}</span>
                  <ArrowIcon size={14} />
                </button>
              </div>

              <div className="sp-table-card">
                <table className="sp-table">
                  <thead>
                    <tr>
                      {(isAr ? activeTab.tableHeadersAr : activeTab.tableHeadersEn).map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeTab.rows.map((row, idx) => (
                      <tr key={idx}>
                        {(isAr ? row.cellsAr : row.cellsEn).map((cell, ci) => (
                          <td key={ci} style={ci === 0 ? { fontWeight: 600, color: 'var(--sp-text)' } : undefined}>
                            {cell}
                          </td>
                        ))}
                        <td>
                          <span className={`sp-tag ${row.warn ? 'sp-tag-warn' : ''}`}>
                            {isAr ? row.statusAr : row.statusEn}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Ready Systems */}
        <section className="sp-section" id="sp-systems">
          <div className="sp-wrap">
            <div className="sp-sh">
              <span className="sp-eyebrow">{bi('الأنظمة المتاحة', 'Ready systems')}</span>
              <h2>{bi('اختار النسخة اللي متفصلة على مقاس نشاطك', 'Pick the system built for your business')}</h2>
              <p>
                {bi(
                  'أول ما تختار نوع محلك، الشاشات والوحدات والتقارير بتتظبط لوحدها على شغلك.',
                  'Once you pick your business type, screens, units, and reports configure themselves.'
                )}
              </p>
            </div>

            <div className="sp-grid-3">
              {SYSTEM_PRODUCTS.map((sys) => (
                <article key={sys.id} className="sp-card" style={{ display: 'flex', flexDirection: 'column' }}>
                  <div>
                    <span className={`sp-sys-pill ${sys.isMintPill ? 'sp-sys-pill-mint' : ''}`}>
                      {isAr ? sys.pillAr : sys.pillEn}
                    </span>
                    <h3>{sys.brandName}</h3>
                    <p style={{ marginTop: 4 }}>{isAr ? sys.descAr : sys.descEn}</p>
                    <div className="sp-chip-row">
                      {(isAr ? sys.chipsAr : sys.chipsEn).map((chip, i) => (
                        <span key={i} className="sp-chip">
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginTop: 20, paddingTop: 14, borderTop: '1px solid var(--sp-border)' }}>
                    <button
                      type="button"
                      className="sp-btn sp-btn-primary sp-btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => {
                        sounds.playClick();
                        onStartRegister(sys.id);
                      }}
                    >
                      {bi('ابدأ بالنظام ده', 'Start with this')}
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
              ))}
            </div>
          </div>
        </section>

        {/* Section 4: Why Store Owners Trust Systemat */}
        <section className="sp-section sp-section-alt" id="sp-why">
          <div className="sp-wrap">
            <div className="sp-sh">
              <span className="sp-eyebrow">{bi('ليه سيستمات؟', 'Why Systemat')}</span>
              <h2>{bi('مبني للشغل اليومي الحقيقي، مش للعرض بس', 'Built for everyday store operations')}</h2>
            </div>

            <div className="sp-grid-3">
              <article className="sp-card">
                <div className="sp-card-num">
                  <Zap size={17} />
                </div>
                <h3>{bi('سرعة على الكاشير', 'Fast at the counter')}</h3>
                <p>
                  {bi(
                    'واجهة هادية وبسيطة تخلي أي كاشير يقطع فاتورة في 3 ثواني من غير غلطة.',
                    'Clean counter screen lets any cashier complete a sale in seconds.'
                  )}
                </p>
              </article>

              <article className="sp-card">
                <div className="sp-card-num">
                  <WifiOff size={17} />
                </div>
                <h3>{bi('ما يقفش لو النت فصل', 'Zero downtime offline')}</h3>
                <p>
                  {bi(
                    'فواتيرك وجردك شغالين محلياً بسرعة الجهاز، والمزامنة بترجع ترفع كل حاجة لوحدها.',
                    'Billing and stock run locally at full speed; sync catches up automatically.'
                  )}
                </p>
              </article>

              <article className="sp-card">
                <div className="sp-card-num">
                  <ShieldCheck size={17} />
                </div>
                <h3>{bi('أمان وصلاحيات واضحة', 'Clear roles & safety')}</h3>
                <p>
                  {bi(
                    'كل موظف ليه كود PIN خاص بيه وصلاحيات محددة، وصاحب المحل متابع كل حركة.',
                    'Individual PIN codes and clear permissions keep your cash drawer protected.'
                  )}
                </p>
              </article>
            </div>

            <div className="sp-cta-banner" style={{ marginTop: 40 }}>
              <h2>{bi('جاهز تظبّط محلك وتبدأ شغل على نضيف؟', 'Ready to run your shop with clarity?')}</h2>
              <p>
                {bi(
                  'سجّل بيانات محلك في دقيقة واحدة وابدأ البيع ومتابعة أرباحك فوراً.',
                  'Set up your store in one minute and start billing and tracking profit right away.'
                )}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  onClick={() => onStartRegister('mobile_shop')}
                >
                  <span>{bi('إنشاء حساب محل جديد', 'Create Store Account')}</span>
                  <ArrowIcon size={15} />
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-lg"
                  onClick={onOpenCloudLogin}
                >
                  {bi('عندي حساب بالفعل', 'I Already Have an Account')}
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="sp-footer">
        <div
          className="sp-wrap"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BrandMark size={24} />
            <span>© {new Date().getFullYear()} {bi('سيستمات — Systemat. جميع الحقوق محفوظة.', 'Systemat. All rights reserved.')}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontWeight: 600 }}>
            <span>Mobix</span>
            <span>·</span>
            <span>Vetra</span>
            <span>·</span>
            <span>Systemat Retail</span>
            {onOpenSuperAdmin && (
              <button
                type="button"
                className="sp-btn sp-btn-ghost sp-btn-sm"
                onClick={() => {
                  sounds.playClick();
                  onOpenSuperAdmin();
                }}
              >
                <ShieldCheck size={14} />
                <span>{bi('لوحة الإدارة المركزية', 'Admin Console')}</span>
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Text-only System Details Modal (No screenshots) */}
      {detailModal && (
        <div
          className="sp-modal-backdrop"
          role="dialog"
          aria-modal="true"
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

            <span className={`sp-sys-pill ${detailModal.isMintPill ? 'sp-sys-pill-mint' : ''}`}>
              {isAr ? detailModal.pillAr : detailModal.pillEn}
            </span>
            <h3 style={{ fontSize: 19, fontWeight: 700, marginBottom: 6 }}>{detailModal.brandName}</h3>
            <p style={{ fontSize: 13.5, color: 'var(--sp-text-2)', marginBottom: 16 }}>
              {isAr ? detailModal.descAr : detailModal.descEn}
            </p>

            <ul className="sp-check-list" style={{ marginBottom: 20 }}>
              {(isAr ? detailModal.featuresAr : detailModal.featuresEn).map((feat, idx) => (
                <li key={idx} style={{ alignItems: 'flex-start' }}>
                  <Check size={15} style={{ marginTop: 3 }} />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              className="sp-btn sp-btn-primary sp-btn-lg"
              style={{ width: '100%' }}
              onClick={() => {
                const chosen = detailModal.id;
                setDetailModal(null);
                onStartRegister(chosen);
              }}
            >
              <span>{bi(`ابدأ الآن بنظام ${detailModal.brandName}`, `Start with ${detailModal.brandName}`)}</span>
              <ArrowIcon size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default SystematLandingPage;

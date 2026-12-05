import React from 'react';
import { Maximize2, ShieldCheck, WifiOff } from 'lucide-react';
import { BusinessType } from '../../../shared/types/systemat.types';
import { SYSTEM_PRODUCTS, SystemProductMeta } from './landingCopy';

interface HeroMockupProps {
  isAr: boolean;
  activeSystem: BusinessType;
  onSelectSystem: (sys: BusinessType) => void;
  onExpandImage: (img: string, title: string, badge: string) => void;
}

/**
 * معاينة حقيقية تفاعلية لنظام سيستمات (Real Live App Preview Frame)
 * تعرض لقطات شاشة فعلية للأنظمة الثلاثة مع إمكانية التبديل الفوري والتكبير (Lightbox)
 */
export function HeroMockup({
  isAr,
  activeSystem,
  onSelectSystem,
  onExpandImage,
}: HeroMockupProps): React.ReactElement {
  const current: SystemProductMeta =
    SYSTEM_PRODUCTS.find((s) => s.id === activeSystem) || SYSTEM_PRODUCTS[0];

  const caption = isAr ? current.previewCaptionAr : current.previewCaptionEn;

  return (
    <div className="sp-showcase-stage">
      {/* System Switcher Pills */}
      <div
        className="sp-showcase-switcher"
        role="tablist"
        aria-label={isAr ? 'معاينة أنظمة سيستمات' : 'Preview Systemat verticals'}
      >
        {SYSTEM_PRODUCTS.map((sys) => {
          const isSelected = sys.id === activeSystem;
          return (
            <button
              key={sys.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`sp-switcher-btn ${isSelected ? 'active' : ''}`}
              onClick={() => onSelectSystem(sys.id)}
            >
              <span className="sp-switcher-brand" translate="no">
                {sys.brandName}
              </span>
              <span className="sp-switcher-sub">
                {sys.id === 'mobile_shop'
                  ? isAr
                    ? 'موبايلات'
                    : 'Mobile'
                  : sys.id === 'vet_pharmacy'
                  ? isAr
                    ? 'بيطري'
                    : 'Vet'
                  : isAr
                  ? 'تجزئة'
                  : 'Retail'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Real Application Window Frame */}
      <div className="sp-app-frame">
        <div className="sp-app-frame-bar">
          <div className="sp-frame-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>

          <div className="sp-frame-caption">
            <span className="sp-live-dot" aria-hidden="true" />
            <span>{caption}</span>
          </div>

          <button
            type="button"
            className="sp-frame-expand"
            onClick={() => onExpandImage(current.previewImg, caption, current.brandName)}
            aria-label={isAr ? 'تكبير شاشة النظام' : 'Expand system screenshot'}
            title={isAr ? 'تكبير الصورة' : 'Expand'}
          >
            <Maximize2 size={14} />
          </button>
        </div>

        <button
          type="button"
          className="sp-app-viewport"
          onClick={() => onExpandImage(current.previewImg, caption, current.brandName)}
          aria-label={isAr ? `تكبير ${caption}` : `Inspect ${caption}`}
        >
          <img
            src={current.previewImg}
            alt={caption}
            width={1710}
            height={1020}
            loading="eager"
            decoding="async"
          />
          <span className="sp-zoom-hint" aria-hidden="true">
            <Maximize2 size={13} />
            <span>{isAr ? 'اضغط للتكبير' : 'Click to inspect'}</span>
          </span>
        </button>

        {/* Bottom Status Strip */}
        <div className="sp-frame-footer">
          <span className="sp-frame-meta">
            <WifiOff size={13} />
            <span>{isAr ? 'يعمل 100% أوفلاين + مزامنة لحظية' : '100% Offline + Real-time Cloud Sync'}</span>
          </span>
          <span className="sp-frame-meta sp-frame-meta-emerald">
            <ShieldCheck size={13} />
            <span>{isAr ? 'واجهة فعلية من الإصدار 3.0' : 'Actual v3.0 Interface'}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export { HeroMockup as HeroShowcase };

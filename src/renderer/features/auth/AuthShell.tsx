import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { useSystemat } from '../../lib/SystematContext';
import { sounds } from '../../lib/sounds';
import { BrandMark } from '../landing/BrandMark';
import '../landing/systemat-portal.css';

interface AuthShellProps {
  children: React.ReactNode;
  wide?: boolean;
  split?: boolean;
  onBack?: () => void;
  footerRight?: React.ReactNode;
  belowCard?: React.ReactNode;
}

export function AuthShell({
  children,
  wide = false,
  split = false,
  onBack,
  footerRight,
  belowCard,
}: AuthShellProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const isAr = language === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const cardClass = split
    ? 'sp-auth-card sp-auth-card-split'
    : wide
    ? 'sp-auth-card sp-auth-card-wide'
    : 'sp-auth-card';

  return (
    <div className="sp-scope">
      <div className="sp-auth-page">
        <div className="sp-auth-grid-overlay" aria-hidden="true" />

        {/* Top Bar */}
        <header className="sp-auth-header">
          <div className="sp-brand" style={{ cursor: onBack ? 'pointer' : 'default' }} onClick={onBack}>
            <BrandMark size={36} />
            <div>
              <div className="sp-brand-row">
                <span className="sp-brand-name">{bi('سيستمات', 'Systemat')}</span>
                <span className="sp-brand-en" translate="no">
                  {isAr ? 'Systemat' : 'سيستمات'}
                </span>
              </div>
              <div className="sp-brand-sub">{bi('إدارة متكاملة لمحلك', 'Unified Store Management')}</div>
            </div>
          </div>

          <div className="sp-auth-tools">
            <span className="sp-status-pill">
              <span className="sp-status-dot" aria-hidden="true" />
              <span>{bi('اتصال آمن', 'Secure')}</span>
            </span>

            <button
              type="button"
              className="sp-icon-pill"
              onClick={() => {
                sounds.playClick();
                toggleLanguage();
              }}
              aria-label={bi('التبديل إلى الإنجليزية', 'Switch to Arabic')}
            >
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

            {onBack && (
              <button
                type="button"
                className="sp-icon-pill sp-icon-circle"
                onClick={() => {
                  sounds.playClick();
                  onBack();
                }}
                aria-label={bi('رجوع', 'Back')}
                title={bi('رجوع', 'Back')}
              >
                <BackIcon size={15} />
              </button>
            )}
          </div>
        </header>

        {/* Centered Card */}
        <main className="sp-auth-center">
          <div className={cardClass}>{children}</div>
          {belowCard}
        </main>

        {/* Bottom Floating Pills & Meta */}
        <footer className="sp-auth-footer">
          <div className="sp-feature-pills">
            <span className="sp-feature-pill">
              <Zap size={12} />
              <span>{bi('جاهز للبيع فوراً', 'Ready for immediate sales')}</span>
            </span>
            <span className="sp-feature-pill">
              <RefreshCw size={12} />
              <span>{bi('شغّال أوفلاين بكامل سرعته', 'Full speed offline')}</span>
            </span>
            <span className="sp-feature-pill">
              <ShieldCheck size={12} />
              <span>{bi('عزل وحفظ سحابي تلقائي', 'Isolated & backed up')}</span>
            </span>
          </div>

          <div className="sp-auth-footer-meta">{footerRight}</div>
        </footer>
      </div>
    </div>
  );
}

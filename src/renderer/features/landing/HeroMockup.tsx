import React from 'react';

interface HeroMockupProps {
  isAr: boolean;
}

export function HeroMockup({ isAr }: HeroMockupProps): React.ReactElement {
  return (
    <div className="sp-mockup-stage" aria-hidden="true">
      <div className="sp-mockup-window">
        <div className="sp-mockup-bar">
          <div className="sp-mockup-dots">
            <span />
            <span />
            <span />
          </div>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--sp-text-3)' }}>
            {isAr ? 'ملخص اليوم — سيستمات' : 'Daily Overview — Systemat'}
          </span>
        </div>

        <div className="sp-mockup-body">
          <div className="sp-mockup-rail">
            <span />
            <span />
            <span />
            <span />
          </div>

          <div className="sp-mockup-main">
            <div className="sp-kpi-row">
              <div className="sp-kpi-box">
                <span>{isAr ? 'مبيعات اليوم' : 'Sales today'}</span>
                <strong className="sp-num">{isAr ? '18.4k ج.م' : 'EGP 18.4k'}</strong>
              </div>
              <div className="sp-kpi-box">
                <span>{isAr ? 'عدد الفواتير' : 'Invoices'}</span>
                <strong className="sp-num">126</strong>
              </div>
              <div className="sp-kpi-box">
                <span>{isAr ? 'نواقص المخزن' : 'Low stock'}</span>
                <strong className="sp-num">4</strong>
              </div>
            </div>

            <div className="sp-chart-box">
              <div className="sp-chart-head">
                <span>{isAr ? 'حركة المبيعات الأسبوعية' : 'Weekly sales trend'}</span>
                <span className="sp-chart-pill">+18%</span>
              </div>
              <svg viewBox="0 0 360 88" style={{ width: '100%', height: 76, display: 'block' }} preserveAspectRatio="none">
                <defs>
                  <linearGradient id="spChartFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--sp-primary)" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="var(--sp-primary)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 74 C45 66, 75 44, 115 50 S185 24, 230 34 S305 16, 360 10 L360 88 L0 88 Z"
                  fill="url(#spChartFill)"
                />
                <path
                  d="M0 74 C45 66, 75 44, 115 50 S185 24, 230 34 S305 16, 360 10"
                  fill="none"
                  stroke="var(--sp-primary)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            <div className="sp-mini-rows">
              <div className="sp-mini-row">
                <span>{isAr ? 'فاتورة كاشير #418' : 'POS Invoice #418'}</span>
                <strong className="sp-num" style={{ color: 'var(--sp-text)' }}>
                  {isAr ? '650 ج.م' : 'EGP 650'}
                </strong>
              </div>
              <div className="sp-mini-row">
                <span>{isAr ? 'استلام صيانة #104' : 'Repair Ticket #104'}</span>
                <strong className="sp-num" style={{ color: 'var(--sp-text)' }}>
                  {isAr ? '320 ج.م' : 'EGP 320'}
                </strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="sp-mockup-float-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--sp-text-2)' }}>
            {isAr ? 'صافي ربح الأسبوع' : 'Weekly net profit'}
          </span>
          <span className="sp-status-dot" />
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 42 }}>
          {[36, 54, 44, 72, 62, 92].map((h, i) => (
            <span
              key={i}
              style={{
                flex: 1,
                height: `${h}%`,
                borderRadius: '4px 4px 0 0',
                backgroundColor: i === 5 ? 'var(--sp-primary)' : 'var(--sp-mint-dot)',
                opacity: i === 5 ? 1 : 0.72,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

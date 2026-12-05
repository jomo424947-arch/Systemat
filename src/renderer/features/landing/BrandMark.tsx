import React from 'react';

interface BrandMarkProps {
  size?: number;
}

/**
 * شعار سيستمات الأصلي (Systemat Official Mark)
 * يطابق الهوية الحقيقية للمنصة: النيلي الملكي العميق (#241046) مع حرف S الزمردي الحيوي (#38E09B)
 */
export function BrandMark({ size = 36 }: BrandMarkProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      aria-hidden="true"
      style={{
        borderRadius: Math.round(size * 0.25),
        flexShrink: 0,
        display: 'block',
      }}
    >
      <defs>
        <linearGradient id="sysBrandBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2D1458" />
          <stop offset="100%" stopColor="#1E0E3B" />
        </linearGradient>
        <linearGradient id="sysBrandEmerald" x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stopColor="#46ECA5" />
          <stop offset="100%" stopColor="#1DB577" />
        </linearGradient>
      </defs>
      <rect width="120" height="120" rx="28" fill="url(#sysBrandBg)" />
      <circle cx="60" cy="60" r="44" fill="#1A1940" />
      <path
        d="M78 44 C78 32, 69 27, 58.5 27 C46 27, 38 34, 38 44 C38 55, 47 59, 59 62 C70 64.8, 74 68.5, 74 75.5 C74 82, 68 86, 59 86 C50 86, 44 82, 43 74"
        fill="none"
        stroke="url(#sysBrandEmerald)"
        strokeWidth="13.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="77" cy="43" r="3.8" fill="#F2FBF7" />
      <circle cx="43.5" cy="74.5" r="3.8" fill="#F2FBF7" />
    </svg>
  );
}

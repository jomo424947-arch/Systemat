import React from 'react';

interface BrandMarkProps {
  size?: number;
}

export function BrandMark({ size = 34 }: BrandMarkProps): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1072 1072"
      aria-hidden="true"
      style={{ borderRadius: Math.round(size * 0.26), flexShrink: 0, display: 'block' }}
    >
      <rect width="1072" height="1072" rx="230" fill="#6C3CF0" />
      <path
        d="M452 304 L518 304 C488 311 462 330 476 352 C482 368 492 385 503 400 L694 590 A104 104 0 0 1 620 766 L553 766 C585 758 605 730 590 705 C584 692 576 682 567 671 L378 481 A104 104 0 0 1 452 304 Z"
        fill="#FFFFFF"
      />
      <path
        d="M553 304 L620 304 A104 104 0 0 1 692 483 Q667 505 641 482 L563 404 C600 368 605 330 553 304 Z"
        fill="#15161B"
      />
      <path
        d="M553 304 L620 304 A104 104 0 0 1 692 483 Q667 505 641 482 L563 404 C600 368 605 330 553 304 Z"
        fill="#15161B"
        transform="rotate(180 536 535)"
      />
    </svg>
  );
}

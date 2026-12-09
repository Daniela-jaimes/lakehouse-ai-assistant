interface BrandLogoProps {
  size?: number;
  variant?: 'on-dark' | 'on-light';
}

export function BrandLogo({ size = 34, variant = 'on-dark' }: BrandLogoProps) {
  const isLight = variant === 'on-light';
  const strokeMain = isLight ? '#0B0D10' : '#FFFFFF';
  const navyFill = isLight ? '#0F294A' : '#1E3A5F';

  return (
    <span
      className={`brand-emblem brand-emblem--${variant}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.64)}
        height={Math.round(size * 0.64)}
        viewBox="0 0 24 24"
        fill="none"
      >
        {/* Architectural hexagonal data vault with diagonal navy facet */}
        <path
          d="M12 2.5L20.5 7.25V16.75L12 21.5L3.5 16.75V7.25L12 2.5Z"
          stroke={strokeMain}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M12 2.5L20.5 7.25L12 12L3.5 7.25L12 2.5Z"
          fill={navyFill}
        />
        <path
          d="M12 12V21.5M3.5 12L12 16.75L20.5 12"
          stroke={strokeMain}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

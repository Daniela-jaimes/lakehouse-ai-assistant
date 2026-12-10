interface BrandLogoProps {
  size?: number;
  variant?: 'on-dark' | 'on-light';
}

export function BrandLogo({ size = 34, variant = 'on-dark' }: BrandLogoProps) {
  const isLight = variant === 'on-light';
  const pillarFill = isLight ? '#0F294A' : '#FFFFFF';
  const baseFill = isLight ? '#1E3A5F' : '#CBD5E1';
  const finFill = isLight ? '#1D4ED8' : '#60A5FA';

  return (
    <span
      className={`brand-emblem brand-emblem--${variant}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.66)}
        height={Math.round(size * 0.66)}
        viewBox="0 0 256 256"
        fill="none"
      >
        {/* Folded L architectural ribbon mark */}
        <path d="M 38 32 H 90 V 172 L 38 224 Z" fill={pillarFill} />
        <path d="M 62 224 L 114 172 H 218 V 224 Z" fill={baseFill} />
        <path d="M 118 136 L 218 36 V 104 L 186 136 H 118 Z" fill={finFill} />
      </svg>
    </span>
  );
}

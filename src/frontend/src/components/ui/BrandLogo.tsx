import { UNIFLOW_LOGO_SRC } from '@/assets/mascots';
import { cn } from '@/utils/cn';

type LogoSize = 'sm' | 'md' | 'lg';

const BADGE_PX: Record<LogoSize, number> = {
  sm: 30,
  md: 38,
  lg: 46,
};

export interface BrandLogoProps {
  size?: LogoSize;
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
}

/** 3D Claymorphism UniFlow elephant badge with optional wordmark. */
export function BrandLogo({
  size = 'md',
  showWordmark = true,
  subtitle,
  className,
}: BrandLogoProps) {
  const px = BADGE_PX[size];

  return (
    <div className={cn('brand-logo', `brand-logo--${size}`, className)}>
      <img
        src={UNIFLOW_LOGO_SRC}
        alt="UniFlow elephant logo"
        className="brand-logo-badge"
        width={px}
        height={px}
        decoding="async"
      />
      {showWordmark && (
        <div className="brand-logo-copy">
          <span className="brand-logo-wordmark">UniFlow</span>
          {subtitle && <span className="brand-logo-sub">{subtitle}</span>}
        </div>
      )}
    </div>
  );
}

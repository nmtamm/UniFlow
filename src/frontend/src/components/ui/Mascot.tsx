import { resolveMascot, type MascotKey } from '@/assets/mascots';
import { cn } from '@/utils/cn';

export type MascotSize = 'sm' | 'md' | 'lg' | 'xl' | 'fill';

export interface MascotProps {
  name: MascotKey;
  size?: MascotSize;
  /** Prefer transparent cutouts by default; use "idle" for empty-state poses and "full" only when a solid backdrop is intended. */
  variant?: 'cutout' | 'idle' | 'full';
  /** Provide alt text when the mascot conveys meaning; omit for decorative use. */
  alt?: string;
  className?: string;
}

export function Mascot({
  name,
  size = 'md',
  variant = 'cutout',
  alt = '',
  className,
}: MascotProps) {
  const mascot = resolveMascot(name);
  const src =
    variant === 'full' ? mascot.image : variant === 'idle' ? mascot.idle : mascot.cutout;
  const decorative = alt === '';

  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={decorative || undefined}
      draggable={false}
      loading="lazy"
      data-mascot={mascot.name.toLowerCase()}
      className={cn('ui-mascot', `ui-mascot--${size}`, className)}
    />
  );
}

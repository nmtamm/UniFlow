import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'ghost' | 'dark' | 'green' | 'amber' | 'red';
export type ButtonSize = 'md' | 'sm' | 'xs' | 'base';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** Spins the icon, e.g. while fetching. */
  spinning?: boolean;
  block?: boolean;
}

export function Button({
  variant = 'ghost',
  size = 'sm',
  icon,
  spinning = false,
  block = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'btn',
        `btn-${variant}`,
        size !== 'base' && `btn-${size}`,
        block && 'btn-block',
        className,
      )}
      {...rest}
    >
      {icon && (
        <Icon
          name={icon}
          size={size === 'xs' ? 11 : 13}
          className={spinning ? 'spin' : undefined}
        />
      )}
      {children}
    </button>
  );
}

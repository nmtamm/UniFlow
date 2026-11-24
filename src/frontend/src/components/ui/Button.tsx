import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/utils/cn';
import { Icon, type IconName } from './Icon';

// eslint-disable-next-line react-refresh/only-export-components
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 font-sans font-semibold cursor-pointer rounded-[9px] transition-all duration-150 select-none whitespace-nowrap active:translate-y-[1px] disabled:pointer-events-none disabled:opacity-70 disabled:translate-y-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-white shadow-btn-primary hover:bg-primary-hover btn-primary',
        ghost:
          'bg-clay-card text-ink-secondary border border-border shadow-btn-ghost hover:text-primary hover:border-primary-border-strong btn-ghost',
        dark: 'bg-ink text-white shadow-btn-dark hover:bg-ink-hover btn-dark',
        green: 'bg-green text-white shadow-btn-green hover:opacity-95 btn-green',
        amber: 'bg-amber text-white shadow-btn-amber hover:opacity-95 btn-amber',
        red: 'bg-red text-white shadow-btn-red hover:opacity-95 btn-red',
        destructive: 'bg-red text-white shadow-btn-red hover:opacity-95 btn-red',
        outline: 'border border-border bg-transparent hover:bg-clay-surface text-ink',
        secondary: 'bg-surface2 text-ink hover:opacity-95',
        link: 'text-primary underline-offset-4 hover:underline p-0 h-auto',
      },
      size: {
        md: 'text-[12px] px-3.5 py-2 btn-md',
        sm: 'text-[12px] px-3 py-1.5 btn-sm',
        xs: 'text-[11px] px-2.5 py-1 btn-xs',
        base: 'text-[13px] px-4 py-2',
      },
      block: {
        true: 'w-full btn-block',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'sm',
    },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>;

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  icon?: IconName;
  iconSize?: number;
  /** Spins the icon, e.g. while fetching. */
  spinning?: boolean;
  block?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'ghost',
      size = 'sm',
      block,
      asChild = false,
      icon,
      iconSize,
      spinning = false,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn('btn', buttonVariants({ variant, size, block, className }))}
        ref={ref}
        type={asChild ? undefined : type}
        {...props}
      >
        {icon && (
          <Icon
            name={icon}
            size={iconSize ?? (size === 'xs' ? 11 : 13)}
            className={spinning ? 'spin' : undefined}
          />
        )}
        {children}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

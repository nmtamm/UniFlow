import type { HTMLAttributes } from 'react';
import type { Tone } from '@/types';
import { cn } from '@/utils/cn';

interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  /** Shows a small dot in the tag's color before the text. */
  dot?: boolean;
}

export function Tag({ tone = 'ink', dot = false, className, children, ...rest }: TagProps) {
  return (
    <span className={cn('tag', `tag-${tone}`, className)} {...rest}>
      {dot && <span className="tag-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

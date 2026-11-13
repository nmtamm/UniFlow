import type { Member } from '@/types';
import { cn } from '@/utils/cn';

interface AvatarProps {
  member: Pick<Member, 'initials' | 'avatarColor' | 'name'> | undefined;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** Member initials on their profile color. */
export function Avatar({ member, size = 'sm', className }: AvatarProps) {
  return (
    <span
      className={cn('avatar', size !== 'sm' && `avatar-${size}`, className)}
      style={{ background: member?.avatarColor ?? 'var(--muted2)' }}
      title={member?.name}
    >
      {member?.initials ?? '?'}
    </span>
  );
}

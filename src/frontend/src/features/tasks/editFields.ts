/**
 * The field chrome the task modal's editable regions share.
 *
 * Separate from the components that use it so a change here does not cost the components
 * their fast-refresh state while editing.
 */

/** One column width for every action, so remove buttons and Add link share a right edge. */
export const ROWS = 'grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-2';
export const TERMS = 'grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 gap-y-2';
export const FIELD =
  'w-full rounded-md border border-border bg-clay-card px-2.5 py-1.5 text-[13px] text-ink shadow-card-sm outline-none focus:border-primary disabled:text-muted';

/** Mirrors the backend rule: a task under review keeps the shape the reviewer saw. */
export const LOCKED_NOTE = 'A task in review or done can no longer be edited.';

export function isWebLink(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

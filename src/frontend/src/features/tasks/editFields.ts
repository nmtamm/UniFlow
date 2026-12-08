/**
 * The field chrome, shapes and small helpers the task modal's editable regions share.
 *
 * Separate from the components that use it so a change here does not cost the components
 * their fast-refresh state while editing.
 */

import { formatFileSize } from '@/utils/task';

/** One column width for every action, so remove buttons and Add link share a right edge. */
export const ROWS = 'grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-2';
export const TERMS = 'grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 gap-y-2';
export const FIELD =
  'w-full rounded-md border border-border bg-clay-card px-2.5 py-1.5 text-[13px] text-ink shadow-card-sm outline-none focus:border-primary disabled:text-muted';

/** Mirrors the backend rule: a task under review keeps the shape the reviewer saw. */
export const LOCKED_NOTE = 'A task in review or done can no longer be edited.';

/** A file chosen in the browser and waiting for the next Save to upload it. */
export interface StagedFile {
  /** Local row identity; the file itself has no id until the server stores it. */
  id: string;
  file: File;
  name: string;
  size: string;
}

/** Wrap the files from a file input as staged rows. */
export function stageFiles(files: FileList | File[]): StagedFile[] {
  return Array.from(files).map((file) => ({
    id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
    file,
    name: file.name,
    size: formatFileSize(file.size),
  }));
}

/** Which kind of attachment an editor is currently offering: a link, or a file. */
export type AttachmentMode = 'link' | 'file';

export function isWebLink(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

import type { Task, TaskStatus, Tone } from '@/types';
import { diffDays, today } from '@/utils/date';

export const TASK_STATUSES: TaskStatus[] = [
  'pending-accept',
  'to-do',
  'on-going',
  'in-review',
  'rework-requested',
  'done',
];

export const KANBAN_STATUSES = TASK_STATUSES.filter((status) => status !== 'rework-requested');

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  "pending-accept": 'Pending',
  "to-do": 'To Do',
  "on-going": 'On Going',
  "in-review": 'In Review',
  'rework-requested': 'Rework requested',
  done: 'Done',
};

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  "pending-accept": 'amber',
  "to-do": 'ghost',
  "on-going": 'klein',
  "in-review": 'amber',
  'rework-requested': 'amber',
  done: 'green',
};

/**
 * How far off a deadline is, in the words every task surface uses.
 *
 * One wording for the whole app: the board detail and the notification view each used to
 * carry their own copy, and they disagreed ("Due today" against "Today") on the same task.
 * A done task reports completion instead of a date, so a finished task never reads overdue.
 */
export function relativeDue(dueDate: string | null | undefined, status?: TaskStatus | null): string {
  if (status === 'done') return 'Completed';
  if (!dueDate) return '';
  const days = diffDays(today(), dueDate);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/** True when a task is due within a day and not finished, so a surface can mark it. */
export function isDueUrgent(dueDate: string | null | undefined, status?: TaskStatus | null): boolean {
  if (!dueDate || status === 'done') return false;
  return diffDays(today(), dueDate) <= 1;
}

/**
 * A task concerns a member when it is assigned to them, or when it is the parent or the rework
 * child of one of their tasks.
 */
export function isRelatedToMember(task: Task, allTasks: Task[], memberId: number): boolean {
  if (task.assigneeId === memberId) return true;
  return allTasks.some((related) =>
    related.projectId === task.projectId && !related.isPersonal &&
    related.assigneeId === memberId &&
    (related.id === task.parentId || related.id === task.childId || related.parentId === task.id),
  );
}

export function countByStatus(tasks: Task[]): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    "pending-accept": 0,
    "to-do": 0,
    "on-going": 0,
    "in-review": 0,
    'rework-requested': 0,
    done: 0,
  };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}

/**
 * A file's size in the shortest unit that still reads precisely, for the rows that list a
 * file waiting to be uploaded. Shared so a task's creation modal and a candidate's edit
 * panel label the same file identically.
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Extract a readable filename for S3/Backblaze/file attachment URLs (stripping query params
 * and the UUID prefix added during upload), while leaving regular web links untouched.
 */
export function formatResourceLabel(url: string): { label: string; isFile: boolean } {
  // Until the resources request resolves, a task can carry the raw upload key.
  const upload = /^tasks\/[0-9a-f]{32}_(.+)$/i.exec(url);
  if (upload) return { label: upload[1], isFile: true };
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const rawSegment = segments[segments.length - 1] ?? '';
    let decoded = rawSegment;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      // Keep rawSegment if percent-encoding is malformed.
    }
    const isPresignedS3 =
      parsed.searchParams.has('X-Amz-Signature') || parsed.searchParams.has('X-Amz-Algorithm');
    const isStorageHost =
      /(^|\.)(backblazeb2\.com|amazonaws\.com|r2\.cloudflarestorage\.com|storage\.googleapis\.com)$/i.test(
        parsed.hostname,
      ) || /^s3[.-]/i.test(parsed.hostname);
    const hasFileExt =
      /\.[a-z0-9]{1,8}$/i.test(decoded) && !/\.(html?|php|aspx?)$/i.test(decoded);

    if (decoded && (isPresignedS3 || isStorageHost || hasFileExt)) {
      const cleanName = decoded
        .replace(/^[0-9a-f]{32}_/i, '')
        .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i, '');
      return { label: cleanName || decoded, isFile: true };
    }
  } catch {
    // Fall back to raw string for non-URL values.
  }
  return { label: url, isFile: false };
}

export const TASK_SPOTLIGHT_PARAM = 'spotlight';
export const TASK_SPOTLIGHT_SOURCE_PARAM = 'spotlightFrom';

/** Where the person was when they asked to see these tasks on the board. */
export type TaskSpotlightSource = 'reminders' | 'calendar';

const TASK_SPOTLIGHT_SOURCES: TaskSpotlightSource[] = ['reminders', 'calendar'];

/**
 * Link to the task board with a set of tasks marked for a few seconds on arrival, so someone
 * coming from a reminder or a calendar day can see where those tasks sit.
 */
export function taskBoardSpotlightHref(
  taskIds: readonly number[],
  source: TaskSpotlightSource,
): string {
  const ids = uniquePositive(taskIds);
  if (ids.length === 0) return '/tasks';
  const params = new URLSearchParams({
    [TASK_SPOTLIGHT_PARAM]: ids.join(','),
    [TASK_SPOTLIGHT_SOURCE_PARAM]: source,
  });
  return `/tasks?${params.toString()}`;
}

/** Read `?spotlight=4,9` into task ids, dropping anything that is not one. */
export function parseTaskSpotlightIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  return uniquePositive(raw.split(',').map((part) => Number(part.trim())));
}

export function parseTaskSpotlightSource(raw: string | null | undefined): TaskSpotlightSource {
  return TASK_SPOTLIGHT_SOURCES.find((source) => source === raw) ?? 'reminders';
}

function uniquePositive(values: readonly number[]): number[] {
  return [...new Set(values.filter((value) => Number.isSafeInteger(value) && value > 0))];
}

import type { Task, TaskStatus, Tone } from '@/types';

export const TASK_STATUSES: TaskStatus[] = [
  'pending-accept',
  'to-do',
  'on-going',
  'in-review',
  'done',
];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  "pending-accept": 'Pending',
  "to-do": 'To do',
  "on-going": 'In progress',
  "in-review": 'In review',
  done: 'Done',
};

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  "pending-accept": 'amber',
  "to-do": 'ghost',
  "on-going": 'klein',
  "in-review": 'amber',
  done: 'green',
};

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
    done: 0,
  };
  for (const task of tasks) counts[task.status] += 1;
  return counts;
}

/**
 * Extract a readable filename for S3/Backblaze/file attachment URLs (stripping query params
 * and the UUID prefix added during upload), while leaving regular web links untouched.
 */
export function formatResourceLabel(url: string): { label: string; isFile: boolean } {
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

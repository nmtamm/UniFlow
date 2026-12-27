import type { ProjectId, Role, Task, TaskStatus } from '@/types';
import type { LinkRow } from './editPanelParts';
import { parseDate, today } from '@/utils/date';
import { DEFAULT_FILTERS, type BoardFilters, type GroupBy } from '@/stores/taskBoardStore';

export { DEFAULT_FILTERS, type BoardFilters, type GroupBy };

export interface BoardViewer {
  memberId: number;
  roles: ReadonlyMap<ProjectId, Role>;
}

export function filterBoardTasks(
  tasks: Task[],
  viewer: BoardViewer,
  filters: BoardFilters,
): Task[] {
  return tasks.filter((task) => {
    if (!viewer.roles.has(task.projectId)) return false;
    if (task.isPersonal && task.assigneeId !== viewer.memberId) return false;
    if (typeof filters.assigneeId === 'number' && task.assigneeId !== filters.assigneeId)
      return false;
    if (filters.status !== 'ALL' && task.status !== filters.status) return false;
    if (filters.sprint === 'NONE') return task.sprint_id == null && !task.sprint;
    return filters.sprint === 'ALL' || String(task.sprint_id) === filters.sprint;
  });
}

export function openChildOf(task: Task, tasks: Task[]): Task | undefined {
  return tasks.find(
    (child) =>
      child.projectId === task.projectId &&
      (child.parentId === task.id || child.id === task.childId) &&
      child.status !== 'done',
  );
}

export function canRequestRework(task: Task, viewer: BoardViewer, tasks: Task[]): boolean {
  return (
    viewer.roles.get(task.projectId) === 'manager' &&
    !task.isPersonal &&
    task.status === 'in-review' &&
    !openChildOf(task, tasks)
  );
}

export type TaskDropTarget = 'to-do' | 'on-going' | 'in-review' | 'done';

const nextStatus: Partial<Record<TaskStatus, TaskDropTarget>> = {
  'pending-accept': 'to-do',
  'to-do': 'on-going',
  'on-going': 'in-review',
  'in-review': 'done',
};

export function canDeleteTask(task: Task, viewer: BoardViewer): boolean {
  const role = viewer.roles.get(task.projectId);
  if (!role) return false;
  if (task.isPersonal) {
    return task.assigneeId === viewer.memberId;
  }
  return role === 'manager' && task.status === 'pending-accept';
}

/**
 * A task the manager is reviewing, or has already signed off, keeps the shape the
 * decision was made on. Mirrors EDIT_LOCKED_STATUSES in the backend service.
 */
const EDIT_LOCKED: TaskStatus[] = ['in-review', 'done'];

/**
 * Sprint and purpose are the manager's call for project tasks, and the owner's call for
 * personal tasks — in both cases until the task reaches review.
 */
export function canEditTaskMetadata(task: Task, viewer: BoardViewer): boolean {
  const role = viewer.roles.get(task.projectId);
  if (!role || EDIT_LOCKED.includes(task.status)) return false;
  if (task.isPersonal) return task.assigneeId === viewer.memberId;
  return role === 'manager';
}

/** Title, description, and deadline are editable by the owner of a personal task before review. */
export function canEditTaskDetails(task: Task, viewer: BoardViewer): boolean {
  const role = viewer.roles.get(task.projectId);
  if (!role || !task.isPersonal || EDIT_LOCKED.includes(task.status)) return false;
  return task.assigneeId === viewer.memberId;
}

/** Resources belong to the work, so the assignee may change them as well. */
export function canEditTaskResources(task: Task, viewer: BoardViewer): boolean {
  const role = viewer.roles.get(task.projectId);
  if (!role || EDIT_LOCKED.includes(task.status)) return false;
  if (task.isPersonal) return task.assigneeId === viewer.memberId;
  return role === 'manager' || task.assigneeId === viewer.memberId;
}

/** What one viewer may do to one task's editable half, and what the section is called. */
export interface TaskEditAccess {
  /** Title, description, and deadline (personal task owner only). */
  canEditDetails: boolean;
  /** Sprint and purpose. */
  canPlan: boolean;
  /** Links and files. */
  canEditLinks: boolean;
  canEdit: boolean;
  /** Would be able to edit if the task were not frozen — so worth telling that it is. */
  wouldEdit: boolean;
  locked: boolean;
  heading: string;
}

/**
 * The one answer the panel, the footer and the draft hook all read.
 *
 * These rules were spelled out three times inside one component, which is how the heading
 * and the Edit button could disagree about whether there was a plan to edit. Collected here,
 * they are also testable without rendering a dialog.
 *
 * `enabled` is passed in rather than read here, so this module stays free of service imports.
 */
export function taskEditAccess(
  task: Task,
  viewer: BoardViewer,
  { enabled, managerOfProject }: { enabled: boolean; managerOfProject: boolean },
): TaskEditAccess {
  const canEditDetails = enabled && canEditTaskDetails(task, viewer);
  const canPlan = enabled && canEditTaskMetadata(task, viewer);
  const canEditLinks = enabled && canEditTaskResources(task, viewer);
  const canEdit = canEditDetails || canPlan || canEditLinks;
  // Only tell someone the task is frozen when they would otherwise have been able to edit it.
  const wouldEdit = task.isPersonal
    ? task.assigneeId === viewer.memberId
    : managerOfProject || task.assigneeId === viewer.memberId;
  const locked = enabled && wouldEdit && EDIT_LOCKED.includes(task.status);
  return {
    canEditDetails,
    canPlan,
    canEditLinks,
    canEdit,
    wouldEdit,
    locked,
    /*
     * Named for everything the section governs, not only for what is rendered right now, so
     * the name does not change under the reader when they click Edit. Purpose and sprint are
     * read in the modal's fact grid and changed in the section; the attachments — links and
     * files alike — are both read and changed there. It drops back to "Attachments" when
     * the viewer may only edit attachments and never reaches the plan fields.
     */
    heading: canPlan ? 'Plan and attachments' : 'Attachments',
  };
}

/**
 * Whether the editable section is worth rendering at all.
 *
 * Separate from `taskEditAccess` because it needs the link count, and the link list is only
 * known once `canEditLinks` has decided whether to read the resources endpoint — so the two
 * answers cannot come from one call.
 */
export function taskEditSectionHidden(
  task: Task,
  access: TaskEditAccess,
  readOnlyLinkCount: number,
): boolean {
  return !access.canEdit && !access.locked && readOnlyLinkCount === 0 && task.isPersonal;
}

export function canMoveTask(task: Task, target: TaskStatus, viewer: BoardViewer, tasks: Task[]) {
  const role = viewer.roles.get(task.projectId);
  const isOwner = task.assigneeId === viewer.memberId;
  if (!role || nextStatus[task.status] !== target) return false;

  // Personal tasks can only be transitioned by their owner
  if (task.isPersonal) {
    return isOwner;
  }

  // Pending tasks can only be accepted by their assigned member
  if (task.status === 'pending-accept' && target === 'to-do') {
    return isOwner;
  }

  // Only the assigned member can start the task (to-do -> on-going) or send it to review (on-going -> in-review).
  // Project managers cannot move tasks assigned to others during these stages.
  if (target === 'on-going' || target === 'in-review') {
    return isOwner;
  }

  // Only managers can approve a completed project task to 'done' (provided no open rework child)
  if (target === 'done') {
    return role === 'manager' && !openChildOf(task, tasks);
  }

  return false;
}

export function getTaskDropTarget(task: Task, viewer: BoardViewer, tasks: Task[]) {
  const target = nextStatus[task.status];
  if (
    !target ||
    (target === 'done' && !task.isPersonal && viewer.roles.get(task.projectId) !== 'manager')
  ) {
    return undefined;
  }
  return canMoveTask(task, target, viewer, tasks) ? target : undefined;
}

export interface TaskGroup {
  id: string;
  name: string;
  tasks: Task[];
}

export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  purposes: string[],
  sprints: { id: number; label: string }[] = [],
): TaskGroup[] {
  if (groupBy === 'none') return [{ id: 'all', name: 'All tasks', tasks }];
  if (groupBy === 'sprint') {
    const groups = new Map<number | null, TaskGroup>(
      sprints.map(({ id, label }) => [id, { id: String(id), name: label, tasks: [] }]),
    );
    groups.set(null, { id: 'unsprinted', name: 'Unsprinted', tasks: [] });
    for (const task of tasks) {
      const sprintId = task.sprint_id ?? null;
      let group = groups.get(sprintId);
      if (!group) {
        group = { id: String(sprintId), name: task.sprint || `Sprint ${sprintId}`, tasks: [] };
        groups.set(sprintId, group);
      }
      group.tasks.push(task);
    }
    return [...groups.values()];
  }
  const names = new Set([...purposes, ...tasks.map((task) => task.purpose || 'No purpose')]);
  return [...names].map((name) => ({
    id: name,
    name,
    tasks: tasks.filter((task) => (task.purpose || 'No purpose') === name),
  }));
}

/** The short date the board's cards use, so every task screen reads alike. */
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

/** "Dec 2" for a date or datetime; empty when there is no usable date. */
export function day(value: string | number | null | undefined): string {
  if (!value) return '';
  const parsed = parseDate(String(value).slice(0, 10));
  return Number.isNaN(parsed.getTime()) ? '' : shortDate.format(parsed);
}

/** "3 tasks" / "1 task" / "Empty" for a destination's current load. */
export function benchLoad(count: number): string {
  return count ? `${count} ${count === 1 ? 'task' : 'tasks'}` : 'Empty';
}

/** True when `now` falls inside the window, so the board can mark the live sprint. */
export function isCurrentWindow(
  start: string | number | null | undefined,
  end: string | number | null | undefined,
  now: string = today(),
): boolean {
  if (!start || !end) return false;
  const from = String(start).slice(0, 10);
  const to = String(end).slice(0, 10);
  return from <= now && now <= to;
}

/**
 * Whether a task has an evaluation section at all.
 *
 * A finished task keeps the section even with no review text: the dialog's fields do not
 * come and go with the status, and "no review was recorded" is an answer, where an empty
 * column is just a gap.
 */
export function hasEvaluation(task: Task): boolean {
  return (
    task.status === 'in-review' || task.status === 'rework-requested' || task.status === 'done'
  );
}

/**
 * The link rows an open editor shows: the task's saved links first, then the ones typed into
 * this draft and not sent yet.
 *
 * A staged add drops out the moment `saved` carries the same URL, and that guard is the
 * whole point of the function. Saving invalidates the resources query and waits for the
 * refetch *before* the panel leaves edit mode, so there is one render in which the server's
 * copy of a just-saved link and the draft's own copy of it are both in hand; without the
 * filter the link is drawn twice until the draft clears a moment later. It also covers a
 * save that failed halfway, where the adds that did land stay in the draft until the retry.
 */
export function editLinkRows(
  saved: readonly { id: number; link: string }[],
  adds: readonly string[],
  removals: readonly number[],
): LinkRow[] {
  return [
    ...saved.map((row) => ({
      key: `saved-${row.id}`,
      link: row.link,
      marked: removals.includes(row.id),
      id: row.id,
    })),
    ...adds
      .filter((link) => !saved.some((row) => row.link === link))
      .map((link) => ({ key: `new-${link}`, link, staged: true })),
  ];
}

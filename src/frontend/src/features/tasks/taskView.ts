import type { ExtractedTask, ManagedTask, Task, TaskStatus } from '@/types';

/**
 * The one shape the task modal reads.
 *
 * A task reaches the screen as three different objects: a board row, the fuller record the
 * detail endpoint returns, and a staged extraction candidate that has no board status yet.
 * They used to be rendered by three different components, which is why the same task looked
 * different depending on where it was opened and why a candidate's attachments were simply
 * absent. Normalising first means the modal has one set of fields to lay out, and a new task
 * source only has to produce this.
 *
 * `status` is null for a candidate on purpose: it has not entered the status vocabulary yet,
 * and treating "no status" as `pending-accept` is what made the two look interchangeable
 * when their permissions are not.
 */
export interface TaskView {
  kind: 'board' | 'extracted';
  id: number;
  projectId: number;
  title: string;
  description: string;
  assigneeId: number | null;
  status: TaskStatus | null;
  dueDate: string | null;
  purposeId: number | null;
  sprintId: number | null;
  purpose: string | null;
  sprint: string | null;
  isPersonal: boolean;
  parentId: number | null;
  childId: number | null;
  resources: string[];
  review: string | null;
  /** A board task's assignee has accepted it; always false for a candidate. */
  memberReady: boolean;
}

/** A board task, as the board itself carries it. */
export function viewFromTask(task: Task): TaskView {
  return {
    kind: 'board',
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    status: task.status,
    dueDate: task.dueDate || null,
    purposeId: task.purpose_id ?? null,
    sprintId: task.sprint_id ?? null,
    purpose: task.purpose,
    sprint: task.sprint,
    isPersonal: task.isPersonal,
    parentId: task.parentId ?? null,
    childId: task.childId ?? null,
    resources: task.resources ?? [],
    review: task.review ?? null,
    memberReady: task.status !== 'pending-accept',
  };
}

/**
 * A board task as the detail endpoint returns it, which is the fuller record: the board row
 * has no review text and can lag behind on purpose and sprint.
 *
 * `purposes` and `sprints` turn the stored ids into names. The caller passes the project's
 * lists rather than the names off the board row, because the ids and the labels have to come
 * from the same place — reading an id here and a label from the board is how an edit select
 * ended up showing the wrong option.
 */
export function viewFromManagedTask(
  task: ManagedTask,
  names: {
    purposes: readonly { id: number; description: string }[];
    sprints: readonly { id: number; name: string }[];
  },
  fallback?: Task,
): TaskView {
  return {
    kind: 'board',
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    status: task.status ?? fallback?.status ?? 'pending-accept',
    dueDate: task.dueDate ?? null,
    purposeId: task.purpose_id ?? null,
    sprintId: task.sprint_id ?? null,
    purpose:
      names.purposes.find(({ id }) => id === task.purpose_id)?.description ??
      fallback?.purpose ??
      null,
    sprint: names.sprints.find(({ id }) => id === task.sprint_id)?.name ?? fallback?.sprint ?? null,
    isPersonal: task.isPersonal ?? fallback?.isPersonal ?? false,
    parentId: task.parentId ?? null,
    childId: fallback?.childId ?? null,
    resources: task.resources ?? [],
    review: task.review ?? fallback?.review ?? null,
    memberReady: task.memberReady,
  };
}

/** A staged extraction candidate: no board status, no review, no feedback thread yet. */
export function viewFromExtractedTask(
  task: ExtractedTask,
  names: {
    purposes: readonly { id: number; description: string }[];
    sprints: readonly { id: number; name: string }[];
  },
): TaskView {
  return {
    kind: 'extracted',
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    status: null,
    dueDate: task.dueDate,
    purposeId: task.purpose_id,
    sprintId: task.sprint_id,
    purpose: names.purposes.find(({ id }) => id === task.purpose_id)?.description ?? null,
    sprint: names.sprints.find(({ id }) => id === task.sprint_id)?.name ?? null,
    isPersonal: false,
    parentId: task.parentRef ?? null,
    childId: null,
    resources: task.resources ?? [],
    review: null,
    memberReady: false,
  };
}

/**
 * The `Task` shape the board's own actions still need (move, delete, rework).
 *
 * Those take a `Task`, so a modal opened on the detail record has to hand one back. Only
 * board tasks can do this; a candidate is not a task yet.
 */
export function taskFromView(view: TaskView, fallback?: Task): Task {
  return {
    ...fallback,
    id: view.id,
    title: view.title,
    projectId: view.projectId,
    description: view.description,
    assigneeId: view.assigneeId,
    status: view.status ?? 'pending-accept',
    dueDate: view.dueDate ?? '',
    purpose: view.purpose,
    sprint: view.sprint,
    isPersonal: view.isPersonal,
    parentId: view.parentId,
    childId: view.childId,
    resources: view.resources,
    review: view.review,
    sprint_id: view.sprintId,
    purpose_id: view.purposeId,
    assignedDate: fallback?.assignedDate ?? null,
  };
}

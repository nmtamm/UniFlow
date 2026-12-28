import { Modal } from '@/components/modals';
import { Button, EmptyState, Icon } from '@/components/ui';
import { isManagerRole, useProjectRoles, useTaskDetail } from '@/features/notifications';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { TaskDetail } from '@/services/api';
import type { Task } from '@/types';
import { TaskEditModal } from './TaskEditModal';
import { TaskEditPanel } from './TaskEditPanel';
import { TaskEvaluation } from './TaskEvaluation';
import { TaskFeedbackSection } from './TaskFeedbackSection';
import { TaskModalFrame, TASK_MODAL_WIDTH } from './TaskModalFrame';
import { canDeleteTask, canMoveTask, getTaskDropTarget, hasEvaluation, type BoardViewer, type TaskDropTarget } from './logic';
import { taskFromView, viewFromManagedTask, viewFromTask, type TaskView } from './taskView';
import type { BoardProject } from './useBoard';
import { useTaskEditDraft } from './useTaskEditDraft';

const COMPACT_TASK_MODAL_WIDTH = 620;

/**
 * One task on one surface, whatever its status and wherever it was opened from.
 *
 * A board card, a `pending-accept` task and a notification link used to open three different
 * dialogs of three different widths, showing three different subsets of the same task. They
 * now all open this: the facts in the same places, the feedback thread in the same column,
 * and only the actions changing with what the task's status and the viewer's role allow.
 *
 * The board row is shown immediately and the detail endpoint fills in what the row cannot
 * carry — review text, the current purpose and sprint ids, the resource list — so opening a
 * task never shows an empty dialog while a request is in flight.
 */
export function TaskModal({
  task: boardTask,
  taskId,
  projectId,
  allTasks,
  project,
  viewer,
  onComplete,
  onMove,
  busy,
  open,
  focusFeedbackId,
  onRework,
  onDelete,
  onClose,
}: {
  /** The board row, when the task is on the board the viewer is looking at. */
  task?: Task;
  /** Needed when there is no board row yet: a task opened straight from a notification. */
  taskId: number;
  projectId: number;
  allTasks: Task[];
  project?: BoardProject;
  viewer: BoardViewer;
  onComplete?: (review?: string) => Promise<void>;
  onMove?: (task: Task, target: TaskDropTarget) => void;
  busy: boolean;
  open: boolean;
  focusFeedbackId?: number | null;
  onRework: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onClose: () => void;
}) {
  const session = useSession();
  const memberId = session?.session?.member.id ?? viewer.memberId;
  const { data, isLoading, isError, error } = useTaskDetail(taskId, projectId);
  const detailProjectId = data?.task.projectId ?? projectId;
  const purposes = useScopePurposes(detailProjectId);
  const sprints = useScopeSprints(detailProjectId);
  const { data: role, isSuccess: hasProjectRole } = useProjectRoles(memberId, detailProjectId);
  const isManager = project ? project.role === 'manager' : isManagerRole(role);
  // A task reached from a notification may belong to a project the board is not scoped to,
  // and then there is no BoardProject to read the name from. Name it anyway, rather than
  // fall back to "Project 2".
  const { projects } = useProjectScope(memberId);
  const projectName =
    project?.project.name ?? projects.find(({ id }) => id === detailProjectId)?.name;

  // The row the board already has, so the dialog is never blank; the detail record replaces
  // it the moment it lands.
  const view: TaskView | null = data
    ? viewFromManagedTask(data.task, { purposes, sprints }, boardTask)
    : boardTask
      ? viewFromTask(boardTask)
      : null;

  const boardParent = view?.parentId == null
    ? undefined
    : allTasks.find((task) => task.id === view.parentId && task.projectId === view.projectId);
  // Notifications may open tasks outside the board scope. A zero id disables the query.
  const { data: parentDetail } = useTaskDetail(
    open && !boardParent ? view?.parentId ?? 0 : 0,
    detailProjectId,
  );
  const parentTask = boardParent ?? (parentDetail
    ? taskFromView(viewFromManagedTask(parentDetail.task, { purposes, sprints }))
    : undefined);

  // Feedback goes to project managers. Task records only identify the assignee.
  const assigneeId = view?.assigneeId ?? null;
  const isProjectTask = Boolean(view && !view.isPersonal);
  const isOwnTask = assigneeId === memberId;
  const checkingAssigneeRole = isProjectTask && assigneeId !== null && !isOwnTask;
  const {
    data: assigneeRole,
    isSuccess: hasAssigneeRole,
    isPending: isAssigneeRolePending,
  } = useProjectRoles(assigneeId ?? memberId, detailProjectId, checkingAssigneeRole);
  const isManagerAssignee =
    assigneeId !== null && (isOwnTask ? isManager : isManagerRole(assigneeRole));
  const assigneeRoleKnown = isOwnTask ? Boolean(project) || hasProjectRole : hasAssigneeRole;
  const showFeedback =
    isProjectTask &&
    view?.status !== 'done' &&
    !isManagerAssignee &&
    (assigneeId === null || assigneeRoleKnown);
  const feedbackPending =
    isProjectTask &&
    view?.status !== 'done' &&
    !isManagerAssignee &&
    !isError &&
    (!data || (checkingAssigneeRole && !hasAssigneeRole && isAssigneeRolePending));

  if (!view) {
    return (
      <TaskModalShellFallback open={open} onClose={onClose}>
        {isLoading ? (
          <div className="text-muted">Loading…</div>
        ) : (
          <EmptyState title="Task not found">
            {error?.message ?? 'This task no longer exists.'}
          </EmptyState>
        )}
      </TaskModalShellFallback>
    );
  }

  // A personal task is only ever the owner's business, whoever holds the link.
  if (data?.task.isPersonal && data.task.assigneeId !== memberId) {
    return (
      <TaskModalShellFallback open={open} onClose={onClose}>
        <EmptyState title="Task not found">This task no longer exists.</EmptyState>
      </TaskModalShellFallback>
    );
  }

  return (
    <TaskModalDetail
      view={view}
      parentTask={parentTask}
      boardTask={boardTask}
      data={data}
      isError={isError}
      memberId={memberId}
      isManager={isManager}
      showFeedback={showFeedback}
      feedbackPending={feedbackPending}
      preferCompact={view.isPersonal || isManagerAssignee}
      projectName={projectName}
      allTasks={allTasks}
      project={project}
      viewer={viewer}
      onComplete={onComplete}
      onMove={onMove}
      busy={busy}
      open={open}
      focusFeedbackId={focusFeedbackId}
      onRework={onRework}
      onDelete={onDelete}
      onClose={onClose}
    />
  );
}

/**
 * The dialog, once the task is known.
 *
 * Split from the gate above because the edit draft is a hook and the gate returns early for
 * a task that has not loaded or that the viewer may not see — so the hook could not be called
 * there. Everything this takes, the gate has already resolved.
 */
function TaskModalDetail({
  view,
  parentTask,
  boardTask,
  data,
  isError,
  memberId,
  isManager,
  showFeedback,
  feedbackPending,
  preferCompact,
  projectName,
  allTasks,
  project,
  viewer,
  onComplete,
  onMove,
  busy,
  open,
  focusFeedbackId,
  onRework,
  onDelete,
  onClose,
}: {
  view: TaskView;
  parentTask?: Task;
  boardTask?: Task;
  data?: TaskDetail;
  isError: boolean;
  memberId: number;
  isManager: boolean;
  showFeedback: boolean;
  feedbackPending: boolean;
  preferCompact: boolean;
  projectName?: string;
  allTasks: Task[];
  project?: BoardProject;
  viewer: BoardViewer;
  onComplete?: (review?: string) => Promise<void>;
  onMove?: (task: Task, target: TaskDropTarget) => void;
  busy: boolean;
  open: boolean;
  focusFeedbackId?: number | null;
  onRework: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onClose: () => void;
}) {
  const task = taskFromView(view, boardTask);
  const edit = useTaskEditDraft(task, viewer, memberId, project);
  const canDelete = Boolean(onDelete) && canDeleteTask(task, viewer);
  const evaluation = hasEvaluation(task);
  const compact = preferCompact && !evaluation;
  const isAssignee = task.assigneeId === memberId;
  const nextTarget = getTaskDropTarget(task, viewer, allTasks);
  const advanceTarget =
    onMove && nextTarget && nextTarget !== 'done' && canMoveTask(task, nextTarget, viewer, allTasks)
      ? nextTarget
      : undefined;
  const advanceMeta:
    | { label: string; icon: 'check' | 'arrowRight' }
    | undefined =
    advanceTarget === 'to-do'
      ? { label: 'Accept task', icon: 'check' }
      : advanceTarget === 'on-going'
        ? { label: 'Start task', icon: 'arrowRight' }
        : advanceTarget === 'in-review'
          ? { label: 'Send to review', icon: 'arrowRight' }
          : undefined;

  if (open && edit.editing && project) {
    return <TaskEditModal task={task} project={project} edit={edit} />;
  }

  return (
    <TaskModalFrame
      view={view}
      parentTask={parentTask}
      projectName={projectName}
      width={compact ? COMPACT_TASK_MODAL_WIDTH : TASK_MODAL_WIDTH}
      singleColumn={compact}
      open={open}
      onClose={onClose}
      note={
        task.status === 'pending-accept' && view.memberReady
          ? { label: 'Accepted', tone: 'green' }
          : undefined
      }
      plan={project && <TaskEditPanel edit={edit} />}
      aside={
        (evaluation || showFeedback || feedbackPending || isError) && (
          <>
            {evaluation && (
              <TaskEvaluation
                task={task}
                allTasks={allTasks}
                viewer={viewer}
                onComplete={onComplete}
                busy={busy}
                isManager={isManager}
                onRework={onRework}
              />
            )}
            {showFeedback && data ? (
              <TaskFeedbackSection
                key={`${task.id}-${task.status}`}
                task={data.task}
                feedback={data.feedback}
                unavailable={data.feedbackUnavailable}
                isManager={isManager}
                user_id={memberId}
                focusFeedbackId={focusFeedbackId ?? null}
                // A task in review leads with the decision, so the thread starts folded — but
                // not when a notification pointed at one particular feedback, which is the
                // whole reason the person is here.
                defaultCollapsed={task.status === 'in-review' && !focusFeedbackId}
                onClose={onClose}
              />
            ) : (
              feedbackPending && (
                <div
                  className={`manage-section${task.status === 'in-review' && !focusFeedbackId ? ' is-collapsed' : ''}`}
                  aria-busy="true"
                >
                  <div className="flex w-full items-center justify-between text-left text-ink">
                    <h3 className="m-0">Feedback</h3>
                    <Icon
                      name={
                        task.status === 'in-review' && !focusFeedbackId
                          ? 'chevronDown'
                          : 'chevronUp'
                      }
                      size={16}
                    />
                  </div>
                  {!(task.status === 'in-review' && !focusFeedbackId) && (
                    <div className="mt-2.5">
                      <p role="status" className="feedback-empty">
                        Loading feedback…
                      </p>
                    </div>
                  )}
                </div>
              )
            )}
            {isError && (
              <p role="status" className="text-muted">
                Could not load the latest task details and feedback.
              </p>
            )}
          </>
        )
      }
      footer={
        canDelete || edit.canEdit || advanceMeta ? (
          <>
            {canDelete ? (
              <Button
                variant="red"
                size="sm"
                icon="trash"
                disabled={busy}
                onClick={() => onDelete?.(task)}
              >
                Delete task
              </Button>
            ) : isAssignee ? (
              <span className="left-note">
                <Icon name="user" size={13} />
                You are the assignee of this task
              </span>
            ) : (
              // The footer spaces its children apart, so with nothing in the left slot the
              // actions would slide across into it.
              <span />
            )}
            <div className="footer-actions">
              {edit.canEdit && (
                <Button size="sm" icon="edit" disabled={busy} onClick={edit.startEditing}>
                  Edit
                </Button>
              )}
              {advanceMeta && advanceTarget && (
                <Button
                  size="sm"
                  icon={advanceMeta.icon}
                  disabled={busy}
                  className="task-advance-btn"
                  onClick={() => onMove?.(task, advanceTarget)}
                >
                  {advanceMeta.label}
                </Button>
              )}
            </div>
          </>
        ) : undefined
      }
    />
  );
}

/**
 * The dialog for the two states that have no task to lay out.
 *
 * It keeps the modal's width and chrome so the dialog does not resize under the person
 * between "loading" and the task appearing, but it lays out no fields: a grid of empty
 * facts reads as a task with no data rather than as no task.
 */
function TaskModalShellFallback({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      icon="fileText"
      maxWidth={TASK_MODAL_WIDTH}
      title="Task details"
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      {children}
    </Modal>
  );
}

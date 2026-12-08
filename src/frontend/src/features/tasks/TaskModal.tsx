import { Modal } from '@/components/modals';
import { Button, EmptyState } from '@/components/ui';
import { isManagerRole, useProjectRoles, useTaskDetail } from '@/features/notifications';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { TaskEditPanel } from './TaskEditPanel';
import { TaskEvaluation } from './TaskEvaluation';
import { TaskFeedbackSection } from './TaskFeedbackSection';
import { TaskModalFrame, TASK_MODAL_WIDTH } from './TaskModalFrame';
import { TaskStatusActions } from './TaskStatusActions';
import { canDeleteTask, evaluationOwnsMove, hasEvaluation, type BoardViewer } from './logic';
import { taskFromView, viewFromManagedTask, viewFromTask, type TaskView } from './taskView';
import type { BoardProject, MoveTask } from './useBoard';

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
  move,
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
  move: MoveTask;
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
  const { data: role } = useProjectRoles(memberId, detailProjectId);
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

  const task = taskFromView(view, boardTask);
  const canDelete = Boolean(onDelete) && canDeleteTask(task, viewer);
  const evaluation = hasEvaluation(task);
  const footerOwnsMove = !evaluationOwnsMove(task, viewer, allTasks, isManager);

  return (
    <TaskModalFrame
      view={view}
      projectName={projectName}
      open={open}
      onClose={onClose}
      note={
        task.status === 'pending-accept'
          ? view.memberReady
            ? { label: 'Accepted', tone: 'green' }
            : { label: 'Waiting for the assignee', tone: 'amber' }
          : undefined
      }
      plan={
        project && <TaskEditPanel task={task} project={project} viewer={viewer} userId={memberId} />
      }
      aside={
        <>
          {evaluation && (
            <TaskEvaluation
              task={task}
              allTasks={allTasks}
              viewer={viewer}
              move={move}
              busy={busy}
              isManager={isManager}
              onRework={onRework}
            />
          )}
          {data && task.status !== 'done' && (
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
          )}
          {isError && (
            <p role="status" className="text-muted">
              Could not load the latest task details and feedback.
            </p>
          )}
        </>
      }
      footer={
        // The dialog already closes from the header's X and from Escape, so the footer's
        // left slot goes to the one action with no other way in: deleting. It is far from
        // the moves that carry the task forward, on the right, because the footer spaces
        // its children apart — and it asks before it does anything.
        canDelete || footerOwnsMove ? (
          <>
            {/*
              The Close button this slot used to hold. The header's X and Escape still close
              the dialog, so nothing was lost by giving the slot to Delete task — kept here
              in case the footer should carry a Close of its own again.

              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
            */}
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
            ) : (
              // The footer spaces its children apart, so with nothing in the left slot the
              // status actions would slide across into it.
              <span />
            )}
            {footerOwnsMove && (
              <TaskStatusActions
                task={task}
                allTasks={allTasks}
                viewer={viewer}
                move={move}
                busy={busy}
                onRework={onRework}
              />
            )}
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

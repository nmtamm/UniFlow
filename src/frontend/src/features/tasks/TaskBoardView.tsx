import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Icon, LoadingState, Segmented, Select } from '@/components/ui';
import { Topbar } from '@/components/layout';
import { sprintManagementEnabled } from '@/services/api/tasks';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import type { Task, TaskStatus } from '@/types';
import { KANBAN_STATUSES, TASK_STATUS_LABEL, type TaskSpotlightSource } from '@/utils/task';
import { KanbanColumns } from './KanbanColumns';
import {
  canDeleteTask,
  canRequestRework,
  DEFAULT_FILTERS,
  filterBoardTasks,
  groupTasks,
  type GroupBy,
  type TaskDropTarget,
} from './logic';
import { NewSprintModal } from './SprintSetupModals';
import { useBoard, useBoardMoves, useDeleteBoardTask } from './useBoard';
import { NewTaskButton, TaskAssignmentButton } from './BoardActions';
import { NewTaskModal } from './NewTaskModal';
import { TaskModal } from './TaskModal';
import { StatusConfirmModal } from './StatusConfirmModal';
import { DeleteTaskConfirmModal } from './DeleteTaskConfirmModal';
import { useTaskSpotlight } from './useTaskSpotlight';
import './taskSpotlight.css';
import './taskFocus.css';
import './taskBoard.css';
import { useToast } from '@/hooks/useToast';

const GROUP_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'purpose', label: 'Purpose' },
  { value: 'sprint', label: 'Sprint' },
];

/** Why these cards are marked, said from where the person just came. */
const SPOTLIGHT_SOURCE_NOTE: Record<TaskSpotlightSource, string> = {
  reminders: 'from your reminders',
  calendar: 'you opened from the calendar',
};

type AssigneeSelection = number | 'PROJECT';

export function TaskBoardView() {
  const { member, scope, isAll, boardProjects, tasks, viewer, isLoading, hasError, retry } =
    useBoard();
  const { move, optimistic } = useBoardMoves(viewer, tasks);
  const deleteTaskMutation = useDeleteBoardTask(member.id);
  const [reworkTarget, setReworkTarget] = useState<Task>();
  const [showNewSprint, setShowNewSprint] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Task>();
  const showToast = useToast();
  const [pendingMove, setPendingMove] = useState<{
    task: Task;
    target: TaskDropTarget;
  }>();
  const reworkTask =
    reworkTarget &&
    (tasks.find(
      ({ id, projectId }) => id === reworkTarget.id && projectId === reworkTarget.projectId,
    ) ??
      reworkTarget);
  const deleteTask =
    deleteTarget &&
    (tasks.find(
      ({ id, projectId }) => id === deleteTarget.id && projectId === deleteTarget.projectId,
    ) ??
      deleteTarget);
  const deleteTaskProject =
    deleteTask && boardProjects.find(({ project }) => project.id === deleteTask.projectId);
  const pendingMoveTask =
    pendingMove &&
    (tasks.find(
      ({ id, projectId }) => id === pendingMove.task.id && projectId === pendingMove.task.projectId,
    ) ??
      pendingMove.task);
  const pendingMoveProject =
    pendingMoveTask &&
    boardProjects.find(({ project }) => project.id === pendingMoveTask.projectId);
  const completionTask = pendingMove?.target === 'done' ? pendingMoveTask : undefined;
  const requestMove = (task: Task, target: TaskDropTarget) => {
    setPendingMove({ task, target });
  };
  const confirmPendingMove = async () => {
    if (!pendingMove || !pendingMoveTask) return;
    const { target } = pendingMove;
    const keepOpenUntilSettled =
      selectedTask?.id === pendingMoveTask.id &&
      selectedTask.projectId === pendingMoveTask.projectId;
    if (!keepOpenUntilSettled) {
      setPendingMove(undefined);
      await move(pendingMoveTask, target);
      return;
    }
    try {
      await move(pendingMoveTask, target);
    } finally {
      setPendingMove(undefined);
    }
  };
  const openRework = (task: Task) => {
    if (!reworkTarget && !optimistic[task.id] && canRequestRework(task, viewer, tasks)) {
      setReworkTarget(task);
    }
  };
  const requestDelete = (task: Task) => {
    if (
      !deleteTarget &&
      !deleteTaskMutation.isPending &&
      !optimistic[task.id] &&
      canDeleteTask(task, viewer)
    ) {
      setDeleteTarget(task);
    }
  };
  const confirmDelete = async () => {
    if (!deleteTask) return;
    const target = deleteTask;
    try {
      await deleteTaskMutation.mutateAsync(target);
      setDeleteTarget(undefined);
      if (taskId === target.id && (!projectId || projectId === target.projectId)) {
        updateTaskParams();
      }
      showToast(
        target.isPersonal
          ? `Deleted personal task "${target.title}".`
          : `Deleted pending task "${target.title}".`,
        'success',
      );
    } catch {
      // Error toast handled by useDeleteBoardTask
    }
  };
  const managedProjects = boardProjects.filter(({ role }) => role === 'manager');
  const isManager = managedProjects.length > 0;
  const members = new Map(
    boardProjects.flatMap(({ members: projectMembers }) =>
      projectMembers.map((person) => [person.id, person] as const),
    ),
  );
  if (!members.has(member.id)) members.set(member.id, member);
  const sprints = new Map(
    boardProjects.flatMap(({ sprints: projectSprints }) =>
      projectSprints.map((sprint) => [sprint.id, sprint.name] as const),
    ),
  );
  const projectNames = new Map(boardProjects.map(({ project }) => [project.id, project.name]));
  const sprintProjects = new Map(
    boardProjects.flatMap(({ project, sprints: projectSprints }) =>
      projectSprints.map((sprint) => [sprint.id, project.name] as const),
    ),
  );
  for (const task of tasks) {
    if (task.sprint_id == null || sprints.has(task.sprint_id)) continue;
    sprints.set(task.sprint_id, task.sprint || `Sprint ${task.sprint_id}`);
    const projectName = projectNames.get(task.projectId);
    if (projectName) sprintProjects.set(task.sprint_id, projectName);
  }
  const sprintOptions = [...sprints]
    .sort(([, a], [, b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([id, name]) => ({
      id,
      label: [...sprints].some(([otherId, otherName]) => otherId !== id && otherName === name)
        ? isAll
          ? `${name} (${sprintProjects.get(id) ?? id})`
          : `${name} #${id}`
        : name,
    }));
  const savedFilters = useTaskBoardStore((state) => state.filters);
  const setFilters = useTaskBoardStore((state) => state.setFilters);
  const groupBy = useTaskBoardStore((state) => state.groupBy);
  const setGroupBy = useTaskBoardStore((state) => state.setGroupBy);
  const [showBoardControls, setShowBoardControls] = useState(false);
  const selectionContext = `${member.id}:${scope}:${isManager}`;
  const [assigneeSelection, setAssigneeSelection] = useState<{
    context: string;
    value: AssigneeSelection;
  }>();
  const savedAssignee =
    assigneeSelection?.context === selectionContext ? assigneeSelection.value : undefined;
  const assigneeFilter =
    savedAssignee === 'PROJECT' || (savedAssignee !== undefined && members.has(savedAssignee))
      ? savedAssignee
      : isManager
        ? 'PROJECT'
        : member.id;
  const sprintFilter =
    savedFilters.sprint === 'NONE' || sprints.has(Number(savedFilters.sprint))
      ? savedFilters.sprint
      : 'ALL';
  const filters = { ...savedFilters, assigneeId: assigneeFilter, sprint: sprintFilter };
  // Choosing one status opens it on its own instead of leaving four empty columns beside it.
  const focus = KANBAN_STATUSES.find((status) => status === filters.status);

  const spotlight = useTaskSpotlight(!isLoading);
  const [searchParams, setSearchParams] = useSearchParams();
  const taskId = Number(searchParams.get('taskId'));
  const projectId = Number(searchParams.get('projectId'));
  const feedbackId = Number(searchParams.get('feedback')) || null;
  const accessible = filterBoardTasks(tasks, viewer, DEFAULT_FILTERS);
  const selectedTask = accessible.find(
    (task) => task.id === taskId && (!projectId || task.projectId === projectId),
  );
  const updateTaskParams = (task?: Pick<Task, 'id' | 'projectId'>) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('feedback');
      if (task) {
        next.set('taskId', String(task.id));
        next.set('projectId', String(task.projectId));
      } else {
        next.delete('taskId');
        next.delete('projectId');
      }
      return next;
    });
  };

  const detailTask = completionTask ?? selectedTask;
  const detailTaskId = detailTask?.id ?? taskId;
  const detailProjectId = detailTask?.projectId ?? projectId;
  const detailProject = boardProjects.find(({ project }) => project.id === detailTask?.projectId);
  // A parent awaiting rework is still reachable by its details link, but has no board column.
  const boardTasks = accessible
    .filter((task) => task.status !== 'rework-requested')
    .map((task) => (optimistic[task.id] ? { ...task, status: optimistic[task.id] } : task));
  const visible = filterBoardTasks(boardTasks, viewer, filters);
  const visibleIds = new Set(visible.map((task) => task.id));
  const spotlightFound = spotlight ? boardTasks.filter((task) => spotlight.ids.has(task.id)) : [];
  const spotlightHidden = spotlightFound.filter((task) => !visibleIds.has(task.id)).length;
  const spotlightNote = !spotlight
    ? null
    : spotlightFound.length === 0
      ? 'Those tasks are not in this project view.'
      : `Marked ${
          spotlightFound.length === 1 ? 'the task' : `the ${spotlightFound.length} tasks`
        } ${SPOTLIGHT_SOURCE_NOTE[spotlight.source]}.`;
  // The mark is useless on a card a filter is hiding, so offer the one move that shows them all.
  const showSpotlitTasks = () => {
    setFilters((f) => ({ ...f, status: 'ALL', sprint: 'ALL' }));
    setAssigneeSelection({ context: selectionContext, value: 'PROJECT' });
  };
  const purposes = [
    ...new Set(
      boardProjects.flatMap(({ purposes }) => purposes.map((purpose) => purpose.description)),
    ),
  ];
  const groups = groupTasks(visible, groupBy, purposes, sprintOptions);
  const boardProps = {
    allTasks: tasks,
    viewer,
    projects: boardProjects,
    onMove: requestMove,
    onOpen: updateTaskParams,
    showProject: isAll,
    showSprint: groupBy !== 'sprint',
    optimistic,
    spotlight: spotlight?.ids,
    focus,
  };
  const sprintText = sprintOptions.length
    ? `${sprintOptions.length} ${sprintOptions.length === 1 ? 'sprint' : 'sprints'} scheduled`
    : isManager
      ? 'No active sprint'
      : 'Managed by PM';

  return (
    <div
      className="page task-board-page"
      inert={Boolean(reworkTask || pendingMoveTask || deleteTask)}
    >
      <div className="task-board-header">
        <Topbar
          title="Task board"
          actions={
            <>
              {isManager && (
                <TaskAssignmentButton
                  key={`assign-${scope}`}
                  projects={managedProjects}
                  isAll={isAll}
                  tasks={tasks}
                  memberId={member.id}
                  loading={isLoading}
                />
              )}
              <NewTaskButton
                key={scope}
                projects={boardProjects}
                isAll={isAll}
                isManager={isManager}
                member={member}
                tasks={tasks}
                loading={isLoading}
              />
            </>
          }
        />
        <div className="task-board-mobile-controls">
          <Button
            variant="outline"
            icon="sliders"
            aria-expanded={showBoardControls}
            aria-controls="task-board-filters"
            onClick={() => setShowBoardControls((open) => !open)}
          >
            Filters &amp; grouping
          </Button>
          {!focus && <span>Swipe for statuses</span>}
        </div>
        <svg
          aria-hidden="true"
          focusable="false"
          width="0"
          height="0"
          className="task-board-lens-defs"
        >
          <defs>
            <filter
              id="task-board-liquid-lens"
              x="-10%"
              y="-20%"
              width="120%"
              height="140%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.008 0.022"
                numOctaves="2"
                seed="7"
                result="noise"
              />
              <feGaussianBlur in="noise" stdDeviation="2.5" result="smoothNoise" />
              <feDisplacementMap
                in="SourceGraphic"
                in2="smoothNoise"
                scale="18"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
        <div
          id="task-board-filters"
          role="group"
          aria-label="Board controls"
          data-open={showBoardControls}
          className="task-board-controls py-2 flex items-center justify-between flex-wrap gap-2.5"
        >
          <div className="task-board-filters flex items-center gap-2 flex-wrap">
            <span className="task-board-filter-label text-xs font-semibold text-ink-secondary">
              Filter:
            </span>
            <Select
              size="sm"
              contentClassName="task-board-select-content"
              ariaLabel="Filter by member"
              value={String(assigneeFilter)}
              disabled={isLoading}
              onValueChange={(value) =>
                setAssigneeSelection({
                  context: selectionContext,
                  value: value === 'PROJECT' ? 'PROJECT' : Number(value),
                })
              }
              options={[
                { value: 'PROJECT', label: 'All project members' },
                ...[...members.values()].map((person) => ({
                  value: String(person.id),
                  label:
                    person.id === member.id
                      ? `${member.name} (you)`
                      : person.fullName || person.name,
                })),
              ]}
            />
            <Select
              size="sm"
              contentClassName="task-board-select-content"
              ariaLabel="Filter by status"
              value={filters.status}
              onValueChange={(value) =>
                setFilters((f) => ({ ...f, status: value as TaskStatus | 'ALL' }))
              }
              options={[
                { value: 'ALL', label: 'All statuses' },
                ...KANBAN_STATUSES.map((s) => ({
                  value: s,
                  label: TASK_STATUS_LABEL[s],
                })),
              ]}
            />
            <Select
              size="sm"
              contentClassName="task-board-select-content"
              ariaLabel="Filter by sprint"
              value={filters.sprint}
              onValueChange={(value) => setFilters((f) => ({ ...f, sprint: value }))}
              options={[
                { value: 'ALL', label: 'All sprints' },
                ...sprintOptions.map(({ id, label }) => ({
                  value: String(id),
                  label,
                })),
                { value: 'NONE', label: 'Unsprinted' },
              ]}
              footerAction={
                isManager
                  ? {
                      label: 'New sprint',
                      onSelect: () => setShowNewSprint(true),
                    }
                  : undefined
              }
            />

            {/* Integrated sprint status indicator */}
            <div
              className="task-board-sprint-indicator flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-wash/80 border border-primary-border/60 text-[11px] font-semibold text-primary"
              title={sprintText}
            >
              <Icon name="layers" size={12} className="text-primary" />
              <span>{sprintText}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {/* Workflow guide tooltip replacing redundant banner */}
            <div
              className="task-board-workflow inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink cursor-help transition-colors py-1 px-2 rounded-md hover:bg-clay-card border border-transparent hover:border-border"
              tabIndex={0}
              title={
                isManager
                  ? 'Drag cards one column forward. Drop onto Done or open an In Review task to accept or request rework.'
                  : 'Drag your cards one column forward to accept them or send them to review. Personal tasks can also be dragged to Done.'
              }
            >
              <Icon name="info" size={13} className="text-muted" />
              <span className="hidden sm:inline font-medium">Workflow help</span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-ink-secondary">Group by:</span>
              <Segmented
                options={GROUP_OPTIONS}
                value={groupBy}
                onChange={setGroupBy}
                label="Group tasks by"
                className="task-group-by"
              />
            </div>
          </div>
        </div>
        {!focus && (
          <p className="task-board-scroll-hint">
            <Icon name="chevronsRight" size={14} />
            Scroll sideways to see all statuses
          </p>
        )}
      </div>

      <div className="task-board-content flex-1 pb-6 pt-3">
        {isLoading && (
          <LoadingState
            size="lg"
            title="Loading board…"
            description="Syncing project tasks, sprints, and assignees."
          />
        )}
        {hasError && (
          <div role="alert" className="row mb-3 text-sm">
            <span>Some board data could not be loaded.</span>
            <Button size="xs" onClick={() => void retry()}>
              Retry
            </Button>
          </div>
        )}
        {!isLoading && !hasError && visible.length === 0 && (
          <p role="status" className="mb-3 text-sm text-muted">
            {boardTasks.length ? 'No tasks match these filters.' : 'No tasks in this view yet.'}
          </p>
        )}
        {spotlight && (
          <div
            role="status"
            className="mb-3 inline-flex flex-wrap items-center gap-2 rounded-md border border-[color:var(--spotlight-border)] bg-[color:var(--spotlight-wash)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--spotlight-ink)]"
          >
            <Icon name="eye" size={12} className="text-[color:var(--spotlight-ink)]" />
            <span>{spotlightNote}</span>
            {spotlightHidden > 0 && (
              <>
                <span className="font-medium text-ink-secondary">
                  {spotlightHidden === 1
                    ? '1 is hidden by your filters.'
                    : `${spotlightHidden} are hidden by your filters.`}
                </span>
                <Button size="xs" onClick={showSpotlitTasks}>
                  Show these tasks
                </Button>
              </>
            )}
          </div>
        )}
        {focus && !isLoading && (
          <div className="mb-2 flex justify-end">
            <Button size="xs" onClick={() => setFilters((f) => ({ ...f, status: 'ALL' }))}>
              Show all columns
            </Button>
          </div>
        )}
        {!isLoading && (
          <div className={focus ? undefined : 'task-board-overview'}>
            {groupBy === 'none' ? (
              <KanbanColumns tasks={visible} {...boardProps} />
            ) : (
              groups.map((group) => {
                if (group.tasks.length === 0) return null;
                return (
                  <section
                    key={group.id}
                    className="bg-white/65 rounded-xl p-3 md:p-3.5 border border-border mb-3 shadow-card-sm"
                    aria-label={group.name}
                  >
                    <div className="task-board-group-heading mb-3 flex flex-wrap items-baseline gap-2">
                      <span className="min-w-0 break-words text-[14px] font-semibold">{group.name}</span>
                      <span className="text-xs tabular-nums text-ink-secondary">
                        {group.tasks.length} {group.tasks.length === 1 ? 'task' : 'tasks'}
                      </span>
                    </div>
                    <KanbanColumns tasks={group.tasks} {...boardProps} isSwimlane />
                  </section>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Every status opens the same dialog: a pending task, a task in review and a task
          reached from a notification differ in what they allow, not in what they look like. */}
      {detailTaskId > 0 && (detailTask || (detailProjectId > 0 && !isLoading)) && (
        <TaskModal
          key={`${detailProjectId}:${detailTaskId}:${Boolean(completionTask)}`}
          task={detailTask}
          taskId={detailTaskId}
          projectId={detailProjectId}
          allTasks={tasks}
          project={detailProject}
          viewer={viewer}
          onComplete={
            detailTask
              ? (review) => move(detailTask, 'done', review ? { review } : undefined)
              : undefined
          }
          onMove={requestMove}
          busy={Boolean(optimistic[detailTaskId])}
          open={!reworkTask && (!pendingMoveTask || Boolean(completionTask)) && !deleteTask}
          focusFeedbackId={completionTask ? null : feedbackId}
          onRework={openRework}
          onDelete={requestDelete}
          onClose={() => {
            if (completionTask) setPendingMove(undefined);
            else updateTaskParams();
          }}
        />
      )}
      {deleteTask && (
        <DeleteTaskConfirmModal
          task={deleteTask}
          projectName={deleteTaskProject?.project.name}
          busy={deleteTaskMutation.isPending}
          onConfirm={confirmDelete}
          onClose={() => {
            if (!deleteTaskMutation.isPending) setDeleteTarget(undefined);
          }}
        />
      )}
      {pendingMove && pendingMove.target !== 'done' && pendingMoveTask && (
        <StatusConfirmModal
          task={pendingMoveTask}
          targetStatus={pendingMove.target}
          projectName={pendingMoveProject?.project.name}
          busy={Boolean(optimistic[pendingMoveTask.id])}
          onConfirm={confirmPendingMove}
          onClose={() => setPendingMove(undefined)}
        />
      )}
      {reworkTask && (
        <NewTaskModal
          projects={boardProjects}
          isAll={isAll}
          isManager={isManager}
          personalEnabled={false}
          member={member}
          tasks={tasks}
          reworkFrom={reworkTask}
          onReworkCreated={(id, projectId) => {
            setReworkTarget(undefined);
            setPendingMove(undefined);
            updateTaskParams({ id, projectId });
          }}
          onClose={() => {
            setReworkTarget(undefined);
            setPendingMove(undefined);
            updateTaskParams();
          }}
        />
      )}
      {showNewSprint && isManager && managedProjects.length > 0 && (
        <NewSprintModal
          project={managedProjects[0].project}
          projects={managedProjects.map(({ project }) => project)}
          memberId={member.id}
          enabled={sprintManagementEnabled()}
          onClose={() => setShowNewSprint(false)}
          onCreated={(id) => {
            setFilters((f) => ({ ...f, sprint: String(id) }));
            setShowNewSprint(false);
          }}
        />
      )}
      {!isLoading && taskId > 0 && !projectId && !selectedTask && (
        <div role="status" className="row px-4 pb-4 text-sm">
          <span>This task is unavailable in the current project view.</span>
          <Button size="xs" onClick={() => updateTaskParams()}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

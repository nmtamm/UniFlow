import { useMemo } from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { Icon, type IconName } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { TaskCard } from './TaskCard';
import { useTaskActions } from './useBoard';

const STATUS_HEAD_COLORS: Record<TaskStatus, string> = {
  "pending-accept": 'text-amber',
  "to-do": 'text-ink-secondary',
  "on-going": 'text-primary',
  "in-review": 'text-amber',
  done: 'text-green',
};

const STATUS_ICONS: Record<TaskStatus, IconName> = {
  "pending-accept": 'clock',
  "to-do": 'circleDashed',
  "on-going": 'clock',
  "in-review": 'eye',
  done: 'checkCircle2',
};

export function KanbanColumns({
  tasks,
  allTasks,
  isSwimlane = false,
}: {
  tasks: Task[];
  allTasks: Task[];
  isSwimlane?: boolean;
}) {
  const { isManager, member } = useRole();
  const showToast = useToast();
  const { move } = useTaskActions();
  const optimisticTasks = useTaskBoardStore((s) => s.optimisticTasks);
  const setOptimisticTaskStatus = useTaskBoardStore((s) => s.setOptimisticTaskStatus);
  const revertOptimisticTaskStatus = useTaskBoardStore((s) => s.revertOptimisticTaskStatus);

  // Synchronously compute tasks with Zustand optimistic status overlays
  const displayTasks = useMemo(
    () => tasks.map((t) => (optimisticTasks[t.id] ? { ...t, status: optimisticTasks[t.id] } : t)),
    [tasks, optimisticTasks],
  );

  const handleDragEnd = (result: DropResult) => {
    const { destination, source, draggableId } = result;
    const taskId = Number(draggableId);

    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) {
      return;
    }

    const targetStatus = destination.droppableId as TaskStatus;
    if (destination.droppableId === source.droppableId) {
      return;
    }

    const task = allTasks.find((t) => t.id === taskId);
    if (!task) return;

    if (source.droppableId === 'pending') {
      showToast('Pending tasks must be accepted by the assignee before moving to To do.', 'warn');
      return;
    }
    if (targetStatus === 'pending-accept') {
      showToast('Tasks cannot be moved back to Pending.', 'warn');
      return;
    }

    // Check rework dependencies: cannot finish parent if rework child is pending
    const child = task.childId ? allTasks.find((t) => t.id === task.childId) : undefined;
    const childPending = child !== undefined && child.status !== 'done';

    if (targetStatus === 'done' && childPending) {
      showToast(
        `Cannot move "${task.title}" to Done because it is waiting on child rework task ${task.childId}.`,
        'warn',
      );
      return;
    }

    // Role check: Only manager can approve team review tasks to Done
    if (targetStatus === 'done' && !isManager && !task.isPersonal) {
      showToast('Only a project manager can approve review tasks and move them to Done.', 'warn');
      return;
    }

    // Role check: Members can only move tasks assigned to them or personal tasks
    if (!isManager && !task.isPersonal && task.assigneeId !== member.id) {
      showToast('You can only move tasks assigned to you.', 'warn');
      return;
    }

    // 1. Immediately & synchronously update Zustand store on frame 0
    setOptimisticTaskStatus(taskId, targetStatus);

    showToast(`Moved "${task.title}" to ${TASK_STATUS_LABEL[targetStatus]}.`, 'info');
    move.mutate(
      { taskId: task.id, status: targetStatus },
      {
        onSuccess: ({ finishedParent }) => {
          revertOptimisticTaskStatus(taskId);
          if (finishedParent) {
            showToast(
              `Child task ${task.id} finished! Parent task ${finishedParent.id} ("${finishedParent.title}") automatically moved to Done.`,
              'success',
            );
          }
        },
        onError: (err) => {
          // Revert Zustand store on error
          revertOptimisticTaskStatus(taskId);
          showToast(err instanceof Error ? err.message : 'Failed to move task.', 'warn');
        },
      },
    );
  };

  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-start">
        {TASK_STATUSES.map((status) => {
          const column = displayTasks.filter((t) => t.status === status);
          const label = TASK_STATUS_LABEL[status];
          return (
            <section
              key={status}
              className={cn(
                'bg-kanban rounded-[14px] p-2.5 md:p-3 border border-border transition-all',
                isSwimlane ? 'min-h-[100px]' : 'min-h-[420px] max-md:min-h-0',
              )}
              aria-label={`${label} column`}
            >
              <div
                className={cn(
                  'flex items-center justify-between mb-2.5 px-1 font-sans text-[11px] font-extrabold uppercase tracking-wider text-ink-secondary',
                  STATUS_HEAD_COLORS[status],
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Icon name={STATUS_ICONS[status]} size={13} className="shrink-0" />
                  <span>{label}</span>
                </div>
                <span className="bg-clay-card text-ink-secondary font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-border tabular-nums shadow-card-sm">
                  {column.length}
                </span>
              </div>
              <Droppable droppableId={status}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      'flex flex-col gap-2 rounded-lg transition-colors duration-150',
                      isSwimlane ? 'min-h-[48px]' : 'min-h-[120px]',
                      snapshot.isDraggingOver &&
                      'bg-primary/[0.08] outline-dashed outline-2 outline-primary/45 -outline-offset-2',
                    )}
                  >
                    {column.length === 0 && !snapshot.isDraggingOver ? (
                      <div
                        className={cn(
                          'text-center text-muted2 font-mono',
                          isSwimlane ? 'py-2 px-1 text-[10.5px]' : 'py-4 px-2 text-[11px]',
                        )}
                      >
                        No tasks in {label}
                      </div>
                    ) : (
                      column.map((task, index) => (
                        <Draggable key={task.id} draggableId={String(task.id)} index={index}>
                          {(dragProvided, dragSnapshot) => (
                            <TaskCard
                              task={task}
                              allTasks={allTasks}
                              provided={dragProvided}
                              isDragging={dragSnapshot.isDragging}
                            />
                          )}
                        </Draggable>
                      ))
                    )}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </section>
          );
        })}
      </div>
    </DragDropContext>
  );
}

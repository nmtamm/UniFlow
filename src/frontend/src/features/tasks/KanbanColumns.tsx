import { useMemo } from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { TaskCard } from './TaskCard';
import { useTaskActions } from './useBoard';

const STATUS_HEAD_COLORS: Record<TaskStatus, string> = {
  todo: 'text-ink-secondary',
  in_progress: 'text-primary',
  in_review: 'text-amber',
  done: 'text-green',
};

export function KanbanColumns({ tasks, allTasks }: { tasks: Task[]; allTasks: Task[] }) {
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
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) {
      return;
    }

    const targetStatus = destination.droppableId as TaskStatus;
    if (destination.droppableId === source.droppableId) {
      return;
    }

    const task = allTasks.find((t) => t.id === draggableId);
    if (!task) return;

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
    setOptimisticTaskStatus(draggableId, targetStatus);

    showToast(`Moved "${task.title}" to ${TASK_STATUS_LABEL[targetStatus]}.`, 'info');
    move.mutate(
      { taskId: task.id, status: targetStatus },
      {
        onSuccess: ({ finishedParent }) => {
          revertOptimisticTaskStatus(draggableId);
          if (finishedParent) {
            showToast(
              `Child task ${task.id} finished! Parent task ${finishedParent.id} ("${finishedParent.title}") automatically moved to Done.`,
              'success',
            );
          }
        },
        onError: (err) => {
          // Revert Zustand store on error
          revertOptimisticTaskStatus(draggableId);
          showToast(err instanceof Error ? err.message : 'Failed to move task.', 'warn');
        },
      },
    );
  };

  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
        {TASK_STATUSES.map((status) => {
          const column = displayTasks.filter((t) => t.status === status);
          const label = TASK_STATUS_LABEL[status];
          return (
            <section
              key={status}
              className="bg-kanban rounded-[14px] p-3 border border-border min-h-[420px] max-md:min-h-0"
              aria-label={`${label} column`}
            >
              <div
                className={cn(
                  'text-[12.5px] font-bold flex items-center justify-between mb-2.5 px-1',
                  STATUS_HEAD_COLORS[status],
                )}
              >
                <span>{label}</span>
                <span className="bg-clay-card text-ink-secondary font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md border border-border">
                  {column.length}
                </span>
              </div>
              <Droppable droppableId={status}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      'flex flex-col gap-2.5 min-h-[120px] rounded-lg transition-colors duration-150',
                      snapshot.isDraggingOver &&
                        'bg-primary/[0.08] outline-dashed outline-2 outline-primary/45 -outline-offset-2',
                    )}
                  >
                    {column.length === 0 && !snapshot.isDraggingOver ? (
                      <div className="py-4 px-2.5 text-center text-muted2 text-[11.5px]">
                        No tasks in {label}
                      </div>
                    ) : (
                      column.map((task, index) => (
                        <Draggable key={task.id} draggableId={task.id} index={index}>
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

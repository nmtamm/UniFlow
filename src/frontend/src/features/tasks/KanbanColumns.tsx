import { useState } from 'react';
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DragStart,
  type DropResult,
} from '@hello-pangea/dnd';
import { Icon, type IconName } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { TaskCard } from './TaskCard';
import { getTaskDropTarget, type BoardViewer } from './logic';
import type { BoardProject, MoveTask } from './useBoard';

const STATUS_HEAD_COLORS: Record<TaskStatus, string> = {
  'pending-accept': 'text-amber',
  'to-do': 'text-ink-secondary',
  'on-going': 'text-primary',
  'in-review': 'text-amber',
  done: 'text-green',
};

const STATUS_ICONS: Record<TaskStatus, IconName> = {
  'pending-accept': 'clock',
  'to-do': 'circleDashed',
  'on-going': 'clock',
  'in-review': 'eye',
  done: 'checkCircle2',
};

export function KanbanColumns({
  tasks,
  allTasks,
  isSwimlane,
  projects,
  viewer,
  move,
  onOpen,
  onRework,
  onDelete,
  optimistic,
  spotlight,
}: {
  tasks: Task[];
  allTasks: Task[];
  isSwimlane?: boolean;
  projects: BoardProject[];
  viewer: BoardViewer;
  move: MoveTask;
  onOpen: (task: Task) => void;
  onRework?: (task: Task) => void;
  onDelete?: (task: Task) => void;
  optimistic: Record<number, TaskStatus>;
  /** Task ids to mark on arrival; see useTaskSpotlight. */
  spotlight?: ReadonlySet<number>;
}) {
  const showToast = useToast();
  const [drag, setDrag] = useState<{ source: TaskStatus; target: TaskStatus }>();
  const getDragTask = (id: string, source: string) =>
    tasks.find((task) => String(task.id) === id && task.status === source && !optimistic[task.id]);

  const handleDragStart = ({ draggableId, source }: DragStart) => {
    const task = getDragTask(draggableId, source.droppableId);
    const target = task && getTaskDropTarget(task, viewer, allTasks);
    if (task && target) setDrag({ source: task.status, target });
  };

  const handleDragEnd = ({ destination, source, draggableId, reason }: DropResult) => {
    setDrag(undefined);
    if (reason !== 'DROP' || !destination || destination.droppableId === source.droppableId) return;
    const task = getDragTask(draggableId, source.droppableId);
    if (!task) return;
    const target = getTaskDropTarget(task, viewer, allTasks);
    if (!target || target !== destination.droppableId) {
      showToast(
        target
          ? `Move this task to ${TASK_STATUS_LABEL[target]}.`
          : 'This task cannot be moved by dragging.',
        'warn',
      );
      return;
    }
    if (target === 'done') {
      onOpen(task);
      return;
    }
    void move(task, target);
  };

  return (
    <DragDropContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-start">
        {TASK_STATUSES.map((status) => {
          const column = tasks.filter((t) => t.status === status);
          const label = TASK_STATUS_LABEL[status];
          const isDropTarget = drag?.target === status;
          return (
            <section
              key={status}
              className={cn(
                'flex flex-col bg-kanban rounded-[14px] p-2.5 md:p-3 border border-border transition-all',
                isSwimlane ? 'min-h-[100px]' : 'min-h-[420px] max-md:min-h-0',
                isDropTarget && 'border-primary ring-1 ring-primary/40',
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
                  {isDropTarget && (
                    <span className="normal-case tracking-normal text-primary">Drop here</span>
                  )}
                </div>
                <span className="bg-clay-card text-ink-secondary font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-border tabular-nums shadow-card-sm">
                  {column.length}
                </span>
              </div>
              <Droppable
                droppableId={status}
                isDropDisabled={Boolean(drag && drag.source !== status && !isDropTarget)}
              >
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      'flex flex-1 flex-col gap-2 rounded-lg transition-colors duration-150',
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
                      column.map((task, index) => {
                        const project = projects.find(
                          (entry) => entry.project.id === task.projectId,
                        );
                        if (!project) return null;
                        const busy = Boolean(optimistic[task.id]);
                        const canDrag = !busy && Boolean(getTaskDropTarget(task, viewer, allTasks));
                        return (
                          <Draggable
                            key={task.id}
                            draggableId={String(task.id)}
                            index={index}
                            isDragDisabled={!canDrag}
                          >
                            {(provided, snapshot) => (
                              <TaskCard
                                task={task}
                                allTasks={allTasks}
                                project={project}
                                viewer={viewer}
                                move={move}
                                busy={busy}
                                onOpen={() => onOpen(task)}
                                onRework={onRework}
                                onDelete={onDelete}
                                provided={provided}
                                isDragging={snapshot.isDragging}
                                isSpotlit={spotlight?.has(task.id)}
                              />
                            )}
                          </Draggable>
                        );
                      })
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

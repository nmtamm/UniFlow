import giraffeEmpty from '@/assets/mascots/giraffe-cutout.png';
import elephantEmpty from '@/assets/mascots/elephant-cutout.png';
import monkeyEmpty from '@/assets/mascots/monkey-cutout.png';
import lionEmpty from '@/assets/mascots/lion-cutout.png';
import { ToriEmptyState } from './ToriEmptyState';
import { useState } from 'react';
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DragStart,
  type DropResult,
} from '@hello-pangea/dnd';
import { useToast } from '@/hooks/useToast';
import type { Task, TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { KANBAN_STATUSES, TASK_STATUS_LABEL } from '@/utils/task';
import { TaskCard } from './TaskCard';
import { getTaskDropTarget, type BoardViewer, type TaskDropTarget } from './logic';
import type { BoardProject } from './useBoard';

type ColumnStatus = (typeof KANBAN_STATUSES)[number];
const EMPTY_MASCOTS: Record<Exclude<ColumnStatus, 'on-going'>, string> = { 'pending-accept': giraffeEmpty, 'to-do': elephantEmpty, 'in-review': monkeyEmpty, done: lionEmpty };

const COLUMN_LABEL: Record<ColumnStatus, string> = {
  'pending-accept': 'Pending',
  'to-do': 'To do',
  'on-going': 'Ongoing',
  'in-review': 'In review',
  done: 'Done',
};

export function KanbanColumns({
  tasks,
  allTasks,
  isSwimlane,
  projects,
  viewer,
  onMove,
  onOpen,
  showProject,
  showSprint,
  optimistic,
  spotlight,
  focus,
}: {
  tasks: Task[];
  allTasks: Task[];
  isSwimlane?: boolean;
  projects: BoardProject[];
  viewer: BoardViewer;
  onMove: (task: Task, target: TaskDropTarget) => void;
  onOpen: (task: Task) => void;
  showProject: boolean;
  showSprint: boolean;
  optimistic: Record<number, TaskStatus>;
  /** Task ids to mark on arrival; see useTaskSpotlight. */
  spotlight?: ReadonlySet<number>;
  /**
   * The one status to open on its own: the other columns leave and this one takes the board.
   * Dragging goes with them — the only legal drop target is a column that is no longer here.
   */
  focus?: ColumnStatus;
}) {
  const showToast = useToast();
  const [dropTarget, setDropTarget] = useState<TaskStatus>();
  const getDragTask = (id: string, source: string) =>
    tasks.find((task) => String(task.id) === id && task.status === source && !optimistic[task.id]);

  const handleDragStart = ({ draggableId, source }: DragStart) => {
    if (focus) return;
    const task = getDragTask(draggableId, source.droppableId);
    setDropTarget(task && getTaskDropTarget(task, viewer, allTasks));
  };

  const handleDragEnd = ({ destination, source, draggableId, reason }: DropResult) => {
    setDropTarget(undefined);
    if (
      focus ||
      reason !== 'DROP' ||
      !destination ||
      destination.droppableId === source.droppableId
    )
      return;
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
    onMove(task, target);
  };

  return (
    <DragDropContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className={cn('grid gap-3 items-start', focus ? 'grid-cols-1' : 'task-board-columns')}>
        {(focus ? [focus] : KANBAN_STATUSES).map((status) => {
          const column = tasks.filter((t) => t.status === status);
          const label = TASK_STATUS_LABEL[status];
          const isDropTarget = !focus && dropTarget === status;
          return (
            <section
              key={status}
              data-status={status}
              className={cn(
                'task-lane flex flex-col rounded-[16px] p-2 md:p-3 border border-border transition-colors',
                // Size lanes to their contents while keeping an empty drop target.
                focus
                  ? 'task-focus-column min-h-[160px]'
                  : isSwimlane
                    ? 'min-h-[100px]'
                    : 'min-h-[160px] max-md:min-h-0',
                isDropTarget && 'border-primary outline-2 -outline-offset-2 outline-primary/40',
              )}
              aria-label={`${label} column`}
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 px-1">
                <h2 className="text-[14px] font-semibold text-ink">{COLUMN_LABEL[status]}</h2>
                <span className="task-lane-count text-[13px] font-semibold tabular-nums">{column.length}</span>
                {isDropTarget && (
                  <span className="ms-auto text-xs font-medium text-primary">Drop here</span>
                )}
              </div>
              <Droppable
                droppableId={status}
                isDropDisabled={Boolean(focus || (dropTarget && !isDropTarget))}
              >
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      'flex-1 gap-2 rounded-lg transition-colors duration-150',
                      // Widening the column is only half the job: the cards have to flow across
                      // it, or the extra width stays empty.
                      focus
                        ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 items-start'
                        : 'flex flex-col',
                      focus ? 'min-h-0' : isSwimlane ? 'min-h-[48px]' : 'min-h-[120px]',
                      snapshot.isDraggingOver &&
                        'bg-primary/[0.08]',
                    )}
                  >
                    {column.length === 0 && !snapshot.isDraggingOver ? (
                      <div
                        className={cn(
                          'text-center text-ink-secondary text-xs',
                          // One cell of the card grid would strand it on the left.
                          focus && 'col-span-full',
                          isSwimlane ? 'py-2 px-1' : 'py-4 px-2',
                        )}
                      >
                        No tasks
                        {!isSwimlane && (status === 'on-going' ? <ToriEmptyState /> : <img src={EMPTY_MASCOTS[status]} alt="" aria-hidden="true" draggable={false} loading="lazy" className="pointer-events-none mx-auto mt-4 w-28 aspect-[345/311] max-w-full object-contain select-none" />)}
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
                            isDragDisabled={Boolean(focus) || !canDrag}
                          >
                            {(provided, snapshot) => (
                              <TaskCard
                                task={task}
                                project={project}
                                showProject={showProject}
                                showSprint={showSprint}
                                busy={busy}
                                onOpen={() => onOpen(task)}
                                provided={provided}
                                isDragging={snapshot.isDragging}
                                dragForbidden={!busy && !focus && !canDrag && task.assigneeId !== viewer.memberId && task.status !== 'done'}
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

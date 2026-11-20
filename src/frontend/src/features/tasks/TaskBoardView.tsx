import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon, Segmented, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useScopeMembers } from '@/hooks/useWorkspace';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import type { TaskStatus } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { KanbanColumns } from './KanbanColumns';
import { filterBoardTasks, groupTasks, sprintNames, type GroupBy } from './logic';
import { TaskManageModal } from './TaskManageModal';
import { useSprintState, useTasks } from './useBoard';

const GROUP_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'time', label: 'Time' },
  { value: 'purpose', label: 'Purpose' },
];

/** Filter deck, compact workflow info and the 4-column board (optionally in swimlanes). */
export function TaskBoardView() {
  const { role, isManager, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds, projects, scope } = useProjectScope(user_id);
  const members = useScopeMembers();
  const { data: allTasks = [], isLoading } = useTasks(user_id, Number(scope));
  const { data: sprintState } = useSprintState();
  const filters = useTaskBoardStore((s) => s.filters);
  const setFilters = useTaskBoardStore((s) => s.setFilters);
  const groupBy = useTaskBoardStore((s) => s.groupBy);
  const setGroupBy = useTaskBoardStore((s) => s.setGroupBy);

  const [searchParams, setSearchParams] = useSearchParams();
  const manageTaskId = searchParams.get('taskId');
  const focusFeedbackId = searchParams.get('feedback');

  const closeManageModal = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('taskId');
      next.delete('feedback');
      return next;
    });
  };

  const visible = useMemo(
    () => filterBoardTasks(allTasks, { role, memberId: member.id, projectIds }, filters),
    [allTasks, role, member.id, projectIds, filters],
  );
  const purposes = useMemo(
    () => [
      ...new Set(projects.filter((p) => projectIds.includes(p.id)).flatMap((p) => p.purposes)),
    ],
    [projects, projectIds],
  );
  const groups = groupTasks(visible, groupBy, purposes);
  const sprintsLocked = sprintState?.initialized ?? false;

  const sprintText = isManager
    ? sprintsLocked
      ? 'Sprints 1 & 2 locked'
      : 'No active sprint'
    : sprintsLocked
      ? 'Active: Sprints 1 & 2'
      : 'Managed by PM';

  const sprintFullHint = isManager
    ? sprintsLocked
      ? 'Sprints 1 & 2 locked (use "Assign new tasks to sprint" for new tasks)'
      : 'No active sprint — click "Auto-order into sprint"'
    : sprintsLocked
      ? 'Active sprint: Sprints 1 & 2 (locked by manager)'
      : 'Sprint schedule managed by project manager';

  return (
    <>
      {/* Sticky consolidated control deck */}
      <div className="sticky top-0 z-10 bg-clay-surface/95 backdrop-blur-sm border-b border-border px-4 md:px-6 py-2 flex items-center justify-between flex-wrap gap-2.5 shadow-subtle">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-ink-secondary">Filter:</span>
          <select
            aria-label="Filter by member"
            value={filters.assigneeId}
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink"
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                assigneeId:
                  e.target.value === 'ALL' ? 'ALL' : Number(e.target.value),
              }))
            }
          >
            {isManager ? (
              <>
                <option value="ALL">All project members</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName || m.name}
                  </option>
                ))}
              </>
            ) : (
              <>
                <option value={member.id}>{member.name} (you)</option>
                <option value="ALL">All project members</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName || m.name}
                  </option>
                ))}
              </>
            )}
          </select>
          <select
            aria-label="Filter by status"
            value={filters.status}
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink outline-none focus:border-primary shadow-card-sm"
            onChange={(e) =>
              setFilters((f) => ({ ...f, status: e.target.value as TaskStatus | 'ALL' }))
            }
          >
            <option value="ALL">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by sprint"
            value={filters.sprint}
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink outline-none focus:border-primary shadow-card-sm"
            onChange={(e) => setFilters((f) => ({ ...f, sprint: e.target.value }))}
          >
            <option value="ALL">All sprints</option>
            {sprintNames(allTasks).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="NONE">Unsprinted</option>
          </select>

          {/* Integrated sprint status indicator */}
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-wash/80 border border-primary-border/60 text-[11px] font-semibold text-primary"
            title={sprintFullHint}
          >
            <Icon name="layers" size={12} className="text-primary" />
            <span>{sprintText}</span>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Workflow guide tooltip replacing redundant banner */}
          <div
            className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink cursor-help transition-colors py-1 px-2 rounded-md hover:bg-clay-card border border-transparent hover:border-border"
            title={
              isManager
                ? 'Workflow: 5-stage flow (Pending → To do → In progress → In review → Done). Manager: drag cards or use action buttons · approve reviews & request rework.'
                : 'Workflow: 5-stage flow (Pending → To do → In progress → In review → Done). Member: accept pending tasks, drag cards or start tasks, submit to review & track personal tasks.'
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
            />
          </div>
        </div>
      </div>

      <div className="flex-1 px-4 md:px-6 pb-6 pt-3">
        {isLoading && <div className="text-muted text-xs">Loading board…</div>}
        {!isLoading &&
          (groupBy === 'none' ? (
            <KanbanColumns tasks={visible} allTasks={allTasks} />
          ) : (
            groups.map((group) => {
              if (group.tasks.length === 0) return null;
              return (
                <section
                  key={group.name}
                  className="bg-white/65 backdrop-blur-sm rounded-xl p-3 md:p-3.5 border border-border mb-3 shadow-card-sm"
                  aria-label={group.name}
                >
                  <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-border/80 gap-2 flex-wrap">
                    <div className="text-[13px] font-bold text-ink flex items-center gap-2">
                      <Tag tone="klein">{groupBy === 'time' ? 'Time' : 'Purpose'}</Tag>
                      <span className="font-sans">{group.name}</span>
                    </div>
                    <Tag tone="ink">
                      {group.tasks.length} {group.tasks.length === 1 ? 'task' : 'tasks'}
                    </Tag>
                  </div>
                  <KanbanColumns tasks={group.tasks} allTasks={allTasks} isSwimlane />
                </section>
              );
            })
          ))}
      </div>

      {manageTaskId && (
        <TaskManageModal
          taskId={Number(manageTaskId)}
          focusFeedbackId={Number(focusFeedbackId)}
          onClose={closeManageModal}
        />
      )}
    </>
  );
}

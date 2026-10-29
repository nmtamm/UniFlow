import { useMemo } from 'react';
import { Segmented, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useScopeMembers } from '@/hooks/useWorkspace';
import { useTaskBoardStore } from '@/stores/taskBoardStore';
import type { TaskStatus } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { KanbanColumns } from './KanbanColumns';
import { filterBoardTasks, groupTasks, sprintNames, type GroupBy } from './logic';
import { useSprintState, useTasks } from './useBoard';

const GROUP_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'time', label: 'Time' },
  { value: 'purpose', label: 'Purpose' },
];

/** Filter bar, workflow hint and the 4-column board (optionally in swimlanes). */
export function TaskBoardView() {
  const { role, isManager, member } = useRole();
  const { projectIds, projects } = useProjectScope();
  const members = useScopeMembers();
  const { data: allTasks = [], isLoading } = useTasks();
  const { data: sprintState } = useSprintState();
  const filters = useTaskBoardStore((s) => s.filters);
  const setFilters = useTaskBoardStore((s) => s.setFilters);
  const groupBy = useTaskBoardStore((s) => s.groupBy);
  const setGroupBy = useTaskBoardStore((s) => s.setGroupBy);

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
      ? 'Sprints 1 & 2 locked (use "Assign new tasks to sprint" for new tasks)'
      : 'No active sprint — click "Auto-order into sprint"'
    : sprintsLocked
      ? 'Active sprint: Sprints 1 & 2 (locked by manager)'
      : 'Sprint schedule managed by project manager';

  return (
    <>
      <div className="bg-clay-surface border-b border-border px-4 md:px-6 py-2.5 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-ink-secondary">Filter:</span>
          <select
            aria-label="Filter by member"
            value={isManager ? filters.assigneeId : member.id}
            disabled={!isManager}
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink outline-none focus:border-primary disabled:text-muted disabled:bg-clay-surface disabled:cursor-not-allowed"
            onChange={(e) => setFilters((f) => ({ ...f, assigneeId: e.target.value }))}
          >
            {isManager ? (
              <>
                <option value="ALL">All project members</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.defaultRole === 'manager' ? ' (Manager)' : ''}
                  </option>
                ))}
              </>
            ) : (
              <option value={member.id}>{member.name} (you)</option>
            )}
          </select>
          <select
            aria-label="Filter by status"
            value={filters.status}
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink outline-none focus:border-primary"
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
            className="px-2.5 py-1 text-xs bg-clay-card border border-border rounded-md text-ink outline-none focus:border-primary"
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
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-ink-secondary">Group by:</span>
          <Segmented
            options={GROUP_OPTIONS}
            value={groupBy}
            onChange={setGroupBy}
            label="Group tasks by"
          />
        </div>
      </div>

      <div className="px-4 md:px-6 pt-2 flex items-center justify-between flex-wrap gap-2 text-xs text-muted">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 before:content-[''] before:w-1.5 before:h-1.5 before:rounded-full before:bg-primary font-medium text-ink">
            4-stage flow (To do → In progress → In review → Done)
          </span>
          <span className="text-border">|</span>
          <span>
            {isManager
              ? 'Manager: drag cards or use action buttons · approve reviews & request rework'
              : 'Member: drag cards or start tasks, submit to review & track personal tasks (sprints and review approval managed by manager)'}
          </span>
        </div>
        <span className="font-semibold text-primary">{sprintText}</span>
      </div>

      <div className="flex-1 px-4 md:px-6 pb-6 pt-4">
        {isLoading && <div className="text-muted text-xs">Loading board…</div>}
        {!isLoading &&
          (groupBy === 'none' ? (
            <KanbanColumns tasks={visible} allTasks={allTasks} />
          ) : (
            groups.map((group) => (
              <section
                key={group.name}
                className="bg-white/65 backdrop-blur-sm rounded-2xl p-4 md:p-[18px] border border-border mb-4"
                aria-label={group.name}
              >
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-border gap-2 flex-wrap">
                  <div className="text-[13.5px] font-bold text-ink flex items-center gap-2">
                    <Tag tone="klein">{groupBy === 'time' ? 'Time group' : 'Purpose group'}</Tag>
                    <span>{group.name}</span>
                  </div>
                  <Tag tone="ink">{group.tasks.length} tasks in group</Tag>
                </div>
                <KanbanColumns tasks={group.tasks} allTasks={allTasks} />
              </section>
            ))
          ))}
      </div>
    </>
  );
}

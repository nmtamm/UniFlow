import { useMemo, useState } from 'react';
import { Segmented, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useScopeMembers } from '@/hooks/useWorkspace';
import type { TaskStatus } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUSES } from '@/utils/task';
import { KanbanColumns } from './KanbanColumns';
import { DEFAULT_FILTERS, filterBoardTasks, groupTasks, sprintNames, type GroupBy } from './logic';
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
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [groupBy, setGroupBy] = useState<GroupBy>('none');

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
      <div className="board-toolbar">
        <div className="row">
          <span className="toolbar-label">Filter:</span>
          <select
            aria-label="Filter by member"
            value={isManager ? filters.assigneeId : member.id}
            disabled={!isManager}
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
        <div className="row">
          <span className="toolbar-label">Group by:</span>
          <Segmented
            options={GROUP_OPTIONS}
            value={groupBy}
            onChange={setGroupBy}
            label="Group tasks by"
          />
        </div>
      </div>

      <div className="board-hint">
        <div className="row">
          <span className="board-hint-flow">
            4-stage flow (To do → In progress → In review → Done)
          </span>
          <span style={{ color: 'var(--border)' }}>|</span>
          <span>
            {isManager
              ? 'Manager: can auto-assign tasks, organize sprints, approve reviews & request rework'
              : 'Member: start tasks, submit to review & track personal tasks (sprints and review approval are managed by the manager)'}
          </span>
        </div>
        <span className="sprint-indicator">{sprintText}</span>
      </div>

      <div className="board-viewport">
        {isLoading && <div className="text-muted">Loading board…</div>}
        {!isLoading &&
          (groupBy === 'none' ? (
            <KanbanColumns tasks={visible} allTasks={allTasks} />
          ) : (
            groups.map((group) => (
              <section key={group.name} className="swimlane" aria-label={group.name}>
                <div className="swimlane-header">
                  <div className="swimlane-title">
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

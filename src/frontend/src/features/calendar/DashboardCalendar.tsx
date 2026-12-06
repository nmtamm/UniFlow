import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Icon, Panel, Tag } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import type { TaskStatus } from '@/types';
import { cn } from '@/utils/cn';
import { dayKey, formatShort, monthGrid, monthName, parseDate, today } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE, TASK_STATUSES } from '@/utils/task';
import { CalendarDayModal } from './CalendarDayModal';
import { nearestDueDate, tasksByDay } from './logic';
import { useCalendarTasks } from './useCalendarTasks';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_CHIPS = 2;

/** The chip class each status wears, matching the board's column colours. */
const STATUS_CHIP: Record<TaskStatus, string> = {
  'pending-accept': 'pending',
  'to-do': 'todo',
  'on-going': 'ongoing',
  'in-review': 'in-review',
  'rework-requested': 'in-review',
  done: 'done',
};

/** 'YYYY-MM' for the month on screen, to pick out the tasks due inside it. */
function monthPrefix({ year, month }: { year: number; month: number }): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Month calendar of task deadlines. */
export function DashboardCalendar() {
  const { isManager, member } = useRole();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { isAll, projects } = useProjectScope(user_id);
  const navigate = useNavigate();
  const { tasks, isLoading } = useCalendarTasks();
  const now = today();
  const [month, setMonth] = useState(() => {
    const d = parseDate(now);
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selected, setSelected] = useState<string | null>(null);

  const byDate = useMemo(() => tasksByDay(tasks), [tasks]);
  const cells = monthGrid(month.year, month.month);
  const monthTasks = useMemo(
    () => tasks.filter((task) => dayKey(task.dueDate).startsWith(monthPrefix(month))),
    [tasks, month],
  );
  const counts = TASK_STATUSES.map((status) => ({
    status,
    count: monthTasks.filter((task) => task.status === status).length,
  })).filter(({ count }) => count > 0);
  const nextDue = monthTasks.length === 0 ? nearestDueDate(tasks, now) : undefined;

  const shiftMonth = (delta: number) =>
    setMonth(({ year, month: m }) => {
      const d = new Date(year, m + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const goToMonth = (date: string) => {
    const d = parseDate(date);
    setMonth({ year: d.getFullYear(), month: d.getMonth() });
  };

  const openDay = (date: string) => {
    const d = parseDate(date);
    if (d.getMonth() !== month.month) setMonth({ year: d.getFullYear(), month: d.getMonth() });
    setSelected(date);
  };

  const shortName = (projectId: number) =>
    projects.find((p) => p.id === projectId)?.shortName ?? projectId;
  const isAltProject = (projectId: number) =>
    projects.find((p) => p.id === projectId)?.tone === 'purple';

  return (
    <Panel className="calendar-panel">
      <div className="calendar-header">
        <div className="row" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 10 }}>
            <div className="calendar-icon">
              <Icon name="calendar" size={18} />
            </div>
            <div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="month-nav"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                >
                  <Icon name="chevronLeft" size={14} />
                </button>
                <h2 className="calendar-month">
                  {monthName(month.month)} {month.year}
                </h2>
                <button
                  type="button"
                  className="month-nav"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                >
                  <Icon name="chevronRight" size={14} />
                </button>
              </div>
              <div className="calendar-sub">
                {isManager
                  ? 'Team schedule — click any date cell to inspect tasks'
                  : `Personal & assigned schedule — showing only tasks for ${member.name}`}
              </div>
            </div>
          </div>
          <div className="row">
            {counts.map(({ status, count }) => (
              <Tag key={status} tone={TASK_STATUS_TONE[status]} dot style={{ fontSize: 11 }}>
                {TASK_STATUS_LABEL[status]} ({count})
              </Tag>
            ))}
            {isAll && (
              <Tag tone="purple" style={{ fontSize: 11 }}>
                Unified: {projects.map((p) => p.name).join(' + ')}
              </Tag>
            )}
          </div>
        </div>
        <div className="row">
          <Button onClick={() => openDay(now)}>Today ({formatShort(now)})</Button>
          <Button variant="dark" onClick={() => navigate('/tasks')}>
            Open task board
          </Button>
        </div>
      </div>

      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((d, i) => (
          <div key={d} className={cn('cal-head', i >= 5 && 'weekend')}>
            {d}
          </div>
        ))}
      </div>

      <div className="cal-grid">
        {cells.map((cell) => {
          const dayTasks = cell.inMonth ? (byDate.get(cell.date) ?? []) : [];
          const isToday = cell.date === now;
          return (
            <button
              key={cell.date}
              type="button"
              className={cn(
                'cal-cell',
                !cell.inMonth && 'faded',
                isToday && 'today',
                selected === cell.date && 'selected',
              )}
              onClick={() => openDay(cell.date)}
              aria-label={`${formatShort(cell.date)}: ${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}`}
            >
              <div className="cal-num-row">
                <span className="cal-num">{cell.day}</span>
                {!cell.inMonth && (
                  <span className="cal-out-month">
                    {monthName(parseDate(cell.date).getMonth()).slice(0, 3)}
                  </span>
                )}
                {isToday && (
                  <Tag tone="klein" style={{ fontSize: 9, padding: '1px 7px' }}>
                    Today
                  </Tag>
                )}
                {dayTasks.length > 0 && (
                  <span className="cal-count">
                    {dayTasks.length} {dayTasks.length === 1 ? 'task' : 'tasks'}
                  </span>
                )}
              </div>
              <div
                className="cal-events"
                data-count={dayTasks.length > 0 ? `${dayTasks.length}•` : ''}
              >
                {dayTasks.slice(0, MAX_CHIPS).map((task) => (
                  <div
                    key={task.id}
                    className={cn(
                      'cal-ev',
                      STATUS_CHIP[task.status],
                      isAll && isAltProject(task.projectId) && 'alt-project',
                    )}
                    title={`${TASK_STATUS_LABEL[task.status]} · due ${formatShort(dayKey(task.dueDate))}`}
                  >
                    <span className="cal-ev-dot" />
                    <span>
                      {isAll ? `[${shortName(task.projectId)}] ` : ''}
                      {task.title}
                    </span>
                  </div>
                ))}
                {dayTasks.length > MAX_CHIPS && (
                  <div className="cal-more">+{dayTasks.length - MAX_CHIPS} more, click to view</div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {!isLoading && monthTasks.length === 0 && (
        <div className="cal-empty" role="status">
          <span>
            Nothing due in {monthName(month.month)} {month.year}.
          </span>
          {nextDue && (
            <Button onClick={() => goToMonth(nextDue)}>
              Go to {monthName(parseDate(nextDue).getMonth())} ({formatShort(nextDue)})
            </Button>
          )}
        </div>
      )}

      {selected && (
        <CalendarDayModal
          date={selected}
          tasks={byDate.get(selected) ?? []}
          onClose={() => setSelected(null)}
        />
      )}
    </Panel>
  );
}

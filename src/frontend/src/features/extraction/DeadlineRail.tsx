import { useNavigate } from 'react-router-dom';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useMemberLookup } from '@/hooks/useWorkspace';
import { cn } from '@/utils/cn';
import { monthName, parseDate } from '@/utils/date';
import { type DeadlineItem, dueTag, groupByDeadline, relativeDeadline } from './logic';

/**
 * Tasks the AI found in the summarized chat, laid out by due date so the nearest deadline reads
 * first. Managers see every task; members see only their own.
 */
export function DeadlineRail({ items }: { items: DeadlineItem[] }) {
  const navigate = useNavigate();
  const { isManager, member } = useRole();
  const memberById = useMemberLookup();
  const tasks = isManager ? items : items.filter((t) => t.assigneeId === member.id);
  const groups = groupByDeadline(tasks);

  const reviewState = (task: DeadlineItem) => {
    if (isManager) {
      return task.confirmed
        ? { label: 'Confirmed', tone: 'green' as const }
        : { label: 'Needs your review', tone: 'klein' as const };
    }
    return task.memberReady
      ? { label: 'Accepted', tone: 'green' as const }
      : { label: 'Waiting for you', tone: 'klein' as const };
  };

  return (
    <section className="deadline-rail" aria-labelledby="deadline-rail-title">
      <div className="summary-section-head">
        <h3 id="deadline-rail-title">
          {isManager ? 'Deadlines from the chat' : 'Your deadlines from the chat'}
        </h3>
        {tasks.length > 0 && (
          <span className="summary-section-count">
            {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
          </span>
        )}
      </div>

      {groups.length === 0 && (
        <p className="summary-empty">
          {isManager
            ? 'No tasks were found in these messages. Summarize new messages to look again.'
            : 'Nothing from the chat is assigned to you right now.'}
        </p>
      )}

      {groups.length > 0 && (
        <ol className="deadline-list">
          {groups.map((group) => {
            const tone = dueTag(group.dueDate).tone;
            const date = group.dueDate ? parseDate(group.dueDate) : null;
            return (
              <li key={group.dueDate ?? 'none'} className={cn('deadline-group', `is-${tone}`)}>
                <div className="deadline-date" aria-hidden="true">
                  {date ? (
                    <>
                      <span className="deadline-day">{date.getDate()}</span>
                      <span className="deadline-month">
                        {monthName(date.getMonth()).slice(0, 3)}
                      </span>
                    </>
                  ) : (
                    <Icon name="alert" size={18} />
                  )}
                </div>
                <div className="deadline-body">
                  <p className="deadline-when">
                    {group.dueDate ? relativeDeadline(group.dueDate) : 'No deadline in the chat'}
                    <span className="sr-only">
                      {date && `, ${monthName(date.getMonth())} ${date.getDate()}`}
                    </span>
                  </p>
                  <ul className="deadline-tasks">
                    {group.tasks.map((task) => {
                      const assignee = memberById(task.assigneeId);
                      const state = reviewState(task);
                      return (
                        <li key={task.id} className="deadline-task">
                          <span className="deadline-task-title">{task.title}</span>
                          <span className="deadline-task-meta">
                            <span className="deadline-assignee">
                              <Avatar member={assignee} />
                              <span className={cn(!assignee && 'is-unassigned')}>
                                {assignee?.name ?? 'No one assigned'}
                              </span>
                            </span>
                            <Tag tone={state.tone}>{state.label}</Tag>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {tasks.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="deadline-review-btn"
          onClick={() => navigate('/extraction')}
        >
          {isManager ? 'Review tasks' : 'Open my tasks'}
        </Button>
      )}
    </section>
  );
}

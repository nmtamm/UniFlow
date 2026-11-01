import { type ReactNode, useRef } from 'react';
import { Avatar, Button, EmptyState, Icon, Panel, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
import { formatShort, parseDate } from '@/utils/date';
import { DateBadge } from './DateBadge';
import { byDueDate } from './logic';
import { useExtractedTaskActions, useVisibleExtractedTasks } from './useExtraction';

/**
 * The review list. Managers check each AI candidate and confirm it one by one; the assignee then
 * accepts it (or asks for an adjustment) before it moves to the task board.
 */
export function ExtractedTaskList() {
  const { isManager, member } = useRole();
  const { tasks, isLoading } = useVisibleExtractedTasks();

  const sorted = [...tasks].sort(byDueDate);
  const waitingOnMe = sorted.filter((t) => (isManager ? !t.confirmed : !t.memberReady));
  const done = sorted.filter((t) => (isManager ? t.confirmed : t.memberReady));

  return (
    <Panel className="extracted-task-card">
      <header className="ext-head">
        <h2 className="ext-heading">
          {isManager ? 'Review the tasks the AI found' : `My extracted tasks (${member.name})`}
        </h2>
      </header>

      {isLoading && <div className="text-muted">Loading…</div>}
      {!isLoading && tasks.length === 0 && (
        <EmptyState title="No tasks found">
          {isManager
            ? 'No tasks were found in the messages since the last extraction.'
            : 'No extracted tasks are assigned to you in this view.'}
        </EmptyState>
      )}

      {waitingOnMe.length > 0 && (
        <TaskGroup
          title={isManager ? 'Needs your review' : 'Waiting for you'}
          count={waitingOnMe.length}
        >
          {waitingOnMe.map((task) =>
            isManager ? (
              <ManagerCard key={task.id} task={task} />
            ) : (
              <MemberCard key={task.id} task={task} />
            ),
          )}
        </TaskGroup>
      )}

      {done.length > 0 && (
        <TaskGroup title={isManager ? 'Waiting for the assignee' : 'Accepted'} count={done.length}>
          {done.map((task) =>
            isManager ? (
              <ManagerCard key={task.id} task={task} />
            ) : (
              <MemberCard key={task.id} task={task} />
            ),
          )}
        </TaskGroup>
      )}
    </Panel>
  );
}

function TaskGroup({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="ext-group">
      <div className="summary-section-head">
        <h3>{title}</h3>
        <span className="summary-section-count">
          {count} {count === 1 ? 'task' : 'tasks'}
        </span>
      </div>
      <ul className="ext-list">{children}</ul>
    </section>
  );
}

function ManagerCard({ task }: { task: ExtractedTask }) {
  const members = useScopeMembers();
  const memberOf = useMemberLookup();
  const { setAssignee, setConfirmed, setDueDate, discardTask } = useExtractedTaskActions();
  const showToast = useToast();
  const recommended = memberOf(task.recommendedAssigneeId);
  const assignee = memberOf(task.assigneeId);

  const reassign = (value: string) => {
    const assigneeId = value || null;
    setAssignee.mutate(
      { id: task.id, assigneeId },
      {
        onSuccess: () =>
          showToast(
            assigneeId
              ? `Reassigned "${task.title}" to ${memberOf(assigneeId)?.name}.`
              : `"${task.title}" is now unassigned.`,
            'info',
          ),
      },
    );
  };

  const changeDueDate = (value: string) => {
    const dueDate = value || null;
    setDueDate.mutate(
      { id: task.id, dueDate },
      {
        onSuccess: () =>
          showToast(
            dueDate
              ? `Updated deadline for "${task.title}" to ${dueDate}.`
              : `Cleared deadline for "${task.title}".`,
            'info',
          ),
      },
    );
  };

  const confirm = () => {
    if (!task.assigneeId) {
      showToast('Please select an assignee before confirming this task.', 'warn');
      return;
    }
    setConfirmed.mutate(task, {
      onSuccess: () =>
        showToast(`Confirmed "${task.title}". It now waits for the assignee to accept.`, 'success'),
    });
  };

  const discard = () =>
    discardTask.mutate(task.id, {
      onSuccess: () => showToast(`Discarded candidate task "${task.title}".`, 'info'),
    });

  return (
    <li className={cn('ext-card', task.confirmed && 'is-confirmed')}>
      <div className="ext-card-body">
        <DateBadge dueDate={task.dueDate} />
        <div className="ext-main">
          <span className="ext-title">{task.title}</span>
          <p className="ext-desc">{task.description}</p>
          {recommended && !task.confirmed && task.assigneeId !== recommended.id && (
            <p className="ext-why">
              <Icon name="sparkles" size={13} />
              <span>AI suggested {recommended.name}</span>
            </p>
          )}
        </div>
      </div>

      {task.confirmed ? (
        <div className="ext-card-foot">
          <span className="ext-status is-waiting">
            <Avatar member={assignee} />
            Waiting for {assignee?.name ?? 'the assignee'} to accept
            <Icon name="clock" size={13} />
          </span>
        </div>
      ) : (
        <div className="ext-card-foot">
          <div className="ext-fields">
            <label className={cn('ext-field', !task.assigneeId && 'is-missing')}>
              <span>Assignee</span>
              <select
                className="ext-input"
                aria-label={`Assignee for ${task.title}`}
                value={task.assigneeId ?? ''}
                onChange={(e) => reassign(e.target.value)}
              >
                <option value="">Choose a member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!task.assigneeId && <em>No assignee in the chat</em>}
            </label>
            <div className={cn('ext-field', !task.dueDate && 'is-missing')}>
              <span>Deadline</span>
              <DateField
                value={task.dueDate}
                label={`Due date for ${task.title}`}
                onChange={changeDueDate}
              />
              {!task.dueDate && <em>No deadline in the chat</em>}
            </div>
          </div>
          <div className="ext-actions">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Discard ${task.title}`}
              onClick={discard}
            >
              Discard
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon="check"
              aria-label={`Confirm ${task.title}`}
              title={task.assigneeId ? undefined : 'Choose an assignee first'}
              disabled={!task.assigneeId}
              onClick={confirm}
            >
              Confirm
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function MemberCard({ task }: { task: ExtractedTask }) {
  const { setReady } = useExtractedTaskActions();
  const { openModal } = useModals();
  const showToast = useToast();

  const accept = () =>
    setReady.mutate(task, {
      onSuccess: () =>
        showToast(
          task.memberReady
            ? `Moved "${task.title}" back to waiting.`
            : task.confirmed
              ? 'Task accepted by both manager and assignee! Moved to the Task Board (To do).'
              : `Accepted "${task.title}". It moves to the board once your manager confirms it.`,
          'success',
        ),
    });

  return (
    <li className={cn('ext-card', task.memberReady && 'is-confirmed')}>
      <div className="ext-card-body">
        <DateBadge dueDate={task.dueDate} />
        <div className="ext-main">
          <span className="ext-title">{task.title}</span>
          <p className="ext-desc">{task.description}</p>
        </div>
      </div>
      <div className="ext-card-foot">
        <span className="ext-status">
          {task.confirmed && <Tag tone="green">Confirmed by your manager</Tag>}
        </span>
        <div className="ext-actions">
          {task.memberReady ? (
            <Button size="sm" variant="ghost" onClick={accept}>
              Undo accept
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  openModal({
                    id: 'taskDivision',
                    feedbackNote: `Requesting deadline/scope adjustment on "${task.title}": `,
                  })
                }
              >
                Ask for a change
              </Button>
              <Button size="sm" variant="primary" icon="check" onClick={accept}>
                Accept task
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Shows the date as "Oct 17, 2026" instead of the browser's locale-dependent mm/dd/yyyy box, and
 * opens the native calendar on click.
 */
function DateField({
  value,
  label,
  onChange,
}: {
  value: string | null;
  label: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    const input = inputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  };

  return (
    <div className="ext-date">
      <button
        type="button"
        className="ext-input ext-date-btn"
        aria-label={label}
        onClick={openPicker}
      >
        <Icon name="calendar" size={14} />
        <span>
          {value ? `${formatShort(value)}, ${parseDate(value).getFullYear()}` : 'Set a deadline'}
        </span>
      </button>
      <input
        ref={inputRef}
        type="date"
        className="ext-date-native"
        tabIndex={-1}
        aria-hidden="true"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

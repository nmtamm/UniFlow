import { useEffect, useState, type ReactNode } from 'react';
import { Avatar, Button, DateInput, EmptyState, Icon, Panel, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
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
  const { setConfirmed, discardTask, updateTask } = useExtractedTaskActions();
  const showToast = useToast();

  const [isEditing, setIsEditing] = useState(false);
  const [description, setDescription] = useState(task.description);
  const [assigneeId, setAssigneeId] = useState<string | null>(task.assigneeId);
  const [dueDate, setDueDate] = useState<string | null>(task.dueDate);

  useEffect(() => {
    if (!isEditing) {
      setDescription(task.description);
      setAssigneeId(task.assigneeId);
      setDueDate(task.dueDate);
    }
  }, [task.description, task.assigneeId, task.dueDate, isEditing]);

  const currentAssigneeId = isEditing ? assigneeId : task.assigneeId;
  const currentDueDate = isEditing ? dueDate : task.dueDate;
  const currentAssignee = memberOf(currentAssigneeId);

  const cancelEdit = () => {
    setDescription(task.description);
    setAssigneeId(task.assigneeId);
    setDueDate(task.dueDate);
    setIsEditing(false);
  };

  const saveEdit = () => {
    updateTask.mutate(
      {
        id: task.id,
        description: description.trim(),
        assigneeId,
        dueDate,
      },
      {
        onSuccess: () => {
          showToast(`Updated task "${task.description}".`, 'success');
          setIsEditing(false);
        },
        onError: () => {
          showToast('Failed to update task details.', 'warn');
        },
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
        showToast(`Confirmed "${task.description}". It now waits for the assignee to accept.`, 'success'),
    });
  };

  const discard = () =>
    discardTask.mutate(task.id, {
      onSuccess: () => showToast(`Discarded candidate task "${task.description}".`, 'info'),
    });

  return (
    <li className={cn('ext-card', task.confirmed && 'is-confirmed', isEditing && 'is-editing')}>
      <div className="ext-card-body">
        <DateBadge dueDate={currentDueDate} />
        <div className="ext-main">
          {isEditing ? (
            <div className="ext-edit-form">
              <label className="ext-field">
                <span>Task Description</span>
                <textarea
                  rows={3}
                  className="ext-input ext-edit-textarea"
                  aria-label={`Edit description for ${task.description}`}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Task description"
                />
              </label>
            </div>
          ) : (
            <>
              <p className="ext-desc">{task.description}</p>
            </>
          )}
        </div>
      </div>

      {task.confirmed ? (
        <div className="ext-card-foot">
          <span className="ext-status is-waiting">
            <Avatar member={currentAssignee} />
            Waiting for {currentAssignee?.name ?? 'the assignee'} to accept
            <Icon name="clock" size={13} />
          </span>
          <div className="ext-actions">
            {isEditing ? (
              <>
                <Button size="sm" variant="ghost" onClick={cancelEdit}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon="check"
                  disabled={updateTask.isPending}
                  onClick={saveEdit}
                >
                  Save
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                icon="edit"
                aria-label={`Edit ${task.description}`}
                onClick={() => setIsEditing(true)}
              >
                Edit
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="ext-card-foot">
          <div className="ext-fields">
            <label className={cn('ext-field', !currentAssigneeId && 'is-missing')}>
              <span>Assignee</span>
              <select
                className="ext-input"
                aria-label={`Assignee for ${task.description}`}
                disabled={!isEditing}
                value={currentAssigneeId ?? ''}
                onChange={(e) => setAssigneeId(e.target.value || null)}
              >
                <option value="">Choose a member</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!currentAssigneeId && <em>No assignee in the chat</em>}
            </label>
            <div className={cn('ext-field', !currentDueDate && 'is-missing')}>
              <span>Deadline</span>
              <DateInput
                className="ext-input"
                disabled={!isEditing}
                value={currentDueDate}
                label={`Due date for ${task.description}`}
                placeholder="Set a deadline"
                onChange={(val) => setDueDate(val || null)}
              />
              {!currentDueDate && <em>No deadline in the chat</em>}
            </div>
          </div>
          <div className="ext-actions">
            {isEditing ? (
              <>
                <Button size="sm" variant="ghost" onClick={cancelEdit}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon="check"
                  disabled={updateTask.isPending}
                  onClick={saveEdit}
                >
                  Save
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="edit"
                  aria-label={`Edit ${task.description}`}
                  onClick={() => setIsEditing(true)}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Discard ${task.description}`}
                  onClick={discard}
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon="check"
                  aria-label={`Confirm ${task.description}`}
                  title={task.assigneeId ? undefined : 'Choose an assignee first'}
                  disabled={!task.assigneeId}
                  onClick={confirm}
                >
                  Confirm
                </Button>
              </>
            )}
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
            ? `Moved "${task.description}" back to waiting.`
            : task.confirmed
              ? 'Task accepted by both manager and assignee! Moved to the Task Board (To do).'
              : `Accepted "${task.description}". It moves to the board once your manager confirms it.`,
          'success',
        ),
    });

  return (
    <li className={cn('ext-card', task.memberReady && 'is-confirmed')}>
      <div className="ext-card-body">
        <DateBadge dueDate={task.dueDate} />
        <div className="ext-main">
          <span className="ext-title">{task.description}</span>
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
                    feedbackNote: `Requesting deadline/scope adjustment on "${task.description}": `,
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

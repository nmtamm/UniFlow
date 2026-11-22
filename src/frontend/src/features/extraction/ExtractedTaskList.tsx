import { useEffect, useState, type ReactNode } from 'react';
import { Button, DateInput, EmptyState, Panel } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMembers, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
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
  const { isManager } = useRole();
  const { tasks, isLoading, isError } = useVisibleExtractedTasks();
  const sorted = [...tasks].sort(byDueDate);

  return (
    <Panel className="extracted-task-card">
      <header className="ext-head">
        <h2 className="ext-heading">Review the tasks the AI found</h2>
      </header>
      {!isManager && (
        <EmptyState title="Select a project to review candidates">
          Approved assignments are available on the task board.
        </EmptyState>
      )}
      {isLoading && <div className="text-muted">Loading…</div>}
      {isError && <p role="alert">Could not load the extraction candidates.</p>}
      {isManager && !isLoading && !isError && tasks.length === 0 && (
        <EmptyState title="No tasks waiting for review" />
      )}
      {sorted.length > 0 && (
        <TaskGroup title="Needs your review" count={sorted.length}>
          {sorted.map((task) => (
            <ManagerCard key={task.id} task={task} />
          ))}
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
  const { data: members = [] } = useMembers(task.projectId);
  const { setConfirmed, discardTask, updateTask } = useExtractedTaskActions();
  const showToast = useToast();

  // Purpose selection
  const purposes = useScopePurposes(task.projectId);
  const purpose = purposes.find(({ id }) => id === task.purpose_id);
  const [purposeId, setPurposeId] = useState<number | null>(task.purpose_id);

  // Sprint selection
  const sprints = useScopeSprints(task.projectId);
  const sprint = sprints.find(({ id }) => id === task.sprint_id);
  const [sprintId, setSprintId] = useState<number | null>(task.sprint_id);

  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [assigneeId, setAssigneeId] = useState<number | null>(task.assigneeId);
  const [dueDate, setDueDate] = useState<string | null>(task.dueDate);

  useEffect(() => {
    if (!isEditing) {
      setTitle(task.title);
      setDescription(task.description);
      setAssigneeId(task.assigneeId);
      setDueDate(task.dueDate);
      setPurposeId(task.purpose_id);
      setSprintId(task.sprint_id);
    }
  }, [
    task.title,
    task.description,
    task.assigneeId,
    task.dueDate,
    task.purpose_id,
    task.sprint_id,
    isEditing,
  ]);

  const currentAssigneeId = isEditing ? assigneeId : task.assigneeId;
  const currentDueDate = isEditing ? dueDate : task.dueDate;
  const cancelEdit = () => {
    setTitle(task.title);
    setDescription(task.description);
    setAssigneeId(task.assigneeId);
    setDueDate(task.dueDate);
    setPurposeId(task.purpose_id);
    setSprintId(task.sprint_id);
    setIsEditing(false);
  };

  const saveEdit = () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      showToast('Task title cannot be empty.', 'warn');
      return;
    }
    updateTask.mutate(
      {
        id: task.id,
        title: trimmedTitle,
        description: description.trim(),
        assigneeId,
        dueDate,
        purpose_id: purposeId,
        sprint_id: sprintId,
      },
      {
        onSuccess: () => {
          showToast(`Saved changes to "${trimmedTitle}".`, 'success');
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
        showToast(`Confirmed "${task.title}". It now waits for the assignee to accept.`, 'success'),
      onError: (error) => showToast(`Failed to confirm task: ${error.message}`, 'warn'),
    });
  };

  const discard = () =>
    discardTask.mutate(task.id, {
      onSuccess: () => showToast(`Discarded candidate task "${task.title}".`, 'info'),
    });
  return (
    <li className={cn('ext-card', isEditing && 'is-editing')}>
      <div className="ext-card-body">
        <DateBadge dueDate={currentDueDate} />
        <div className="ext-main">
          {isEditing ? (
            <div className="ext-edit-form">
              <label className="ext-field">
                <span>Task Title</span>
                <input
                  type="text"
                  className="ext-input ext-edit-input"
                  aria-label={`Edit title for ${task.title}`}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Task title"
                />
              </label>
              <label className="ext-field">
                <span>Task Description</span>
                <textarea
                  rows={3}
                  className="ext-input ext-edit-textarea"
                  aria-label={`Edit description for ${task.title}`}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Task description"
                />
              </label>
            </div>
          ) : (
            <>
              <span className="ext-title">
                {task.title.trim().charAt(0).toUpperCase() + task.title.trim().slice(1)}
              </span>
              <p className="ext-desc">{task.description}</p>
            </>
          )}
        </div>
      </div>

      <div className="ext-card-foot">
        <div className="ext-fields">
          <label className={cn('ext-field', !currentAssigneeId && 'is-missing')}>
            <span>Assignee</span>
            <select
              className="ext-input"
              aria-label={`Assignee for ${task.title}`}
              disabled={!isEditing}
              value={currentAssigneeId ?? ''}
              onChange={(e) => setAssigneeId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Select an assignee</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName || m.name || `Member #${m.id}`}
                </option>
              ))}
            </select>
            {!currentAssigneeId && <em>No assignee in the chat</em>}
          </label>
          <label className={cn('ext-field', !purpose && 'is-missing')}>
            <span>Purpose</span>
            <select
              value={purposeId ?? ''}
              disabled={!isEditing}
              onChange={(e) => setPurposeId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No purpose</option>

              {purposes.map((purpose) => (
                <option key={purpose.id} value={purpose.id}>
                  {purpose.description}
                </option>
              ))}
            </select>
            {!purpose && <em>No purpose in the chat</em>}
          </label>
          <label className={cn('ext-field', !sprint && 'is-missing')}>
            <span>Sprint</span>
            <select
              value={sprintId ?? ''}
              disabled={!isEditing}
              onChange={(e) => setSprintId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">No sprint</option>
              {sprints.map((sprint) => (
                <option key={sprint.id} value={sprint.id}>
                  {sprint.name}
                </option>
              ))}
            </select>
            {!sprint && <em>No sprint in the chat</em>}
          </label>
          <div className={cn('ext-field', !currentDueDate && 'is-missing')}>
            <span>Deadline</span>
            <DateInput
              className="ext-input"
              disabled={!isEditing}
              value={currentDueDate}
              label={`Due date for ${task.title}`}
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
                disabled={!title.trim() || updateTask.isPending}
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
                aria-label={`Edit ${task.title}`}
                onClick={() => setIsEditing(true)}
              >
                Edit
              </Button>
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
                disabled={!task.assigneeId || setConfirmed.isPending}
                onClick={confirm}
              >
                Confirm
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, Icon, Panel, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import { queryKeys } from '@/services/api';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
import { ConfirmAllButton } from './ExtractionActions';
import { dueTag } from './logic';
import { useExtractedTaskActions, useVisibleExtractedTasks } from './useExtraction';

/** The review list: manager confirms and reassigns, member confirms readiness. */
export function ExtractedTaskList() {
  const { isManager, member } = useRole();
  const { tasks, isLoading } = useVisibleExtractedTasks();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const [isExtracting, setIsExtracting] = useState(false);

  const hasAmbiguity = tasks.some((t) => !t.assigneeId || !t.dueDate);

  const handleExtractNewTasks = () => {
    setIsExtracting(true);
    setTimeout(() => {
      setIsExtracting(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
      showToast('AI Task Extraction completed! Staged new candidate tasks for review.', 'success');
    }, 600);
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.extractedTasks });
    showToast('Extracted tasks refreshed from server.', 'info');
  };

  return (
    <Panel className="extracted-task-card">
      <div
        className="row-between"
        style={{ marginBottom: 14, alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
      >
        <button
          type="button"
          className={cn('summary-title-btn', tasks.length > 0 && 'has-unread')}
          onClick={handleExtractNewTasks}
          disabled={isExtracting}
          title={
            isManager
              ? 'Click to run AI task extraction on recent conversation messages'
              : 'Click to refresh your assigned extracted tasks'
          }
        >
          <div className="summary-title-bubble">
            <Icon
              name="planningList"
              size={24}
              className={cn(isExtracting && 'summary-icon-spin')}
            />
          </div>
          <span className="summary-title-text">
            {isManager ? 'Extract new tasks' : `My extracted tasks (${member.name})`}
          </span>
          {isExtracting ? (
            <span className="summary-title-badge">Extracting…</span>
          ) : (
            <span
              className="summary-title-badge"
              style={{ background: 'rgba(67, 97, 238, 0.1)', color: 'var(--primary)' }}
            >
              AI
            </span>
          )}
        </button>

        {isManager && tasks.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <ConfirmAllButton size="xs" />
          </div>
        )}
      </div>

      {isManager && hasAmbiguity && (
        <div className="ambiguity-callout" role="alert">
          <Icon name="alert" size={16} />
          <span>
            LLM flagged ambiguous metadata (missing assignee or deadline). Please review and set fields before dispatching.
          </span>
        </div>
      )}

      {isLoading && <div className="text-muted">Loading…</div>}
      {!isLoading && tasks.length === 0 && (
        <EmptyState title="No extracted tasks detected">
          {isManager
            ? 'No actionable tasks detected in message stream since checkpoint.'
            : 'No extracted tasks are assigned to you in this view.'}
        </EmptyState>
      )}
      {tasks.map((task) =>
        isManager ? (
          <ManagerRow key={task.id} task={task} />
        ) : (
          <MemberRow key={task.id} task={task} />
        ),
      )}

      <div className="card-bottom-footer">
        <span className="text-muted" style={{ fontSize: 12 }}>
          {tasks.length > 0
            ? `${tasks.length} candidate tasks in review queue`
            : '0 candidate tasks in queue'}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          disabled={tasks.length === 0}
          onClick={handleRefresh}
          title={tasks.length === 0 ? 'No extracted tasks to refresh' : 'Refresh extracted tasks list'}
        >
          Refresh
        </Button>
      </div>
    </Panel>
  );
}

function ManagerRow({ task }: { task: ExtractedTask }) {
  const members = useScopeMembers();
  const memberOf = useMemberLookup();
  const { setAssignee, setConfirmed, setDueDate, discardTask } = useExtractedTaskActions();
  const showToast = useToast();
  const due = dueTag(task.dueDate);
  const recommended = memberOf(task.recommendedAssigneeId);

  const isFrozen = task.confirmed && !task.memberReady;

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

  const handleDueDateChange = (value: string) => {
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

  const handleConfirm = () => {
    if (!task.assigneeId) {
      showToast('Please select an assignee before confirming this task.', 'warn');
      return;
    }
    setConfirmed.mutate(task, {
      onSuccess: () =>
        showToast(
          `Confirmed "${task.title}". Task is temporarily frozen awaiting assignee feedback.`,
          'success',
        ),
    });
  };

  return (
    <div className={cn('ext-row', task.confirmed && 'is-confirmed', isFrozen && 'is-frozen')}>
      <div className="ext-main">
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span className="ext-title">{task.title}</span>
          <Tag tone="green">
            AI match: {task.fitScore}% ({recommended?.name ?? 'n/a'})
          </Tag>
          {!task.assigneeId && <Tag tone="amber">⚠️ Ambiguous Assignee</Tag>}
          {!task.dueDate && <Tag tone="amber">⚠️ Missing Deadline</Tag>}
          {isFrozen && <Tag tone="amber">⏳ Frozen · Awaiting assignee feedback</Tag>}
        </div>
        <div className="ext-desc">{task.description}</div>
      </div>
      <div className="ext-side">
        <select
          className={cn('assignee-select', !task.assigneeId && 'unassigned')}
          aria-label={`Assignee for ${task.title}`}
          value={task.assigneeId ?? ''}
          onChange={(e) => reassign(e.target.value)}
          disabled={task.confirmed}
          title={task.confirmed ? 'Task is confirmed' : 'Select assignee'}
        >
          <option value="">{task.assigneeId ? 'Unassigned' : '⚠️ Select assignee...'}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>

        {task.dueDate ? (
          <Tag tone={due.tone}>{due.label}</Tag>
        ) : null}

        <input
          type="date"
          className="date-input"
          aria-label={`Due date for ${task.title}`}
          value={task.dueDate ?? ''}
          onChange={(e) => handleDueDateChange(e.target.value)}
          disabled={task.confirmed}
          title={task.confirmed ? 'Task is confirmed' : 'Set or adjust task deadline'}
        />

        {!task.confirmed ? (
          <Button
            size="xs"
            variant="primary"
            aria-label={`Confirm ${task.title}`}
            title={!task.assigneeId ? 'Assign a member before confirming' : 'Confirm task and freeze until assignee feedback'}
            disabled={!task.assigneeId}
            onClick={handleConfirm}
          >
            Confirm
          </Button>
        ) : (
          <Button
            size="xs"
            variant="ghost"
            disabled
            className="btn-frozen"
            aria-label={`Frozen ${task.title}`}
            title="Task is temporarily frozen until receiving assignee feedback"
          >
            ⏳ Awaiting feedback
          </Button>
        )}

        <button
          type="button"
          className="discard-btn"
          aria-label={`Discard ${task.title}`}
          title="Discard candidate task from extraction queue"
          onClick={() =>
            discardTask.mutate(task.id, {
              onSuccess: () => showToast(`Discarded candidate task "${task.title}".`, 'info'),
            })
          }
        >
          ✕ Discard
        </button>
      </div>
    </div>
  );
}

function MemberRow({ task }: { task: ExtractedTask }) {
  const { setReady } = useExtractedTaskActions();
  const { openModal } = useModals();
  const showToast = useToast();
  const due = dueTag(task.dueDate);

  return (
    <div className={cn('ext-row', task.memberReady ? 'ready' : 'pending')}>
      <div className="ext-main">
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span className="ext-title">{task.title}</span>
          <Tag tone="klein">AI fit: {task.fitScore}%</Tag>
          {task.dueDate ? (
            <Tag tone={due.tone}>{due.label}</Tag>
          ) : (
            <Tag tone="amber">No deadline set</Tag>
          )}
          {task.confirmed && (
            <Tag tone="amber">Manager confirmed · Awaiting your acceptance</Tag>
          )}
        </div>
        <div className="ext-desc">{task.description}</div>
      </div>
      <div className="ext-side">
        <Button
          size="xs"
          variant="primary"
          onClick={() =>
            setReady.mutate(task, {
              onSuccess: () =>
                showToast(
                  task.confirmed
                    ? `Task accepted by both manager and assignee! Moved to the Task Board (TODO).`
                    : `Confirmed readiness for "${task.title}"!`,
                  'success',
                ),
            })
          }
        >
          Confirm readiness
        </Button>
        <Button
          size="xs"
          onClick={() =>
            openModal({
              id: 'taskDivision',
              feedbackNote: `Requesting deadline/scope adjustment on "${task.title}": `,
            })
          }
        >
          Request adjustment
        </Button>
      </div>
    </div>
  );
}

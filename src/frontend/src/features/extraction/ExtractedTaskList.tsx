import { Button, EmptyState, Icon, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { useMemberLookup, useScopeMembers } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
import { AutoAssignButton, ConfirmAllButton } from './ExtractionActions';
import { dueTag } from './logic';
import { useExtractedTaskActions, useVisibleExtractedTasks } from './useExtraction';

/** The review list: manager confirms and reassigns, member confirms readiness. */
export function ExtractedTaskList() {
  const { isManager, member } = useRole();
  const { tasks, isLoading } = useVisibleExtractedTasks();

  const pending = isManager
    ? tasks.filter((t) => !t.confirmed).length
    : tasks.filter((t) => !t.memberReady).length;
  const done = tasks.length - pending;

  return (
    <section>
      <div
        className="row-between"
        style={{ marginBottom: 12, alignItems: 'center', flexWrap: 'wrap', gap: 8 }}
      >
        <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
          <span className="section-label">
            {isManager
              ? 'Extracted project tasks'
              : `My extracted tasks (${member.name})`}
          </span>
          <span className="text-muted" style={{ fontSize: 12, fontWeight: 600 }}>
            {isManager
              ? `${pending} pending · ${done} confirmed`
              : `${pending} awaiting your confirmation · ${done} ready`}
          </span>
        </div>
        {isManager && tasks.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <AutoAssignButton size="xs" />
            <ConfirmAllButton size="xs" />
          </div>
        )}
      </div>
      {isLoading && <div className="text-muted">Loading…</div>}
      {!isLoading && tasks.length === 0 && (
        <EmptyState title="No extracted tasks">
          {isManager
            ? 'Fetch messages and run an AI summary to extract tasks from this project.'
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
    </section>
  );
}

function ManagerRow({ task }: { task: ExtractedTask }) {
  const members = useScopeMembers();
  const memberOf = useMemberLookup();
  const { setAssignee, setConfirmed } = useExtractedTaskActions();
  const showToast = useToast();
  const due = dueTag(task.dueDate);
  const recommended = memberOf(task.recommendedAssigneeId);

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

  return (
    <div className={cn('ext-row', task.confirmed && 'is-confirmed')}>
      <button
        type="button"
        className="ext-check"
        aria-pressed={task.confirmed}
        aria-label={task.confirmed ? `Unconfirm ${task.title}` : `Confirm ${task.title}`}
        title="Confirm task to project board"
        onClick={() => setConfirmed.mutate(task)}
      >
        <Icon name="check" size={13} strokeWidth={3} />
      </button>
      <div className="ext-main">
        <div className="row">
          <span className="ext-title">{task.title}</span>
          <Tag tone="green">
            AI match: {task.fitScore}% ({recommended?.name ?? 'n/a'})
          </Tag>
        </div>
        <div className="ext-desc">{task.description}</div>
      </div>
      <div className="ext-side">
        <select
          className={cn('assignee-select', !task.assigneeId && 'unassigned')}
          aria-label={`Assignee for ${task.title}`}
          value={task.assigneeId ?? ''}
          onChange={(e) => reassign(e.target.value)}
        >
          <option value="">Unassigned</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <Tag tone={due.tone}>{due.label}</Tag>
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
        <div className="row">
          <span className="ext-title">{task.title}</span>
          <Tag tone="klein">AI fit: {task.fitScore}%</Tag>
          <Tag tone={due.tone}>{due.label}</Tag>
        </div>
        <div className="ext-desc">{task.description}</div>
      </div>
      <div className="ext-side">
        <Button
          size="xs"
          variant={task.memberReady ? 'green' : 'primary'}
          onClick={() =>
            setReady.mutate(task, {
              onSuccess: () =>
                showToast(
                  task.memberReady
                    ? `Marked "${task.title}" as pending review.`
                    : `Confirmed readiness for "${task.title}"!`,
                  'success',
                ),
            })
          }
        >
          {task.memberReady ? '✓ Ready confirmed' : 'Confirm readiness'}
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

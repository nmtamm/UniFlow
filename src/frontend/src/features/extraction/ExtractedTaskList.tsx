import { useState } from 'react';
import { Avatar, EmptyState, Icon, Panel, type IconName } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useMemberLookup, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
import { DateBadge } from './DateBadge';
import { ExtractedTaskModal } from './ExtractedTaskModal';
import { byDueDate } from './logic';
import { useVisibleExtractedTasks } from './useExtraction';

/**
 * The candidates waiting for a manager's review.
 *
 * The card is a preview and nothing else: clicking it opens the same modal every other task
 * opens in, which is where reading, editing, confirming and discarding happen. The card used
 * to carry its own inline edit form — a second way to change a task, with its own set of
 * fields, which is how the extracted attachments ended up with nowhere to appear.
 */
export function ExtractedTaskList() {
  const { isManager } = useRole();
  const { tasks, isLoading, isError } = useVisibleExtractedTasks();
  const [openId, setOpenId] = useState<number | null>(null);
  const sorted = [...tasks].sort(byDueDate);
  const openTask = tasks.find((task) => task.id === openId);

  return (
    <Panel className="extracted-task-card">
      <header className="ext-head">
        <h2 className="ext-heading">Review the tasks the AI found</h2>
        {sorted.length > 0 && (
          <span className="ext-count">
            {sorted.length} {sorted.length === 1 ? 'task' : 'tasks'} waiting
          </span>
        )}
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
        <ul className="ext-list">
          {sorted.map((task) => (
            <CandidateCard key={task.id} task={task} onOpen={() => setOpenId(task.id)} />
          ))}
        </ul>
      )}
      {openTask && <ExtractedTaskModal task={openTask} open onClose={() => setOpenId(null)} />}
    </Panel>
  );
}

/**
 * A candidate at a glance.
 *
 * The question a manager is answering down this list is "can I send this to someone yet?",
 * so the card leads with that: an amber rail when nobody is assigned, which is the only
 * thing that stops Confirm. The rest is the board card's own vocabulary — the deadline
 * badge, the assignee as an avatar, and field data as mono chips — so a candidate reads as
 * the draft of the board card it is about to become. A field the chat said nothing about is
 * a dashed chip, not a warning: most candidates arrive without a sprint, and that is fine.
 */
function CandidateCard({ task, onOpen }: { task: ExtractedTask; onOpen: () => void }) {
  const memberOf = useMemberLookup(task.projectId);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);
  const assignee = memberOf(task.assigneeId);
  const purpose = purposes.find(({ id }) => id === task.purpose_id);
  const sprint = sprints.find(({ id }) => id === task.sprint_id);
  const attachments = task.resources?.length ?? 0;
  const title = task.title.trim();
  const displayTitle = title.charAt(0).toUpperCase() + title.slice(1);
  const unassigned = task.assigneeId === null;

  return (
    <li className={cn('ext-card', unassigned && 'needs-assignee')}>
      <button type="button" className="ext-open" onClick={onOpen} aria-label={`Open ${title}`}>
        <div className="ext-card-body">
          {task.dueDate ? (
            <DateBadge dueDate={task.dueDate} />
          ) : (
            <span className="ext-date-empty" aria-hidden="true">
              –
            </span>
          )}

          <div className="ext-main">
            <span className="ext-title">{displayTitle}</span>
            {task.description && <p className="ext-desc">{task.description}</p>}
          </div>

          {/* Who it is for, where a board card already puts it. */}
          {unassigned ? (
            <span
              className="ext-assignee-empty"
              role="img"
              aria-label="Needs an assignee"
              title="Needs an assignee before it can be confirmed"
            >
              <Icon name="user" size={14} />
            </span>
          ) : (
            <Avatar member={assignee} />
          )}
        </div>

        <div className="ext-meta">
          <Chip icon="layers" value={purpose?.description} empty="No purpose" />
          <Chip icon="calendarRange" value={sprint?.name} empty="No sprint" />
          {attachments > 0 && (
            <span className="ext-chip is-link">
              <Icon name="paperclip" size={12} />
              <span>
                {attachments} {attachments === 1 ? 'attachment' : 'attachments'}
              </span>
            </span>
          )}
        </div>
      </button>
    </li>
  );
}

/** One field: its value, or a dashed placeholder saying the chat did not mention it. */
function Chip({
  icon,
  value,
  empty,
}: {
  icon: IconName;
  value: string | undefined;
  empty: string;
}) {
  return (
    <span className={cn('ext-chip', !value && 'is-empty')} title={value ?? empty}>
      <Icon name={icon} size={12} />
      <span>{value ?? empty}</span>
    </span>
  );
}

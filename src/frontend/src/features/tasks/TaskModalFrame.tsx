import type { ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Icon, Tag } from '@/components/ui';
import { useMemberLookup } from '@/hooks/useWorkspace';
import { cn } from '@/utils/cn';
import { formatLong } from '@/utils/date';
import { isDueUrgent, relativeDue, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import type { TaskView } from './taskView';
import './taskModal.css';

/** The one width every task opens at, whatever kind it is. */
export const TASK_MODAL_WIDTH = 880;

/**
 * The layout every task shares: header, the facts, and two columns.
 *
 * Left is what the task *is* — description, deadline, the field grid, and whatever editing
 * the caller allows. Right is what has been *said* about it — the feedback thread, the
 * review, the evaluation. Candidates, pending tasks and tasks in review all come through
 * here, so a field never moves or disappears just because the task changed status; only its
 * value or its editability does.
 */
export function TaskModalFrame({
  view,
  projectName,
  open,
  onClose,
  statusLabel,
  note,
  plan,
  aside,
  footer,
  busy,
  width = TASK_MODAL_WIDTH,
}: {
  view: TaskView;
  projectName?: string;
  open: boolean;
  onClose: () => void;
  /** Replaces the status tag, for a task whose status is not a board status yet. */
  statusLabel?: { label: string; tone: 'amber' | 'green' | 'ghost' | 'klein' | 'purple' };
  /** An extra tag beside the status, e.g. whether a pending task has been accepted. */
  note?: { label: string; tone: 'amber' | 'green' | 'ghost' | 'klein' | 'purple' };
  /** The editable region: purpose, sprint, links, and for a candidate its other fields. */
  plan?: ReactNode;
  /** The right column: feedback, review, evaluation. */
  aside?: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  /** Narrower for a task with no right column, so its lines stay readable. */
  width?: number;
}) {
  const memberOf = useMemberLookup(view.projectId);
  const assignee = memberOf(view.assigneeId);
  const urgent = isDueUrgent(view.dueDate, view.status);
  const tag = statusLabel ?? {
    label: view.status ? TASK_STATUS_LABEL[view.status] : 'Candidate',
    tone: view.status ? TASK_STATUS_TONE[view.status] : ('ghost' as const),
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon="fileText"
      maxWidth={width}
      title={view.title}
      badge={<Tag tone={tag.tone}>{tag.label}</Tag>}
      subtitle={
        // Where the task is, and nothing the grid below already says: a fact shown twice in
        // one dialog reads as two different fields, and is ambiguous to point at.
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono">#{view.id}</span>
          <span aria-hidden>·</span>
          <span>{projectName ?? `Project ${view.projectId}`}</span>
          {note && <Tag tone={note.tone}>{note.label}</Tag>}
        </span>
      }
      footer={footer}
    >
      <div className={cn('manage-layout', !aside && 'is-single')}>
        <div className="flex min-w-0 flex-col gap-4">
          {view.description ? (
            <p className="m-0 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line break-words">
              {view.description}
            </p>
          ) : (
            <p className="m-0 text-[13px] italic text-muted">No description.</p>
          )}

          <div
            className={cn(
              'flex items-center gap-3 rounded-xl border px-3.5 py-3',
              urgent
                ? 'bg-red-light border-red-border text-red'
                : 'bg-clay-surface border-border text-primary',
            )}
          >
            <Icon name="calendar" size={18} />
            <div className="flex flex-col">
              <span className="text-[15px] font-bold text-ink">
                {view.dueDate ? formatLong(view.dueDate) : 'No deadline yet'}
              </span>
              <span
                className={cn('text-[12.5px] font-semibold', urgent ? 'text-red' : 'text-muted')}
              >
                {relativeDue(view.dueDate, view.status) || 'Nothing scheduled'}
              </span>
            </div>
          </div>

          <dl className="m-0 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
            <Fact term="Assignee">
              {view.assigneeId === null ? (
                'Unassigned'
              ) : (
                <span className="flex items-center gap-1.5">
                  <Avatar member={assignee} />
                  {assignee?.fullName || assignee?.name || 'Unknown member'}
                  <span className="font-mono text-[12px] font-normal text-muted">
                    #{view.assigneeId}
                  </span>
                </span>
              )}
            </Fact>
            <Fact term="Purpose">{view.purpose ?? 'No purpose'}</Fact>
            <Fact term="Sprint">{view.sprint ?? 'No sprint'}</Fact>
            <Fact term="Personal">{view.isPersonal ? 'Yes' : 'No'}</Fact>
            {view.parentId !== null && (
              // A board task's parent is a task id. A candidate's is the reference the
              // extractor used to tie two proposals together in one batch, which is not an
              // id of anything yet — so it is not called one.
              <Fact term={view.kind === 'extracted' ? 'Parent reference' : 'Parent task'}>
                <span className="font-mono">
                  {view.kind === 'extracted' ? view.parentId : `#${view.parentId}`}
                </span>
              </Fact>
            )}
            {view.childId !== null && (
              <Fact term="Rework task">
                <span className="font-mono">#{view.childId}</span>
              </Fact>
            )}
          </dl>

          {plan}
        </div>

        {aside && <div className="manage-aside">{aside}</div>}
      </div>
      {busy && (
        <p role="status" className="m-0 mt-2 text-[12px] text-muted">
          Saving…
        </p>
      )}
    </Modal>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] font-semibold text-muted">{term}</dt>
      <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink break-words">{children}</dd>
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Icon, Tag, type IconName } from '@/components/ui';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { formatLong } from '@/utils/date';
import { isDueUrgent, relativeDue, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { ParentTaskSummary } from './ParentTaskSummary';
import type { TaskView } from './taskView';
import './taskModal.css';

/** The default width for a task with two columns. */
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
  parentTask,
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
  singleColumn = false,
}: {
  view: TaskView;
  parentTask?: Task;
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
  /** Stack the aside below the task details. */
  singleColumn?: boolean;
}) {
  const memberOf = useMemberLookup(view.projectId);
  const assignee = memberOf(view.assigneeId);
  const urgent = isDueUrgent(view.dueDate, view.status);
  const relative = relativeDue(view.dueDate, view.status);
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
          <span className="font-mono tabular-nums">#{view.id}</span>
          <span aria-hidden>·</span>
          <span>{projectName ?? `Project ${view.projectId}`}</span>
          {!view.isPersonal && (
            <>
              <span aria-hidden>·</span>
              <span>Team task</span>
            </>
          )}
          {note && <Tag tone={note.tone}>{note.label}</Tag>}
        </span>
      }
      footer={footer}
    >
      <div className={cn('manage-layout', (singleColumn || !aside) && 'is-single')}>
        <div className="left">
          {parentTask && (
            <ParentTaskSummary
              key={parentTask.id}
              task={parentTask}
              projectName={projectName}
              owner={memberOf(parentTask.assigneeId)}
            />
          )}
          {/*
            One card for what the task *is*. The three sections were three loose blocks on
            the dialog's surface, which read the description as stray text above the task
            rather than as the first thing the task says about itself.
          */}
          <div className="overview">
            <div className="ov-section">
              <p className="ov-label">
                <Icon name="menu" size={13} />
                Description
              </p>
              <TaskDescription text={view.description} />
            </div>

            <div className="ov-section">
              <div className={cn('due', urgent && 'urgent')}>
                <div className="due-icon">
                  <Icon name="calendar" size={17} />
                </div>
                <div>
                  <div className="due-date">
                    {view.dueDate ? formatLong(view.dueDate) : 'No deadline yet'}
                  </div>
                  <div className="due-rel">Deadline</div>
                </div>
                {/*
                  How far away the deadline is, as a tag rather than a second line: the date
                  is the fact, the countdown is a reading of it. `relativeDue` is empty when
                  there is no date at all, and reads "Completed" once the task is done.
                */}
                {relative && (
                  <Tag tone={view.status === 'done' ? 'green' : urgent ? 'red' : 'klein'}>
                    {relative}
                  </Tag>
                )}
              </div>
            </div>

            <div className="ov-section">
              <dl className="facts">
                <Fact term="Assignee" icon="user">
                  {view.assigneeId === null ? (
                    'Unassigned'
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Avatar member={assignee} />
                      {assignee?.fullName || assignee?.name || 'Unknown member'}
                      <span className="font-mono text-[12px] font-normal tabular-nums text-muted">
                        #{view.assigneeId}
                      </span>
                    </span>
                  )}
                </Fact>
                <Fact term="Purpose" icon="target">
                  {view.purpose ?? 'No purpose'}
                </Fact>
                <Fact term="Sprint" icon="refresh">
                  {view.sprint ?? 'No sprint'}
                </Fact>
                {view.isPersonal && (
                  <Fact term="Visibility" icon="lock">
                    Personal
                  </Fact>
                )}
                {!parentTask && view.parentId !== null && (
                  // A board task's parent is a task id. A candidate's is the reference the
                  // extractor used to tie two proposals together in one batch, which is not
                  // an id of anything yet — so it is not called one.
                  <Fact
                    term={view.kind === 'extracted' ? 'Parent reference' : 'Parent task'}
                    icon="link"
                  >
                    <span className="font-mono">
                      {view.kind === 'extracted' ? view.parentId : `#${view.parentId}`}
                    </span>
                  </Fact>
                )}
                {view.childId !== null && (
                  <Fact term="Rework task" icon="redo">
                    <span className="font-mono">#{view.childId}</span>
                  </Fact>
                )}
              </dl>
            </div>
          </div>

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

/**
 * One field of the task.
 *
 * The icon is the field's own mark, not decoration: four fields of identical grey text read
 * as a block to scan rather than four things to point at. `.facts` carries the typography,
 * so a term's text is the only thing a caller chooses — and the text is what the tests, and
 * anyone reading the dialog aloud, name the field by.
 */
function Fact({ term, icon, children }: { term: string; icon: IconName; children: ReactNode }) {
  return (
    <div>
      <dt>
        <Icon name={icon} size={12} />
        {term}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The description, folded to four lines until asked.
 *
 * A long description used to push the deadline and the fields off the dialog's first screen.
 * The button only appears when the text is really cut — measured, not guessed from its
 * length, because where it wraps depends on the column's width.
 */
function TaskDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  const paragraph = useRef<HTMLParagraphElement | null>(null);

  // Layout effect, so the button is there on the first paint the person sees rather than
  // appearing a frame later.
  useLayoutEffect(() => {
    const node = paragraph.current;
    if (!node) return;
    setClamped(node.scrollHeight > node.clientHeight + 1);
  }, [text]);

  // A description that was open stays open for the task it belongs to, but a different task
  // opening in the same dialog starts folded again.
  useEffect(() => setOpen(false), [text]);

  if (!text) return <p className="desc is-empty">No description.</p>;

  return (
    <>
      <p ref={paragraph} className={cn('desc', open && 'open')}>
        {text}
      </p>
      {(clamped || open) && (
        <button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </>
  );
}

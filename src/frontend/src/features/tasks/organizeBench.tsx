import type { ReactNode } from 'react';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import type { Member, Task } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { benchLoad, day } from './logic';

/**
 * The bench: one card, two compartments. The pile sits in the recessed left
 * compartment, the destinations on the surface at the right, and a single hairline
 * divides them — the two halves are one mechanism, not two panels. `modes` is the
 * switch that decides how the halves relate, so it rides in the bench's own header
 * rather than up with the project-level controls.
 */
export function BenchFrame({ modes, children }: { modes: ReactNode; children: ReactNode }) {
  return (
    <div className="organize-bench">
      <div className="organize-bench-head">{modes}</div>
      {children}
    </div>
  );
}

/**
 * One compartment of the bench. Both halves are built from this, so they share an
 * anatomy — title band, optional tool row, scrolling list, optional pinned foot —
 * and differ only in what they hold. The list scrolls inside the bench's single
 * height budget, which is what keeps the two halves the same height however many
 * tasks or sprints a project has.
 */
function BenchColumn({
  className,
  label,
  heading,
  headingId,
  count,
  countClass,
  tools,
  foot,
  before,
  children,
}: {
  className: string;
  label?: string;
  heading: string;
  headingId?: string;
  count?: number;
  countClass?: string;
  tools?: ReactNode;
  foot?: ReactNode;
  before?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={className} aria-label={label}>
      <header className="organize-band">
        {before}
        <h3 id={headingId}>
          {heading}
          {count !== undefined && <span className={countClass}>{count}</span>}
        </h3>
        {tools}
      </header>
      <div className="organize-scroll">{children}</div>
      {foot}
    </section>
  );
}

/** The tasks being sorted, in the recessed left compartment. */
export function BenchPile({
  label,
  heading,
  count,
  tools,
  children,
}: {
  label: string;
  heading: string;
  count?: number;
  tools?: ReactNode;
  children: ReactNode;
}) {
  return (
    <BenchColumn
      className="organize-pile"
      label={label}
      heading={heading}
      count={count}
      countClass="organize-count organize-count-todo"
      tools={tools}
    >
      {children}
    </BenchColumn>
  );
}

/**
 * The destinations, in the right compartment. A chevron chip sits on the divider,
 * centred on the title band where no row content reaches, so the two halves read
 * left to right as one move.
 */
export function BenchTargets({
  heading,
  headingId,
  count,
  tools,
  foot,
  children,
}: {
  heading: string;
  /** Set when something inside needs the heading as its accessible name. */
  headingId?: string;
  count?: number;
  tools?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <BenchColumn
      className="organize-targets"
      heading={heading}
      headingId={headingId}
      count={count}
      countClass="organize-count"
      tools={tools}
      foot={foot}
      before={
        <span className="organize-bench-link" aria-hidden="true">
          <Icon name="chevronRight" size={13} />
        </span>
      }
    >
      {children}
    </BenchColumn>
  );
}

/**
 * One task in the pile, laid out the same way in both modes:
 *
 *   [ lead ] [ title + meta ............ ] [ who ] [ trail ]
 *
 * `lead` is the tick box when you sort by hand; `trail` is the destination picker
 * when UniFlow proposes one. The destination always reads on the right, next to the
 * destination cards it refers to, and the title always starts at the same place.
 *
 * The meta line is hidden from the accessibility tree so the control keeps the
 * task's title as its name; `describedBy` points back at it.
 */
export function BenchTaskRow({
  task,
  members,
  lead,
  trail,
  selected,
  describedBy,
  newSuggestion,
}: {
  task: Task;
  members: Member[];
  lead?: ReactNode;
  trail?: ReactNode;
  selected?: boolean;
  describedBy: string;
  newSuggestion?: boolean;
}) {
  const assignee = members.find((member) => member.id === task.assigneeId);
  const body = (
    <>
      {lead}
      <span className="organize-row-body">
        <span className="organize-row-title">{task.title}</span>
        <span className="organize-row-meta" id={describedBy} aria-hidden="true">
          {newSuggestion && <span className="organize-target-new">New</span>}
          <Tag tone={TASK_STATUS_TONE[task.status]} dot>
            {TASK_STATUS_LABEL[task.status]}
          </Tag>
          {day(task.dueDate) && (
            <span className="organize-row-due">
              <Icon name="clock" size={11} aria-hidden="true" />
              {day(task.dueDate)}
            </span>
          )}
          {assignee && <span className="sr-only">{assignee.name}</span>}
        </span>
      </span>
      {assignee && (
        <span aria-hidden="true">
          <Avatar member={assignee} />
        </span>
      )}
      {trail}
    </>
  );
  // Only a tick box makes the whole row clickable; clicking a title should never
  // pop a dropdown open.
  return lead ? (
    <label className="organize-row" data-checked={selected || undefined}>
      {body}
    </label>
  ) : (
    <div className="organize-row" data-checked={selected || undefined}>
      {body}
    </div>
  );
}

/**
 * One destination, on the same row rhythm as BenchTaskRow so the eye reads "these
 * rows go into those rows". `lead` is the radio when you pick a single destination
 * by hand; without it the row is read-only or carries its own draft fields.
 */
export function BenchTargetRow({
  lead,
  name,
  meta,
  selected,
  children,
}: {
  lead?: ReactNode;
  name: ReactNode;
  meta: ReactNode;
  selected?: boolean;
  children?: ReactNode;
}) {
  const body = (
    <>
      {lead}
      <span className="organize-target-body">
        <span className="organize-target-name">{name}</span>
        <span className="organize-target-meta">{meta}</span>
      </span>
    </>
  );
  return lead ? (
    <label className="organize-target" data-checked={selected || undefined}>
      {body}
    </label>
  ) : (
    <div
      className={children ? 'organize-target organize-target-stack' : 'organize-target'}
      data-checked={selected || undefined}
    >
      {body}
      {children}
    </div>
  );
}

export function ProposalTargetActions({
  disabled,
  name,
  onEdit,
  onRemove,
}: {
  name: string;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="organize-target-actions">
      <Button disabled={disabled} aria-label={`Edit ${name}`} size="xs" icon="edit" onClick={onEdit}>
        Edit
      </Button>
      <Button
        aria-label={`Remove ${name}`}
        variant="destructive"
        size="xs"
        icon="trash"
        disabled={disabled}
        onClick={onRemove}
      >
        Remove
      </Button>
    </div>
  );
}

/** A destination that already exists on the project, shown read-only. */
export interface BenchDestination {
  id: number;
  label: string;
  window: string;
  load: number;
}

export interface ProposalQueue {
  generating?: boolean;
  saving: boolean;
  enabled: boolean;
  loading: boolean;
  loadFailed: boolean;
  pendingTaskIds: ReadonlySet<number>;
  newTaskIds: number[];
  remainingCount?: number;
  applyAction: ReactNode;
  onGenerate: () => void;
  onReload: () => void;
}

export function ProposalTaskQueues({
  queue,
  tasks,
  members,
  waitingPicker,
  children,
}: {
  queue: ProposalQueue;
  tasks: Task[];
  members: Member[];
  waitingPicker: (task: Task) => ReactNode;
  children: ReactNode;
}) {
  const remaining = tasks.filter(({ id }) => !queue.pendingTaskIds.has(id));
  const remainingCount = queue.loadFailed ? 0 : remaining.length;
  return (
    <div className="organize-ai-queues">
      <BenchPile
        label="Pending review"
        heading="Pending review"
        count={queue.pendingTaskIds.size}
        tools={queue.applyAction}
      >
        {queue.loading ? (
          <BenchSkeletonRows rows={2} />
        ) : !queue.enabled ? (
          <p className="organize-blank">Automatic assignment is unavailable.</p>
        ) : queue.loadFailed ? (
          <div className="organize-blank">
            <Button size="sm" onClick={queue.onReload}>
              Reload suggestions
            </Button>
          </div>
        ) : queue.pendingTaskIds.size ? (
          children
        ) : (
          <p className="organize-blank">No suggestions awaiting review.</p>
        )}
      </BenchPile>
      <BenchPile
        label="Needs a suggestion"
        heading="Needs a suggestion"
        count={queue.loading ? queue.remainingCount : remainingCount}
        tools={
          <Button
            size="sm"
            variant="primary"
            icon="sparkles"
            spinning={queue.generating}
            disabled={queue.generating || !queue.enabled || queue.loading || queue.saving || remainingCount === 0}
            onClick={queue.onGenerate}
          >
            Get suggestions
          </Button>
        }
      >
        {queue.loading ? (
          <BenchSkeletonRows rows={2} />
        ) : queue.loadFailed ? (
          <p className="organize-blank">
            Reload pending suggestions to see which tasks still need one.
          </p>
        ) : remaining.length ? (
          remaining.map((task) => (
            <BenchTaskRow
              key={task.id}
              task={task}
              members={members}
              trail={queue.enabled ? waitingPicker(task) : undefined}
              describedBy={`waiting-suggestion-task-${task.id}`}
            />
          ))
        ) : (
          <p className="organize-blank">No tasks need a suggestion.</p>
        )}
      </BenchPile>
    </div>
  );
}

export function WaitingAssignmentPicker({
  task,
  type,
  options,
  onChange,
}: {
  task: Task;
  type: 'sprint' | 'purpose';
  options: { key: string; label: string }[];
  onChange: (key: string) => void;
}) {
  return (
    <select
      className="organize-row-pick"
      aria-label={`Choose ${type} for ${task.title}`}
      value=""
      disabled={!options.length}
      onChange={(event) => {
        if (event.target.value) onChange(event.target.value);
      }}
    >
      <option value="" disabled>
        Choose {type}
      </option>
      {options.map(({ key, label }) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}

/**
 * The project's current destinations. The AI panels show these while there is no
 * proposal yet, so the right-hand column never collapses and the dialog keeps the
 * same two-column shape it has when you sort by hand.
 */
export function BenchDestinationCards({
  destinations,
  empty,
}: {
  destinations: BenchDestination[];
  empty: string;
}) {
  if (!destinations.length) return <p className="organize-blank">{empty}</p>;
  return (
    <div className="organize-target-list">
      {destinations.map(({ id, label, window, load }) => (
        <BenchTargetRow
          key={id}
          name={label}
          meta={
            <>
              {window && <span>{window}</span>}
              <span>{benchLoad(load)}</span>
            </>
          }
        />
      ))}
    </div>
  );
}

/** Placeholder rows while a proposal is being generated. */
export function BenchSkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, index) => (
        <div className="organize-row organize-row-skeleton" key={index} aria-hidden="true">
          <span className="organize-row-body">
            <span className="organize-skeleton-line" />
            <span className="organize-skeleton-line organize-skeleton-line-short" />
          </span>
        </div>
      ))}
    </>
  );
}

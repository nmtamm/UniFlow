import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@/components/ui';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { formatResourceLabel } from '@/utils/task';
import { taskEditEnabled } from '@/services/api/tasks';
import type { UpdateTaskMetadataInput } from '@/services/api';
import { canEditTaskMetadata, canEditTaskResources, type BoardViewer } from './logic';
import type { BoardProject } from './useBoard';
import { useSaveTaskEdits, useTaskResources, type TaskEditCommit } from './useTaskEdit';
import { useProjectScope } from "@/hooks/useProjectScope"

/** Mirrors the backend rule: a task under review keeps the shape the reviewer saw. */
const LOCKED_NOTE = 'A task in review or done can no longer be edited.';

/**
 * One column width for every action in this panel, so the remove buttons and the Add link
 * button share a single right edge instead of each row finding its own.
 */
const ROWS = 'grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-2';
const TERMS = 'grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 gap-y-2';
const FIELD =
  'w-full rounded-md border border-border bg-clay-card px-2.5 py-1.5 text-[13px] text-ink shadow-card-sm outline-none focus:border-primary disabled:text-muted';

function isWebLink(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

interface Draft {
  purposeId: number | null;
  sprintId: number | null;
  /** Links typed but not sent yet. */
  adds: string[];
  /** Ids of saved links marked for deletion, still shown struck through until Save. */
  removals: number[];
}

const emptyDraft = (task: Task): Draft => ({
  purposeId: task.purpose_id ?? null,
  sprintId: task.sprint_id ?? null,
  adds: [],
  removals: [],
});

/**
 * The editable half of Task Detail: a manager's sprint and purpose, plus the links the
 * assignee may change too.
 *
 * Reading and editing are separate states on one surface. Nothing is sent while editing —
 * a select no longer writes on change, and a removed link stays visible, struck through,
 * until Save. That makes one Save the only moment the task changes, and Cancel a real undo.
 */
export function TaskEditPanel({
  task,
  project,
  viewer,
  userId,
}: {
  task: Task;
  project: BoardProject;
  viewer: BoardViewer;
  userId: number;
}) {
  const enabled = taskEditEnabled();
  const canPlan = enabled && canEditTaskMetadata(task, viewer);
  const canEditLinks = enabled && canEditTaskResources(task, viewer);
  const canEdit = canPlan || canEditLinks;
  // Only tell someone the task is frozen when they would otherwise have been able to edit it.
  const wouldEdit = project.role === 'manager' || task.assigneeId === viewer.memberId;
  const locked = enabled && wouldEdit && ['in-review', 'done'].includes(task.status);
  const { scope } = useProjectScope(userId)
  const [editing, setEditing] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(task));
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const firstField = useRef<HTMLSelectElement | HTMLInputElement | null>(null);

  const { data: resources, isLoading: loadingLinks } = useTaskResources(
    task.id,
    userId,
    canEditLinks,
    Number(scope),
  );
  const save = useSaveTaskEdits(task, userId, Number(scope));

  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);

  const saved = resources ?? [];
  // Without ids from the resources endpoint a link cannot be removed, so read-only views
  // fall back to the urls the board already carries.
  const readOnlyLinks = canEditLinks ? saved.map(({ link }) => link) : (task.resources ?? []);

  // Only the fields that actually moved: a PATCH should not restate what it is not changing.
  const planPatch: UpdateTaskMetadataInput = {};
  if (draft.purposeId !== (task.purpose_id ?? null)) planPatch.purpose_id = draft.purposeId;
  if (draft.sprintId !== (task.sprint_id ?? null)) planPatch.sprint_id = draft.sprintId;
  const dirty = Object.keys(planPatch).length + draft.adds.length + draft.removals.length;

  const startEditing = () => {
    setDraft(emptyDraft(task));
    setLink('');
    setLinkError('');
    setConfirmingCancel(false);
    setEditing(true);
  };

  const stopEditing = () => {
    setEditing(false);
    setConfirmingCancel(false);
    setDraft(emptyDraft(task));
    setLink('');
    setLinkError('');
  };

  const stageLink = () => {
    const value = link.trim();
    if (!isWebLink(value)) {
      setLinkError('Enter a link starting with http:// or https://');
      return;
    }
    if (draft.adds.includes(value) || saved.some((row) => row.link === value)) {
      setLinkError('That link is already on this task.');
      return;
    }
    setLinkError('');
    setDraft((current) => ({ ...current, adds: [...current.adds, value] }));
    setLink('');
  };

  const commit = async () => {
    const payload: TaskEditCommit = {
      metadata: Object.keys(planPatch).length ? planPatch : undefined,
      adds: draft.adds,
      removals: draft.removals,
    };
    const outcome = await save.mutateAsync(payload);
    if (!outcome.failure) {
      stopEditing();
      return;
    }
    // Keep only what never reached the server, so a retry does not repeat a saved change.
    setDraft((current) => ({
      purposeId: outcome.savedFields > 0 ? (task.purpose_id ?? null) : current.purposeId,
      sprintId: outcome.savedFields > 0 ? (task.sprint_id ?? null) : current.sprintId,
      adds: current.adds.filter((value) => !outcome.added.includes(value)),
      removals: current.removals.filter((id) => !outcome.removed.includes(id)),
    }));
  };

  if (!canEdit && !locked && readOnlyLinks.length === 0 && task.isPersonal) return null;

  const heading = task.isPersonal ? 'Links' : 'Plan and links';
  const purposeName = project.purposes.find(({ id }) => id === draft.purposeId)?.description;
  const sprintName = project.sprints.find(({ id }) => id === draft.sprintId)?.name;

  return (
    <section
      aria-label={heading}
      className={cn(
        'rounded-[11px] border p-3 transition-colors duration-150',
        editing
          ? 'border-[color:var(--primary-border-strong)] bg-[color:var(--primary-wash)]'
          : 'border-border bg-clay-surface',
      )}
    >
      <div className="flex items-center gap-2">
        <h3 className="m-0 text-[13px] font-bold text-ink">{heading}</h3>
        {editing && (
          <span
            aria-live="polite"
            className={cn('text-[11.5px] font-semibold', dirty > 0 ? 'text-primary' : 'text-muted')}
          >
            {dirty === 0
              ? 'No changes yet'
              : dirty === 1
                ? '1 unsaved change'
                : `${dirty} unsaved changes`}
          </span>
        )}
        {!editing && canEdit && (
          <Button className="ml-auto" size="xs" icon="edit" onClick={startEditing}>
            Edit
          </Button>
        )}
      </div>

      {!task.isPersonal &&
        (editing && canPlan ? (
          <div className={cn(TERMS, 'mt-3')}>
            <label htmlFor={`purpose-${task.id}`} className="text-[12px] font-semibold text-muted">
              Purpose
            </label>
            <select
              id={`purpose-${task.id}`}
              ref={(node) => {
                firstField.current = node;
              }}
              value={draft.purposeId ?? ''}
              disabled={save.isPending}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  purposeId: event.target.value ? Number(event.target.value) : null,
                }))
              }
              className={FIELD}
            >
              <option value="">No purpose</option>
              {project.purposes.map((purpose) => (
                <option key={purpose.id} value={purpose.id}>
                  {purpose.description}
                </option>
              ))}
            </select>
            <label htmlFor={`sprint-${task.id}`} className="text-[12px] font-semibold text-muted">
              Sprint
            </label>
            <select
              id={`sprint-${task.id}`}
              value={draft.sprintId ?? ''}
              disabled={save.isPending}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  sprintId: event.target.value ? Number(event.target.value) : null,
                }))
              }
              className={FIELD}
            >
              <option value="">No sprint</option>
              {project.sprints.map((sprint) => (
                <option key={sprint.id} value={sprint.id}>
                  {sprint.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <dl className={cn(TERMS, 'm-0 mt-3')}>
            <dt className="text-[12px] font-semibold text-muted">Purpose</dt>
            <dd className="m-0 text-[13.5px] font-semibold text-ink">
              {(editing ? purposeName : task.purpose) ?? 'No purpose'}
            </dd>
            <dt className="text-[12px] font-semibold text-muted">Sprint</dt>
            <dd className="m-0 text-[13.5px] font-semibold text-ink">
              {(editing ? sprintName : task.sprint) ?? 'No sprint'}
            </dd>
          </dl>
        ))}

      {(editing || readOnlyLinks.length > 0 || canEditLinks) && (
        <div className={cn(!task.isPersonal && 'mt-3 border-t border-border pt-3')}>
          <h4 className="m-0 text-[12px] font-semibold text-muted">Links</h4>
          {loadingLinks && <p className="m-0 mt-1.5 text-[12.5px] text-muted">Loading links…</p>}

          <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
            {(editing
              ? [
                ...saved.map((row) => ({ ...row, staged: false })),
                ...draft.adds.map((value, index) => ({
                  id: -1 - index,
                  link: value,
                  staged: true,
                })),
              ]
              : readOnlyLinks.map((url) => ({ id: -1, link: url, staged: false }))
            ).map((row) => {
              const { label, isFile } = formatResourceLabel(row.link);
              const going = row.id >= 0 && draft.removals.includes(row.id);
              return (
                <li key={`${row.id}-${row.link}`} className={ROWS}>
                  <a
                    href={row.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={row.link}
                    className={cn(
                      'inline-flex min-w-0 items-center gap-1.5 break-all text-[13px] hover:underline',
                      going ? 'text-muted2 line-through' : 'text-primary',
                    )}
                  >
                    <Icon
                      name={isFile ? 'paperclip' : 'externalLink'}
                      size={12}
                      className="shrink-0"
                    />
                    {label}
                  </a>
                  {editing &&
                    (going ? (
                      <Button
                        size="xs"
                        icon="rotateCcw"
                        aria-label={`Keep link ${label}`}
                        disabled={save.isPending}
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            removals: current.removals.filter((id) => id !== row.id),
                          }))
                        }
                        className="w-full"
                      >
                        Undo
                      </Button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Remove link ${label}`}
                        title="Remove this link"
                        disabled={save.isPending}
                        onClick={() =>
                          setDraft((current) =>
                            row.staged
                              ? {
                                ...current,
                                adds: current.adds.filter((value) => value !== row.link),
                              }
                              : { ...current, removals: [...current.removals, row.id] },
                          )
                        }
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center justify-self-end rounded-md border border-transparent text-muted transition-colors hover:border-red-border hover:bg-red-light hover:text-red disabled:text-muted2"
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    ))}
                </li>
              );
            })}
          </ul>

          {editing && saved.length === 0 && draft.adds.length === 0 && !loadingLinks && (
            <p className="m-0 mt-1 text-[12.5px] text-muted">
              No links yet. Paste the first one below.
            </p>
          )}

          {editing && canEditLinks && (
            <>
              <div className={cn(ROWS, 'mt-2')}>
                <label>
                  <span className="sr-only">Link to add</span>
                  <input
                    type="url"
                    value={link}
                    placeholder="https://…"
                    aria-invalid={Boolean(linkError)}
                    disabled={save.isPending}
                    ref={(node) => {
                      if (!canPlan) firstField.current = node;
                    }}
                    onChange={(event) => {
                      setLink(event.target.value);
                      if (linkError) setLinkError('');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        stageLink();
                      }
                    }}
                    className={FIELD}
                  />
                </label>
                <Button
                  size="xs"
                  disabled={save.isPending || !link.trim()}
                  onClick={stageLink}
                  className="w-full"
                >
                  Add link
                </Button>
              </div>
              {linkError && (
                <p role="alert" className="m-0 mt-1 text-[12.5px] font-semibold text-red">
                  {linkError}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {editing && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          {confirmingCancel ? (
            <>
              <span className="mr-auto text-[12.5px] font-semibold text-ink">
                Discard your changes?
              </span>
              <Button size="xs" onClick={() => setConfirmingCancel(false)}>
                Keep editing
              </Button>
              <Button size="xs" variant="red" onClick={stopEditing}>
                Discard
              </Button>
            </>
          ) : (
            <>
              <Button
                size="xs"
                disabled={save.isPending}
                onClick={() => (dirty > 0 ? setConfirmingCancel(true) : stopEditing())}
              >
                Cancel
              </Button>
              <Button
                size="xs"
                variant="primary"
                disabled={dirty === 0 || save.isPending}
                spinning={save.isPending}
                onClick={commit}
              >
                {save.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </>
          )}
        </div>
      )}

      {!editing && locked && (
        <p className="m-0 mt-3 flex items-start gap-1.5 text-[12.5px] text-muted">
          <Icon name="lock" size={12} className="mt-0.5 shrink-0" />
          <span>{LOCKED_NOTE}</span>
        </p>
      )}
    </section>
  );
}

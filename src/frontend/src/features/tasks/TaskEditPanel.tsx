import { useEffect, useRef, useState } from 'react';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { taskEditEnabled } from '@/services/api/tasks';
import type { UpdateTaskMetadataInput } from '@/services/api';
import { canEditTaskMetadata, canEditTaskResources, editLinkRows, type BoardViewer } from './logic';
import type { BoardProject } from './useBoard';
import { useSaveTaskEdits, useTaskResources, type TaskEditCommit } from './useTaskEdit';
import { useProjectScope } from '@/hooks/useProjectScope';
import {
  AddLinkField,
  AttachFileField,
  AttachmentModeToggle,
  EditSection,
  StagedFileList,
  TaskLinkList,
  type LinkRow,
} from './editPanelParts';
import { FIELD, TERMS, isWebLink, type AttachmentMode, type StagedFile } from './editFields';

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
 * The editable half of a board task: a manager's sprint and purpose, plus the links the
 * assignee may change too.
 *
 * Reading and editing are separate states on one surface. Nothing is sent while editing —
 * a select no longer writes on change, and a removed link stays visible, struck through,
 * until Save. That makes one Save the only moment the task changes, and Cancel a real undo.
 * The frame, counter and link rows come from editPanelParts, which the extracted-candidate
 * panel uses too, so both halves of the task modal read alike.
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
  const { scope } = useProjectScope(userId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(task));
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [mode, setMode] = useState<AttachmentMode>('link');
  const [files, setFiles] = useState<StagedFile[]>([]);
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
  // Removing a link needs an id, which only the resources endpoint carries — so editing is
  // limited to what it returned. Reading is not: when that endpoint has not answered, or is
  // not reachable at all, fall back to the urls the task record already carries rather than
  // show the task as having no links. `resources === undefined` is the test for "no answer
  // yet"; an answered empty list is a real answer and means the task has none.
  const readOnlyLinks =
    canEditLinks && resources ? resources.map(({ link }) => link) : (task.resources ?? []);

  // Only the fields that actually moved: a PATCH should not restate what it is not changing.
  const planPatch: UpdateTaskMetadataInput = {};
  if (draft.purposeId !== (task.purpose_id ?? null)) planPatch.purpose_id = draft.purposeId;
  if (draft.sprintId !== (task.sprint_id ?? null)) planPatch.sprint_id = draft.sprintId;
  // A staged file is an unsaved change like any other, so Save turns on for a draft whose
  // only change is an attached file.
  const dirty =
    Object.keys(planPatch).length + draft.adds.length + files.length + draft.removals.length;

  const clearDraft = () => {
    setDraft(emptyDraft(task));
    setLink('');
    setLinkError('');
    setMode('link');
    setFiles([]);
  };

  const startEditing = () => {
    clearDraft();
    setEditing(true);
  };

  const stopEditing = () => {
    setEditing(false);
    clearDraft();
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
    // Same guard as the creation modal: a link typed but never added would otherwise be
    // dropped without a word when Save goes through.
    if (link.trim()) {
      setMode('link');
      setLinkError('Add or clear this link before saving.');
      return;
    }
    const payload: TaskEditCommit = {
      metadata: Object.keys(planPatch).length ? planPatch : undefined,
      adds: draft.adds,
      files: files.map((item) => item.file),
      removals: draft.removals,
    };
    const outcome = await save.mutateAsync(payload);
    if (!outcome.failure) {
      stopEditing();
      return;
    }
    // Keep only what never reached the server, so a retry does not repeat a saved change.
    // The uploaded files come back as links on the refetched task, so drop their staged
    // rows once the upload landed or they would show twice.
    if (outcome.uploaded > 0) setFiles([]);
    setDraft((current) => ({
      purposeId: outcome.savedFields > 0 ? (task.purpose_id ?? null) : current.purposeId,
      sprintId: outcome.savedFields > 0 ? (task.sprint_id ?? null) : current.sprintId,
      adds: current.adds.filter((value) => !outcome.added.includes(value)),
      removals: current.removals.filter((id) => !outcome.removed.includes(id)),
    }));
  };

  if (!canEdit && !locked && readOnlyLinks.length === 0 && task.isPersonal) return null;

  /*
   * Named for everything the section governs, not only for what is rendered right now, so
   * the name does not change under the reader when they click Edit. Purpose and sprint are
   * read in the modal's fact grid and changed here; the attachments — links and files
   * alike — are both read and changed here. It drops back to "Attachments" when there is no
   * plan to govern at all — a personal task has no purpose or sprint, and a viewer who may
   * only edit attachments never reaches those fields.
   */
  const heading = !task.isPersonal && canPlan ? 'Plan and attachments' : 'Attachments';

  const linkRows: LinkRow[] = editing
    ? editLinkRows(saved, draft.adds, draft.removals)
    : readOnlyLinks.map((url) => ({ key: `read-${url}`, link: url }));

  return (
    <EditSection
      heading={heading}
      editing={editing}
      canEdit={canEdit}
      dirty={dirty}
      busy={save.isPending}
      locked={locked}
      onStart={startEditing}
      onCancel={stopEditing}
      onSave={() => void commit()}
    >
      {/* Purpose and sprint are read in the modal's fact grid, which every task kind shows
          alike; this panel only owns changing them, so the two never disagree on screen. */}
      {!task.isPersonal && editing && canPlan && (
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
      )}

      {(editing || readOnlyLinks.length > 0 || canEditLinks) && (
        <div
          className={cn(
            // The rule only has the plan fields to divide the attachments from while editing.
            editing && !task.isPersonal && canPlan && 'mt-3 border-t border-border pt-3',
            !editing && 'mt-2.5',
          )}
        >
          {/* While editing, the label also tells the mode toggle what it governs; reading,
              the attachments are the section's only content and its heading has it. */}
          {editing && canEditLinks && (
            <div className="task-resource-header">
              <h4 className="m-0 text-[12px] font-semibold text-muted">Attachments</h4>
              <AttachmentModeToggle
                mode={mode}
                busy={save.isPending}
                onMode={(next) => {
                  setMode(next);
                  if (next === 'file') setLinkError('');
                }}
              />
            </div>
          )}
          <TaskLinkList
            rows={linkRows}
            editing={editing}
            loading={loadingLinks}
            busy={save.isPending}
            onMark={(row) =>
              setDraft((current) =>
                row.staged
                  ? { ...current, adds: current.adds.filter((value) => value !== row.link) }
                  : { ...current, removals: [...current.removals, row.id as number] },
              )
            }
            onUndo={(row) =>
              setDraft((current) => ({
                ...current,
                removals: current.removals.filter((id) => id !== row.id),
              }))
            }
          />

          {editing && (
            <StagedFileList
              files={files}
              busy={save.isPending}
              onRemove={(item) =>
                setFiles((current) => current.filter((staged) => staged.id !== item.id))
              }
            />
          )}

          {!loadingLinks &&
            (editing
              ? saved.length === 0 &&
                draft.adds.length === 0 &&
                files.length === 0 && (
                  <p className="m-0 mt-1 text-[12.5px] text-muted">
                    {canEditLinks
                      ? 'No attachments yet. Paste a link or attach a file below.'
                      : 'Nothing is attached to this task.'}
                  </p>
                )
              : readOnlyLinks.length === 0 && (
                  <p className="m-0 text-[12.5px] text-muted">Nothing is linked to this task.</p>
                ))}

          {editing && canEditLinks && mode === 'file' && (
            <AttachFileField
              busy={save.isPending}
              onFiles={(chosen) => setFiles((current) => [...current, ...chosen])}
            />
          )}

          {editing && canEditLinks && mode === 'link' && (
            <AddLinkField
              value={link}
              error={linkError}
              busy={save.isPending}
              inputRef={(node) => {
                if (!canPlan) firstField.current = node;
              }}
              onChange={(value) => {
                setLink(value);
                if (linkError) setLinkError('');
              }}
              onAdd={stageLink}
            />
          )}
        </div>
      )}
    </EditSection>
  );
}

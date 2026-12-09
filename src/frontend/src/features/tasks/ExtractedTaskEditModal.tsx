import { useId, useRef, useState } from 'react';
import { Modal } from '@/components/modals';
import { Button, Icon, Select } from '@/components/ui';
import { useMembers, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
import {
  AddLinkField,
  AttachFileField,
  AttachmentModeToggle,
  StagedFileList,
  TaskLinkList,
  type LinkRow,
} from './editPanelParts';
import { isWebLink, type AttachmentMode, type StagedFile } from './editFields';
import './taskCreation.css';

export interface ExtractedTaskChanges {
  title: string;
  description: string;
  assigneeId: number | null;
  purpose_id: number | null;
  sprint_id: number | null;
  dueDate: string | null;
  /** The whole list the candidate should end up with; the edit route replaces, not patches. */
  resources: string[];
  /** Staged files; the server uploads them and appends them to the list above. */
  files: File[];
}

interface Draft {
  title: string;
  description: string;
  assigneeId: number | null;
  purposeId: number | null;
  sprintId: number | null;
  /** Kept exactly as it arrived, so a save that did not touch the date sends it back whole. */
  dueDate: string | null;
  resources: string[];
}

const draftOf = (task: ExtractedTask): Draft => ({
  title: task.title,
  description: task.description,
  assigneeId: task.assigneeId,
  purposeId: task.purpose_id,
  sprintId: task.sprint_id,
  dueDate: task.dueDate,
  resources: [...(task.resources ?? [])],
});

/** The calendar field takes a plain day; a candidate's deadline may carry a time. */
const dayOf = (value: string | null) => (value ? value.slice(0, 10) : '');

/**
 * Editing a candidate, in the form used to create a task.
 *
 * Changing a candidate asks the same questions as writing a task from scratch — who it is
 * for, what it belongs to, when it is due, what to read first — so it is the same form, with
 * the same fields in the same places. What a candidate does not have is the choices a new
 * task makes: it already belongs to a project, it is nobody's personal checklist, and it is
 * not a rework of anything, so those controls are a locked field or absent rather than a
 * decision to re-make here.
 *
 * Nothing is sent before Save: links taken out stay on screen struck through, files wait in
 * the list, and Cancel really is an undo.
 */
export function ExtractedTaskEditModal({
  task,
  projectName,
  canEdit,
  saving,
  onClose,
  onSave,
}: {
  task: ExtractedTask;
  projectName?: string;
  canEdit: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (changes: ExtractedTaskChanges) => Promise<boolean>;
}) {
  const formId = useId();
  const { data: members = [] } = useMembers(task.projectId);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);

  const [draft, setDraft] = useState<Draft>(() => draftOf(task));
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [mode, setMode] = useState<AttachmentMode>('link');
  const [files, setFiles] = useState<StagedFile[]>([]);
  const [titleError, setTitleError] = useState('');
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const linkInput = useRef<HTMLInputElement | null>(null);

  const stored = task.resources ?? [];
  const dirty =
    (draft.title.trim() !== task.title.trim() ? 1 : 0) +
    (draft.description.trim() !== (task.description ?? '').trim() ? 1 : 0) +
    (draft.assigneeId !== task.assigneeId ? 1 : 0) +
    (draft.purposeId !== task.purpose_id ? 1 : 0) +
    (draft.sprintId !== task.sprint_id ? 1 : 0) +
    (dayOf(draft.dueDate) !== dayOf(task.dueDate) ? 1 : 0) +
    stored.filter((url) => !draft.resources.includes(url)).length +
    draft.resources.filter((url) => !stored.includes(url)).length +
    files.length;

  const unsaved =
    dirty === 0 ? 'No changes yet' : dirty === 1 ? '1 unsaved change' : `${dirty} unsaved changes`;

  const close = () => {
    if (saving) return;
    if (dirty > 0) {
      setConfirmingCancel(true);
      return;
    }
    onClose();
  };

  const stageLink = () => {
    const value = link.trim();
    if (!value) return;
    if (!isWebLink(value)) {
      setLinkError('Enter a link starting with http:// or https://');
      return;
    }
    if (draft.resources.includes(value)) {
      setLinkError('That link is already on this task.');
      return;
    }
    setLinkError('');
    setDraft((current) => ({ ...current, resources: [...current.resources, value] }));
    setLink('');
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || dirty === 0) return;
    const title = draft.title.trim();
    if (!title) {
      setTitleError('A task needs a title.');
      return;
    }
    // A link typed but never added would otherwise be dropped without a word.
    if (link.trim()) {
      setMode('link');
      setLinkError('Add or clear this link before saving.');
      return;
    }
    void onSave({
      title,
      description: draft.description.trim(),
      assigneeId: draft.assigneeId,
      purpose_id: draft.purposeId,
      sprint_id: draft.sprintId,
      dueDate: draft.dueDate,
      resources: draft.resources,
      files: files.map((item) => item.file),
    }).then((saved) => {
      if (saved) onClose();
    });
  };

  // Removals wait for Save, so a link on its way out is still listed, struck through.
  const linkRows: LinkRow[] = [
    ...stored.map((url) => ({
      key: `stored-${url}`,
      link: url,
      marked: !draft.resources.includes(url),
    })),
    ...draft.resources
      .filter((url) => !stored.includes(url))
      .map((url) => ({ key: `new-${url}`, link: url, staged: true })),
  ];

  return (
    <Modal
      open
      onClose={close}
      closeDisabled={saving}
      className="task-creation"
      icon="edit"
      maxWidth={680}
      title="Edit extracted task"
      badge={<span className="task-creation-badge">From chat</span>}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono">#{task.id}</span>
          <span aria-hidden>·</span>
          <span>{projectName ?? `Project ${task.projectId}`}</span>
        </span>
      }
      footer={
        confirmingCancel ? (
          <>
            <span className="text-[13px] font-semibold text-ink">Discard your changes?</span>
            <div className="flex items-center gap-2.5">
              <Button size="md" onClick={() => setConfirmingCancel(false)}>
                Keep editing
              </Button>
              <Button size="md" variant="red" onClick={onClose}>
                Discard
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button size="md" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <div className="flex items-center gap-3.5">
              <span
                aria-live="polite"
                className={cn(
                  'text-[12px] font-semibold',
                  dirty > 0 ? 'text-primary' : 'text-muted',
                )}
              >
                {unsaved}
              </span>
              <Button
                size="md"
                variant="dark"
                type="submit"
                form={formId}
                spinning={saving}
                disabled={saving || dirty === 0 || !canEdit}
              >
                {saving
                  ? files.length > 0
                    ? 'Saving & uploading files…'
                    : 'Saving…'
                  : 'Save changes'}
              </Button>
            </div>
          </>
        )
      }
    >
      <form id={formId} onSubmit={submit} aria-busy={saving}>
        <fieldset disabled={saving || !canEdit} className="task-creation-fields">
          <div className="task-creation-section">
            <label>
              <span className="field-label">
                Task title<span aria-hidden="true">*</span>
              </span>
              <input
                type="text"
                value={draft.title}
                // [title] is NVARCHAR(100) in the database; stopping here beats a save that
                // comes back as a server error.
                maxLength={100}
                required
                aria-invalid={Boolean(titleError)}
                aria-describedby={titleError ? `${formId}-title-error` : undefined}
                onChange={(event) => {
                  setTitleError('');
                  setDraft((current) => ({ ...current, title: event.target.value }));
                }}
              />
              {titleError && (
                <p id={`${formId}-title-error`} className="form-error" role="alert">
                  {titleError}
                </p>
              )}
            </label>
            <label>
              <span className="field-label">Description</span>
              <textarea
                value={draft.description}
                rows={3}
                placeholder="What the chat asked for, in the assignee's words."
                onChange={(event) =>
                  setDraft((current) => ({ ...current, description: event.target.value }))
                }
              />
            </label>
          </div>

          <div className="task-creation-section task-creation-grid">
            <label>
              {/* A candidate is already scoped to the project its chat belongs to. */}
              <span className="field-label">Project</span>
              <input type="text" readOnly value={projectName ?? `Project ${task.projectId}`} />
            </label>
            <div>
              <span id={`${formId}-assignee-label`} className="field-label">
                Assignee<span aria-hidden="true">*</span>
              </span>
              <Select
                id={`${formId}-assignee`}
                ariaLabelledBy={`${formId}-assignee-label`}
                ariaDescribedBy={draft.assigneeId === null ? `${formId}-assignee-hint` : undefined}
                value={draft.assigneeId ? String(draft.assigneeId) : ''}
                placeholder="Choose a project member"
                onValueChange={(value) =>
                  setDraft((current) => ({ ...current, assigneeId: Number(value) }))
                }
                options={members.map((person) => ({
                  value: String(person.id),
                  label: person.fullName || person.name || `Member #${person.id}`,
                }))}
              />
              {draft.assigneeId === null && (
                <p id={`${formId}-assignee-hint`} className="task-field-hint">
                  The chat named nobody. Pick who this goes to before confirming it.
                </p>
              )}
            </div>
            <div>
              <span id={`${formId}-purpose-label`} className="field-label">
                Purpose
              </span>
              <Select
                id={`${formId}-purpose`}
                ariaLabelledBy={`${formId}-purpose-label`}
                value={String(draft.purposeId ?? 0)}
                onValueChange={(value) =>
                  setDraft((current) => ({ ...current, purposeId: Number(value) || null }))
                }
                options={[
                  { value: '0', label: 'No purpose' },
                  ...purposes.map((purpose) => ({
                    value: String(purpose.id),
                    label: purpose.description,
                  })),
                ]}
              />
            </div>
            <label>
              <span className="field-label">Deadline</span>
              <input
                type="date"
                value={dayOf(draft.dueDate)}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, dueDate: event.target.value || null }))
                }
              />
            </label>
          </div>

          <div className="task-creation-section task-creation-grid">
            <div>
              <span id={`${formId}-sprint-label`} className="field-label">
                Sprint
              </span>
              <Select
                id={`${formId}-sprint`}
                ariaLabelledBy={`${formId}-sprint-label`}
                value={String(draft.sprintId ?? 0)}
                onValueChange={(value) =>
                  setDraft((current) => ({ ...current, sprintId: Number(value) || null }))
                }
                options={[
                  { value: '0', label: 'Unsprinted' },
                  ...sprints.map((sprint) => ({
                    value: String(sprint.id),
                    label: sprint.name,
                  })),
                ]}
              />
            </div>
            {task.parentRef != null && (
              <label>
                {/* Not a task id: it is how the extractor tied two proposals together. */}
                <span className="field-label">Parent reference</span>
                <input type="text" readOnly value={String(task.parentRef)} />
              </label>
            )}
          </div>

          <div className="task-creation-section">
            <div className="task-resource-header">
              <span className="field-label">Relevant resources and documents</span>
              <AttachmentModeToggle
                mode={mode}
                busy={saving}
                onMode={(next) => {
                  setMode(next);
                  if (next === 'file') setLinkError('');
                  else setTimeout(() => linkInput.current?.focus(), 50);
                }}
              />
            </div>

            {linkRows.length === 0 && files.length === 0 && (
              <p className="m-0 text-[12.5px] text-muted">
                Nothing was attached in the chat. Paste a link or attach a file.
              </p>
            )}

            <TaskLinkList
              rows={linkRows}
              editing
              busy={saving}
              onMark={(row) =>
                setDraft((current) => ({
                  ...current,
                  resources: current.resources.filter((url) => url !== row.link),
                }))
              }
              onUndo={(row) =>
                setDraft((current) => ({ ...current, resources: [...current.resources, row.link] }))
              }
            />
            <StagedFileList
              files={files}
              busy={saving}
              onRemove={(item) =>
                setFiles((current) => current.filter((staged) => staged.id !== item.id))
              }
            />

            {mode === 'link' ? (
              <AddLinkField
                value={link}
                error={linkError}
                busy={saving}
                inputRef={(node) => {
                  linkInput.current = node;
                }}
                onChange={(value) => {
                  setLink(value);
                  if (linkError) setLinkError('');
                }}
                onAdd={stageLink}
              />
            ) : (
              <AttachFileField
                busy={saving}
                onFiles={(chosen) => setFiles((current) => [...current, ...chosen])}
              />
            )}
          </div>
        </fieldset>
      </form>
      {!canEdit && (
        <p className="m-0 mt-3 flex items-start gap-1.5 text-[12.5px] text-muted">
          <Icon name="lock" size={12} className="mt-0.5 shrink-0" />
          <span>Only the project manager can change a candidate.</span>
        </p>
      )}
    </Modal>
  );
}

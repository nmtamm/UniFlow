import { useEffect, useRef, useState } from 'react';
import { DateInput } from '@/components/ui';
import { useMembers, useScopePurposes, useScopeSprints } from '@/hooks/useWorkspace';
import { useToast } from '@/hooks/useToast';
import type { ExtractedTask } from '@/types';
import { cn } from '@/utils/cn';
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
  title: string;
  description: string;
  assigneeId: number | null;
  purposeId: number | null;
  sprintId: number | null;
  dueDate: string | null;
  /** The whole list the candidate should end up with; the edit route replaces, not patches. */
  resources: string[];
}

const emptyDraft = (task: ExtractedTask): Draft => ({
  title: task.title,
  description: task.description,
  assigneeId: task.assigneeId,
  purposeId: task.purpose_id,
  sprintId: task.sprint_id,
  dueDate: task.dueDate,
  resources: [...(task.resources ?? [])],
});

/**
 * Everything editable on an extraction candidate, including the attachments it was found
 * with.
 *
 * A candidate is not a task yet, so there is no resource endpoint with ids to remove links
 * by: the edit route takes the whole list and replaces it. That is why removals here are
 * tracked by url and sent as one list, while a board task's links go through three separate
 * calls. The chrome is shared with the board panel so the difference does not show.
 *
 * The attachments Gemini extracted used to be dropped on the floor at this point — the list
 * arrived from the server and nothing rendered it, and the edit body had no field to send it
 * back in. Both are now carried through.
 *
 * A candidate also takes files, not only links, exactly as the manual task modal does: the
 * files are staged here and uploaded by the server on Save, in the same request that writes
 * the link list. Nothing leaves the browser before Save, so Cancel still undoes everything.
 */
export function ExtractedEditPanel({
  task,
  canEdit,
  saving,
  onSave,
}: {
  task: ExtractedTask;
  canEdit: boolean;
  saving: boolean;
  onSave: (changes: {
    title: string;
    description: string;
    assigneeId: number | null;
    purpose_id: number | null;
    sprint_id: number | null;
    dueDate: string | null;
    resources: string[];
    /** Staged files; the server uploads them and appends them to the list above. */
    files: File[];
  }) => Promise<boolean>;
}) {
  const { data: members = [] } = useMembers(task.projectId);
  const purposes = useScopePurposes(task.projectId);
  const sprints = useScopeSprints(task.projectId);
  const showToast = useToast();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(task));
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [mode, setMode] = useState<AttachmentMode>('link');
  const [files, setFiles] = useState<StagedFile[]>([]);
  const firstField = useRef<HTMLInputElement | null>(null);

  // Someone else's confirm or a refetch can change the candidate underneath an open modal.
  // Only reset while not editing, so a refresh never discards what is being typed.
  useEffect(() => {
    if (!editing) setDraft(emptyDraft(task));
  }, [editing, task]);

  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);

  const stored = task.resources ?? [];
  const dirty =
    (draft.title.trim() !== task.title.trim() ? 1 : 0) +
    (draft.description.trim() !== (task.description ?? '').trim() ? 1 : 0) +
    (draft.assigneeId !== task.assigneeId ? 1 : 0) +
    (draft.purposeId !== task.purpose_id ? 1 : 0) +
    (draft.sprintId !== task.sprint_id ? 1 : 0) +
    (draft.dueDate !== task.dueDate ? 1 : 0) +
    stored.filter((url) => !draft.resources.includes(url)).length +
    draft.resources.filter((url) => !stored.includes(url)).length +
    // A staged file is an unsaved change like any other, so Save turns on for a draft
    // whose only change is an attached file.
    files.length;

  const clearDraft = () => {
    setDraft(emptyDraft(task));
    setLink('');
    setLinkError('');
    setMode('link');
    setFiles([]);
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
    if (draft.resources.includes(value)) {
      setLinkError('That link is already on this task.');
      return;
    }
    setLinkError('');
    setDraft((current) => ({ ...current, resources: [...current.resources, value] }));
    setLink('');
  };

  const commit = async () => {
    const title = draft.title.trim();
    if (!title) {
      showToast('Task title cannot be empty.', 'warn');
      return;
    }
    // Same guard as the manual task modal: a link typed but never added would otherwise be
    // dropped without a word when Save goes through.
    if (link.trim()) {
      setMode('link');
      setLinkError('Add or clear this link before saving.');
      return;
    }
    const saved = await onSave({
      title,
      description: draft.description.trim(),
      assigneeId: draft.assigneeId,
      purpose_id: draft.purposeId,
      sprint_id: draft.sprintId,
      dueDate: draft.dueDate,
      resources: draft.resources,
      files: files.map((item) => item.file),
    });
    if (saved) {
      // The uploaded files come back as attachments on the refetched candidate, so the
      // staged copies have to go or they would show twice.
      setEditing(false);
      setFiles([]);
      setMode('link');
    }
  };

  // While editing, a link the person took out is kept on screen struck through until Save,
  // the same as on a board task, so Save is the only moment anything is sent.
  const linkRows: LinkRow[] = editing
    ? [
        ...stored.map((url) => ({
          key: `stored-${url}`,
          link: url,
          marked: !draft.resources.includes(url),
        })),
        ...draft.resources
          .filter((url) => !stored.includes(url))
          .map((url) => ({ key: `new-${url}`, link: url, staged: true })),
      ]
    : stored.map((url) => ({ key: `read-${url}`, link: url }));

  return (
    <EditSection
      // Named for everything it governs, and stable across Edit, as on a saved task.
      heading="Candidate details"
      editing={editing}
      canEdit={canEdit}
      dirty={dirty}
      busy={saving}
      onStart={() => {
        clearDraft();
        setEditing(true);
      }}
      onCancel={stopEditing}
      onSave={() => void commit()}
    >
      {editing ? (
        <div className={cn(TERMS, 'mt-3')}>
          <label htmlFor={`ext-title-${task.id}`} className="text-[12px] font-semibold text-muted">
            Title
          </label>
          <input
            id={`ext-title-${task.id}`}
            ref={firstField}
            value={draft.title}
            disabled={saving}
            aria-label="Task title"
            // [title] is NVARCHAR(100) in the database; stopping here beats a save that
            // comes back as a server error.
            maxLength={100}
            onChange={(e) => setDraft((c) => ({ ...c, title: e.target.value }))}
            className={FIELD}
          />

          <label htmlFor={`ext-desc-${task.id}`} className="text-[12px] font-semibold text-muted">
            Description
          </label>
          <textarea
            id={`ext-desc-${task.id}`}
            rows={3}
            value={draft.description}
            disabled={saving}
            aria-label="Task description"
            onChange={(e) => setDraft((c) => ({ ...c, description: e.target.value }))}
            className={cn(FIELD, 'resize-y leading-relaxed')}
          />

          <label
            htmlFor={`ext-assignee-${task.id}`}
            className="text-[12px] font-semibold text-muted"
          >
            Assignee
          </label>
          <select
            id={`ext-assignee-${task.id}`}
            value={draft.assigneeId ?? ''}
            disabled={saving}
            onChange={(e) =>
              setDraft((c) => ({
                ...c,
                assigneeId: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className={FIELD}
          >
            <option value="">Select an assignee</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.fullName || member.name || `Member #${member.id}`}
              </option>
            ))}
          </select>

          <label
            htmlFor={`ext-purpose-${task.id}`}
            className="text-[12px] font-semibold text-muted"
          >
            Purpose
          </label>
          <select
            id={`ext-purpose-${task.id}`}
            value={draft.purposeId ?? ''}
            disabled={saving}
            onChange={(e) =>
              setDraft((c) => ({ ...c, purposeId: e.target.value ? Number(e.target.value) : null }))
            }
            className={FIELD}
          >
            <option value="">No purpose</option>
            {purposes.map((purpose) => (
              <option key={purpose.id} value={purpose.id}>
                {purpose.description}
              </option>
            ))}
          </select>

          <label htmlFor={`ext-sprint-${task.id}`} className="text-[12px] font-semibold text-muted">
            Sprint
          </label>
          <select
            id={`ext-sprint-${task.id}`}
            value={draft.sprintId ?? ''}
            disabled={saving}
            onChange={(e) =>
              setDraft((c) => ({ ...c, sprintId: e.target.value ? Number(e.target.value) : null }))
            }
            className={FIELD}
          >
            <option value="">No sprint</option>
            {sprints.map((sprint) => (
              <option key={sprint.id} value={sprint.id}>
                {sprint.name}
              </option>
            ))}
          </select>

          <span className="text-[12px] font-semibold text-muted">Deadline</span>
          <DateInput
            label="Task deadline"
            value={draft.dueDate}
            disabled={saving}
            placeholder="Set a deadline"
            onChange={(value) => setDraft((c) => ({ ...c, dueDate: value || null }))}
          />
        </div>
      ) : null}

      <div className={cn(editing ? 'mt-3 border-t border-border pt-3' : 'mt-2.5')}>
        {/* Only while editing, when there are detail fields above to tell it apart from.
            Reading, the attachments are the section's only content and the heading has it. */}
        {editing && (
          <div className="task-resource-header">
            <h4 className="m-0 text-[12px] font-semibold text-muted">Attachments</h4>
            <AttachmentModeToggle
              mode={mode}
              busy={saving}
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
        {editing && (
          <StagedFileList
            files={files}
            busy={saving}
            onRemove={(item) =>
              setFiles((current) => current.filter((staged) => staged.id !== item.id))
            }
          />
        )}
        {linkRows.length === 0 && files.length === 0 && (
          <p className={cn('m-0 text-[12.5px] text-muted', editing && 'mt-1')}>
            {editing
              ? 'No attachments yet. Paste a link or attach a file below.'
              : 'Nothing was attached in the chat.'}
          </p>
        )}
        {editing &&
          (mode === 'link' ? (
            <AddLinkField
              value={link}
              error={linkError}
              busy={saving}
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
          ))}
      </div>
    </EditSection>
  );
}

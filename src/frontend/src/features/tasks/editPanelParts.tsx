import { useRef, useState, type ReactNode } from 'react';
import { Button, Icon } from '@/components/ui';
import { cn } from '@/utils/cn';
import { formatResourceLabel } from '@/utils/task';
import {
  FIELD,
  LOCKED_NOTE,
  ROWS,
  stageFiles,
  type AttachmentMode,
  type StagedFile,
} from './editFields';
// The same stylesheet the creation modal uses, so a file row, a badge and the dropzone
// look identical whether a file is attached while creating a task or while editing one.
import './taskCreation.css';

/**
 * The chrome every editable region of the task modal shares.
 *
 * A board task and an extracted candidate reach different endpoints — one has resource ids
 * and three routes, the other replaces its whole link list in a single body — so they keep
 * separate save logic. What they must not keep separate is how they look and behave: the
 * same section frame, the same "2 unsaved changes" counter, the same Cancel that really
 * undoes, the same struck-through link waiting for Save. That is what lives here.
 */

/**
 * A card in the modal's right column that can be folded away.
 *
 * The evaluation and the feedback thread are both this, and both used to carry their own
 * copy of the same hand-written button — ten lines of inline style each, which is also how
 * they drifted apart from the rest of the dialog's styling.
 */
export function CollapsibleCard({
  title,
  defaultExpanded = true,
  children,
}: {
  title: string;
  defaultExpanded?: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <section className="manage-feedback" aria-label={title}>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent p-0 text-left text-ink"
      >
        <h3 className="m-0">{title}</h3>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={16} />
      </button>
      {expanded && <div className="mt-2.5">{children}</div>}
    </section>
  );
}

function unsavedLabel(dirty: number): string {
  if (dirty === 0) return 'No changes yet';
  return dirty === 1 ? '1 unsaved change' : `${dirty} unsaved changes`;
}

/**
 * The frame around the task's editable fields.
 *
 * Reading and editing are two states of one section, so the frame never moves: it tints
 * while a draft is open, says how much is unsaved, and explains itself when the task is
 * frozen. What it no longer holds is the buttons — the dialog's footer carries Edit, Cancel
 * and Save now, beside the actions that move the task — so this is the fields and their
 * surround, and `EditSectionActions` is the pair of them that belongs in a bar.
 */
export function EditSection({
  heading,
  editing,
  dirty,
  locked,
  children,
}: {
  heading: string;
  editing: boolean;
  dirty: number;
  locked?: boolean;
  children: ReactNode;
}) {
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
        {/* The count stays beside the fields it counts, where the change was made, rather
            than travelling to the footer with the Save button. */}
        {editing && (
          <span
            aria-live="polite"
            className={cn('text-[11.5px] font-semibold', dirty > 0 ? 'text-primary' : 'text-muted')}
          >
            {unsavedLabel(dirty)}
          </span>
        )}
      </div>

      {children}

      {!editing && locked && (
        <p className="m-0 mt-3 flex items-start gap-1.5 text-[12.5px] text-muted">
          <Icon name="lock" size={12} className="mt-0.5 shrink-0" />
          <span>{LOCKED_NOTE}</span>
        </p>
      )}
    </section>
  );
}

/**
 * The read/edit switch and the save bar, as one group for a footer.
 *
 * Nothing is sent while editing, so Save is the only moment the task changes and Cancel is a
 * real undo — which is why cancelling a dirty draft asks first. Sitting in the dialog's
 * footer puts that choice next to the actions that carry the task forward, which is where
 * someone looks for "what can I do with this".
 */
export function EditSectionActions({
  editing,
  canEdit,
  dirty,
  busy,
  saveLabel = 'Save changes',
  onStart,
  onCancel,
  onSave,
}: {
  editing: boolean;
  canEdit: boolean;
  dirty: number;
  busy: boolean;
  saveLabel?: string;
  onStart: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const cancel = () => {
    setConfirmingCancel(false);
    onCancel();
  };

  if (!editing) {
    if (!canEdit) return null;
    return (
      <Button size="sm" icon="edit" onClick={onStart}>
        Edit
      </Button>
    );
  }

  if (confirmingCancel) {
    return (
      <>
        <span className="text-[12.5px] font-semibold text-ink">Discard your changes?</span>
        <Button size="sm" onClick={() => setConfirmingCancel(false)}>
          Keep editing
        </Button>
        <Button size="sm" variant="red" onClick={cancel}>
          Discard
        </Button>
      </>
    );
  }

  return (
    <>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => (dirty > 0 ? setConfirmingCancel(true) : cancel())}
      >
        Cancel
      </Button>
      <Button
        size="sm"
        variant="primary"
        disabled={dirty === 0 || busy}
        spinning={busy}
        onClick={onSave}
      >
        {busy ? 'Saving…' : saveLabel}
      </Button>
    </>
  );
}

/** One link in the editor. */
export interface LinkRow {
  /** Row identity for React; also tells a staged link from a stored one. */
  key: string;
  link: string;
  /** Marked for removal: still shown, struck through, until Save. */
  marked?: boolean;
  /** The id the owning panel removes this link by, when it has one. */
  id?: number;
  /** Added in this draft and not sent yet, so removing it just drops it again. */
  staged?: boolean;
}

/**
 * The links of a task: read-only, or editable with removals staged until Save.
 *
 * Used for a board task's resources and for an extracted candidate's attachments alike, so
 * the attachments a candidate was extracted with read exactly like the ones on the board.
 */
export function TaskLinkList({
  rows,
  editing,
  loading,
  busy,
  onMark,
  onUndo,
}: {
  rows: LinkRow[];
  editing: boolean;
  loading?: boolean;
  busy?: boolean;
  onMark?: (row: LinkRow) => void;
  onUndo?: (row: LinkRow) => void;
}) {
  if (loading) return <p className="m-0 mt-1.5 text-[12.5px] text-muted">Loading links…</p>;

  return (
    <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
      {rows.map((row) => {
        const { label, isFile } = formatResourceLabel(row.link);
        return (
          <li key={row.key} className={ROWS}>
            <a
              href={row.link}
              target="_blank"
              rel="noopener noreferrer"
              title={row.link}
              className={cn(
                'inline-flex min-w-0 items-center gap-1.5 break-all text-[13px] hover:underline',
                row.marked ? 'text-muted2 line-through' : 'text-primary',
              )}
            >
              <Icon name={isFile ? 'paperclip' : 'externalLink'} size={12} className="shrink-0" />
              {label}
            </a>
            {editing &&
              (row.marked ? (
                <Button
                  size="xs"
                  icon="rotateCcw"
                  aria-label={`Keep link ${label}`}
                  disabled={busy}
                  onClick={() => onUndo?.(row)}
                  className="w-full"
                >
                  Undo
                </Button>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove link ${label}`}
                  title="Remove this link"
                  disabled={busy}
                  onClick={() => onMark?.(row)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center justify-self-end rounded-md border border-transparent text-muted transition-colors hover:border-red-border hover:bg-red-light hover:text-red disabled:text-muted2"
                >
                  <Icon name="trash" size={12} />
                </button>
              ))}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The files attached in this draft but not uploaded yet.
 *
 * Deliberately the row the creation modal shows for the same thing, badge included: a file
 * waiting to go to Backblaze B2 should not look like one of two different things depending
 * on which dialog attached it.
 */
export function StagedFileList({
  files,
  busy,
  onRemove,
}: {
  files: StagedFile[];
  busy?: boolean;
  onRemove: (file: StagedFile) => void;
}) {
  if (files.length === 0) return null;

  return (
    <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
      {files.map((item) => (
        <li key={item.id} className="task-resource-item">
          <div className="task-resource-item-info">
            <Icon name="paperclip" size={13} className="shrink-0 text-amber" />
            <span className="task-resource-name">{item.name}</span>
            <span className="task-resource-meta">{item.size}</span>
            <span className="task-resource-badge b2-badge">New file</span>
          </div>
          <button
            type="button"
            className="task-resource-remove-btn"
            aria-label={`Remove file ${item.name}`}
            title="Remove this file"
            disabled={busy}
            onClick={() => onRemove(item)}
          >
            <Icon name="close" size={13} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The two buttons that choose between pasting a link and picking a file.
 *
 * Same pair, same order, same icons as on the creation modal, so "add an attachment" is one
 * gesture across the app rather than one per screen.
 */
export function AttachmentModeToggle({
  mode,
  busy,
  onMode,
}: {
  mode: AttachmentMode;
  busy?: boolean;
  onMode: (mode: AttachmentMode) => void;
}) {
  return (
    <div className="task-resource-actions" role="toolbar" aria-label="Add attachments">
      <button
        type="button"
        className={cn('task-resource-icon-btn', mode === 'link' && 'active')}
        aria-pressed={mode === 'link'}
        disabled={busy}
        // Not "Add link": that is the button in the field below, and a screen reader
        // should not hear the same name for choosing the field and for using it.
        title="Attach a link"
        aria-label="Attach a link"
        onClick={() => onMode('link')}
      >
        <Icon name="link" size={15} />
      </button>
      <button
        type="button"
        className={cn('task-resource-icon-btn', mode === 'file' && 'active')}
        aria-pressed={mode === 'file'}
        disabled={busy}
        title="Attach a file"
        aria-label="Attach a file"
        onClick={() => onMode('file')}
      >
        <Icon name="paperclip" size={15} />
      </button>
    </div>
  );
}

/**
 * The file picker: a dropzone that opens the browser's file dialog when it is clicked.
 *
 * Only when it is clicked. The field used to open that dialog by itself as it appeared,
 * which made choosing the paperclip one gesture instead of two but also threw the operating
 * system's file browser over the modal before the person had asked for it. The creation
 * modal never did that, so neither does this.
 */
export function AttachFileField({
  busy,
  onFiles,
}: {
  busy?: boolean;
  onFiles: (files: StagedFile[]) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const open = () => input.current?.click();

  return (
    <div
      className="task-file-dropzone-placeholder mt-2"
      role="button"
      tabIndex={busy ? -1 : 0}
      aria-disabled={busy}
      title="Click to browse files (stored on Backblaze B2)"
      onClick={() => !busy && open()}
      onKeyDown={(event) => {
        if (busy) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        aria-label="Files to attach"
        style={{ display: 'none' }}
        onChange={(event) => {
          const chosen = event.target.files;
          if (chosen && chosen.length > 0) onFiles(stageFiles(chosen));
          // Clearing the input lets the same file be picked again after a removal.
          event.target.value = '';
        }}
      />
      <div className="task-file-dropzone-inner">
        <div className="task-file-dropzone-icon">
          <Icon name="fileUp" size={18} />
        </div>
        <div className="task-file-dropzone-text">
          <span className="task-file-primary-text">
            <strong>Click to upload files</strong> or drag and drop
          </span>
          <span className="task-file-sub-text">
            Files are uploaded to Backblaze B2 when you save
          </span>
        </div>
      </div>
    </div>
  );
}

/** The "paste a link" row, with the validation message under it. */
export function AddLinkField({
  value,
  error,
  busy,
  inputRef,
  onChange,
  onAdd,
}: {
  value: string;
  error: string;
  busy?: boolean;
  inputRef?: (node: HTMLInputElement | null) => void;
  onChange: (value: string) => void;
  onAdd: () => void;
}) {
  return (
    <>
      <div className={cn(ROWS, 'mt-2')}>
        <label>
          <span className="sr-only">Link to add</span>
          <input
            type="url"
            value={value}
            placeholder="https://…"
            aria-invalid={Boolean(error)}
            disabled={busy}
            ref={inputRef}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onAdd();
              }
            }}
            className={FIELD}
          />
        </label>
        <Button size="xs" disabled={busy || !value.trim()} onClick={onAdd} className="w-full">
          Add link
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 mt-1 text-[12.5px] font-semibold text-red">
          {error}
        </p>
      )}
    </>
  );
}

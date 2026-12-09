import { useEffect, useRef, useState } from 'react';
import { useProjectScope } from '@/hooks/useProjectScope';
import type { UpdateTaskMetadataInput } from '@/services/api';
import { taskEditEnabled } from '@/services/api/tasks';
import type { Task } from '@/types';
import { isWebLink, type AttachmentMode, type StagedFile } from './editFields';
import type { LinkRow } from './editPanelParts';
import {
  editLinkRows,
  taskEditAccess,
  taskEditSectionHidden,
  type BoardViewer,
  type TaskEditAccess,
} from './logic';
import type { BoardProject } from './useBoard';
import { useSaveTaskEdits, useTaskResources, type TaskEditCommit } from './useTaskEdit';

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

/** Everything the panel renders and the footer acts on, from one place. */
export interface TaskEditDraft extends TaskEditAccess {
  editing: boolean;
  /** Nothing to read and nothing to change: the section is not rendered at all. */
  hidden: boolean;
  /** How many unsaved changes the draft holds; 0 disables Save. */
  dirty: number;
  busy: boolean;
  purposeId: number | null;
  sprintId: number | null;
  link: string;
  linkError: string;
  mode: AttachmentMode;
  files: StagedFile[];
  linkRows: LinkRow[];
  loadingLinks: boolean;
  /**
   * Ref for the field that takes focus when editing starts: the purpose select, or the link
   * input for a viewer who never reaches the plan fields.
   */
  registerFirstField: (node: HTMLSelectElement | HTMLInputElement | null) => void;
  startEditing: () => void;
  stopEditing: () => void;
  setPurpose: (id: number | null) => void;
  setSprint: (id: number | null) => void;
  setLink: (value: string) => void;
  setMode: (mode: AttachmentMode) => void;
  stageLink: () => void;
  addFiles: (chosen: StagedFile[]) => void;
  removeFile: (item: StagedFile) => void;
  markLink: (row: LinkRow) => void;
  undoLink: (row: LinkRow) => void;
  save: () => void;
}

/**
 * One task's edit draft: who may change what, what has been changed, and the one Save.
 *
 * This used to live inside TaskEditPanel, which worked while the Edit button sat in that
 * panel's own header. It no longer does: the dialog's footer carries it, and the footer and
 * the fields are separate subtrees under the modal. So the state moved up to the one
 * component that renders both, and the two halves read the same object instead of one
 * publishing callbacks to the other — a published `save` closure would capture an old draft
 * and quietly send the wrong thing.
 *
 * Nothing is sent while editing: a select no longer writes on change, and a removed link
 * stays visible, struck through, until Save. That makes one Save the only moment the task
 * changes, and Cancel a real undo.
 *
 * `project` is optional because a task opened from a notification may be outside the board's
 * scope; without one there is nothing to edit, but the hook must still be called.
 */
export function useTaskEditDraft(
  task: Task,
  viewer: BoardViewer,
  userId: number,
  project?: BoardProject,
): TaskEditDraft {
  const access = taskEditAccess(task, viewer, {
    enabled: taskEditEnabled() && Boolean(project),
    managerOfProject: project?.role === 'manager',
  });
  const { canEditLinks } = access;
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

  return {
    ...access,
    editing,
    hidden: taskEditSectionHidden(task, access, readOnlyLinks.length),
    dirty,
    busy: save.isPending,
    purposeId: draft.purposeId,
    sprintId: draft.sprintId,
    link,
    linkError,
    mode,
    files,
    linkRows: editing
      ? editLinkRows(saved, draft.adds, draft.removals)
      : readOnlyLinks.map((url) => ({ key: `read-${url}`, link: url })),
    loadingLinks,
    registerFirstField: (node) => {
      firstField.current = node;
    },
    startEditing,
    stopEditing,
    setPurpose: (id) => setDraft((current) => ({ ...current, purposeId: id })),
    setSprint: (id) => setDraft((current) => ({ ...current, sprintId: id })),
    setLink: (value) => {
      setLink(value);
      if (linkError) setLinkError('');
    },
    setMode: (next) => {
      setMode(next);
      if (next === 'file') setLinkError('');
    },
    stageLink,
    addFiles: (chosen) => setFiles((current) => [...current, ...chosen]),
    removeFile: (item) => setFiles((current) => current.filter((staged) => staged.id !== item.id)),
    markLink: (row) =>
      setDraft((current) =>
        row.staged
          ? { ...current, adds: current.adds.filter((value) => value !== row.link) }
          : { ...current, removals: [...current.removals, row.id as number] },
      ),
    undoLink: (row) =>
      setDraft((current) => ({
        ...current,
        removals: current.removals.filter((id) => id !== row.id),
      })),
    save: () => void commit(),
  };
}

import { useEffect, useRef, useState } from 'react';
import type { UpdateTaskMetadataInput } from '@/services/api';
import { deadlineWithOffset } from '@/services/api/inbox';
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
  title: string;
  description: string;
  dueDate: string;
  purposeId: number | null;
  sprintId: number | null;
  /** Links typed but not sent yet. */
  adds: string[];
  /** Ids of saved links marked for deletion, still shown struck through until Save. */
  removals: number[];
}

const dayOf = (value: string | null | undefined) => (value ? value.slice(0, 10) : '');

const emptyDraft = (task: Task): Draft => ({
  title: task.title,
  description: task.description ?? '',
  dueDate: dayOf(task.dueDate),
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
  title: string;
  description: string;
  dueDate: string;
  titleError: string;
  dueDateError: string;
  purposeId: number | null;
  sprintId: number | null;
  link: string;
  linkError: string;
  mode: AttachmentMode;
  files: StagedFile[];
  linkRows: LinkRow[];
  loadingLinks: boolean;
  /**
   * Ref for the field that takes focus when editing starts: the title input for personal tasks,
   * the purpose select for managers editing project tasks, or the link input for attachment-only
   * viewers.
   */
  registerFirstField: (node: HTMLSelectElement | HTMLInputElement | null) => void;
  startEditing: () => void;
  stopEditing: () => void;
  setTitle: (value: string) => void;
  setDescription: (value: string) => void;
  setDueDate: (value: string) => void;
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

/** Owns the draft while the detail card and editor swap. Only Save writes to the server. */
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
  const { canEditDetails, canPlan, canEditLinks } = access;
  // Read-only viewers also need signed URLs when the board supplies storage keys.
  const needsFileUrls = task.resources?.some((link) => link.startsWith('tasks/'));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(task));
  const [titleError, setTitleError] = useState('');
  const [dueDateError, setDueDateError] = useState('');
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [mode, setMode] = useState<AttachmentMode>('link');
  const [files, setFiles] = useState<StagedFile[]>([]);
  const firstField = useRef<HTMLSelectElement | HTMLInputElement | null>(null);

  const { data: resources, isLoading: loadingLinks } = useTaskResources(
    task.id,
    userId,
    canEditLinks || Boolean(needsFileUrls),
    task.projectId,
  );
  const save = useSaveTaskEdits(task, userId, task.projectId);

  useEffect(() => {
    if (editing) firstField.current?.focus();
  }, [editing]);

  const saved = resources ?? [];
  // Removing a link needs an id, which only the resources endpoint carries — so editing is
  // limited to what it returned. Reading is not: when that endpoint has not answered, or is
  // not reachable at all, fall back to the urls the task record already carries rather than
  // show the task as having no links. `resources === undefined` is the test for "no answer
  // yet"; an answered empty list is a real answer and means the task has none.
  const readOnlyLinks = resources?.map(({ link }) => link) ?? task.resources ?? [];

  // Only the fields that actually moved: a PATCH should not restate what it is not changing.
  const planPatch: UpdateTaskMetadataInput = {};
  const trimmedTitle = draft.title.trim();
  const trimmedDescription = draft.description.trim();
  const initialDueDate = dayOf(task.dueDate);
  const dueDateChanged = canEditDetails && draft.dueDate !== initialDueDate;

  if (canEditDetails && trimmedTitle !== task.title.trim()) {
    planPatch.title = trimmedTitle;
  }
  if (canEditDetails && trimmedDescription !== (task.description ?? '').trim()) {
    planPatch.description = trimmedDescription || null;
  }
  if (dueDateChanged) {
    const formatted = deadlineWithOffset(draft.dueDate);
    if (formatted) planPatch.due_date = formatted;
  }
  if (canPlan && draft.purposeId !== (task.purpose_id ?? null))
    planPatch.purpose_id = draft.purposeId;
  if (canPlan && draft.sprintId !== (task.sprint_id ?? null)) planPatch.sprint_id = draft.sprintId;

  // A staged file is an unsaved change like any other, so Save turns on for a draft whose
  // only change is an attached file.
  const dirty =
    Object.keys(planPatch).length +
    (dueDateChanged && !draft.dueDate ? 1 : 0) +
    (canEditLinks ? draft.adds.length + files.length + draft.removals.length : 0);

  const clearDraft = () => {
    setDraft(emptyDraft(task));
    setTitleError('');
    setDueDateError('');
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
    if (dirty === 0 || save.isPending) return;
    if (canEditDetails) {
      if (!trimmedTitle) {
        setTitleError('A task needs a title.');
        return;
      }
      if (!draft.dueDate) {
        setDueDateError('A task needs a deadline.');
        return;
      }
      const assignedDay = dayOf(task.assignedDate);
      if (dueDateChanged && assignedDay && draft.dueDate < assignedDay) {
        setDueDateError('Deadline cannot be earlier than the task’s created date.');
        return;
      }
    }
    // Same guard as the creation modal: a link typed but never added would otherwise be
    // dropped without a word when Save goes through.
    if (canEditLinks && link.trim()) {
      setMode('link');
      setLinkError('Add or clear this link before saving.');
      return;
    }
    const payload: TaskEditCommit = {
      metadata: Object.keys(planPatch).length ? planPatch : undefined,
      adds: canEditLinks ? draft.adds : [],
      files: canEditLinks ? files.map((item) => item.file) : [],
      removals: canEditLinks ? draft.removals : [],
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
      title: outcome.savedFields > 0 ? task.title : current.title,
      description: outcome.savedFields > 0 ? (task.description ?? '') : current.description,
      dueDate: outcome.savedFields > 0 ? initialDueDate : current.dueDate,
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
    title: draft.title,
    description: draft.description,
    dueDate: draft.dueDate,
    titleError,
    dueDateError,
    purposeId: draft.purposeId,
    sprintId: draft.sprintId,
    link,
    linkError,
    mode,
    files,
    linkRows:
      editing && canEditLinks
        ? editLinkRows(saved, draft.adds, draft.removals)
        : readOnlyLinks.map((url) => ({ key: `read-${url}`, link: url })),
    loadingLinks,
    registerFirstField: (node) => {
      firstField.current = node;
    },
    startEditing,
    stopEditing,
    setTitle: (value) => {
      setDraft((current) => ({ ...current, title: value }));
      if (titleError) setTitleError('');
    },
    setDescription: (value) => setDraft((current) => ({ ...current, description: value })),
    setDueDate: (value) => {
      setDraft((current) => ({ ...current, dueDate: value }));
      if (dueDateError) setDueDateError('');
    },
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

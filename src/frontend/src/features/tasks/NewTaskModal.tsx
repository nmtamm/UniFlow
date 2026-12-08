import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import axios from 'axios';
import { Modal } from '@/components/modals';
import { Button, Icon, Select, Tag } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { useModalsStore } from '@/stores/modalsStore';
import { deadlineWithOffset } from '@/services/api/inbox';
import { isTaskConflict, sprintManagementEnabled } from '@/services/api/tasks';
import type { Member, Task } from '@/types';
import { formatLong, today } from '@/utils/date';
import { formatResourceLabel, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { NewPurposeModal, NewSprintModal } from './SprintSetupModals';
import { useBoardRefresh, useCreateTask, type BoardProject } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import './taskCreation.css';

function defaultAssignee(members: Member[], memberId: number) {
  return members.find(({ id }) => id === memberId)?.id ?? members[0]?.id ?? 0;
}

interface AttachedFileItem {
  id: string;
  file: File;
  name: string;
  size: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function NewTaskModal({
  projects,
  isAll,
  isManager,
  personalEnabled: _personalEnabled,
  member,
  tasks,
  reworkFrom,
  onClose,
}: {
  projects: BoardProject[];
  isAll: boolean;
  isManager: boolean;
  personalEnabled: boolean;
  member: Member;
  tasks: Task[];
  reworkFrom?: Task;
  onClose: () => void;
}) {
  const formId = useId();
  const isReworkMode = Boolean(reworkFrom);
  // Manager defaults to unchecked (Official), Non-manager always checked (Personal) and cannot uncheck
  const [personal, setPersonal] = useState(isReworkMode ? false : !isManager);

  // Managed projects preferred if manager, otherwise all member projects
  const managed = projects.filter(({ role }) => role === 'manager');
  const availableProjects = isManager && managed.length > 0 ? managed : projects;
  const initialProjectId =
    reworkFrom?.projectId ?? availableProjects[0]?.project.id ?? projects[0]?.project.id ?? 0;
  const [projectId, setProjectId] = useState(initialProjectId);
  const target = projects.find(({ project }) => project.id === projectId) ?? projects[0];

  const [assigneeId, setAssigneeId] = useState(
    reworkFrom?.assigneeId ?? defaultAssignee(target?.members ?? [], member.id),
  );
  const [purposeId, setPurposeId] = useState(
    reworkFrom?.purpose_id ?? target?.purposes[0]?.id ?? 0,
  );
  const [sprintId, setSprintId] = useState(reworkFrom?.sprint_id ?? target?.sprints[0]?.id ?? 0);
  const [parentId, setParentId] = useState(reworkFrom?.id ?? 0);
  const [dueDate, setDueDate] = useState(() => {
    if (reworkFrom?.dueDate) {
      const parentDate = reworkFrom.dueDate.slice(0, 10);
      return parentDate >= today() ? parentDate : today();
    }
    return today();
  });
  const [resources, setResources] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const [invalidLink, setInvalidLink] = useState('');
  const [resourceType, setResourceType] = useState<'link' | 'file'>('link');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFileItem[]>([]);
  const [setupModal, setSetupModal] = useState<'purpose' | 'sprint' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const isTargetManager = target?.role === 'manager';
  // A parent may hold one rework child at a time, so a task that already has one is
  // not offered. The task the request came from stays listed as the default choice.
  const parentOptions = tasks
    .filter(
      (task) =>
        task.projectId === target?.project.id &&
        !task.isPersonal &&
        task.status === 'in-review' &&
        (task.childId === null || task.id === reworkFrom?.id),
    )
    .map((task) => ({ value: String(task.id), label: `#${task.id} · ${task.title}` }));
  const canCreateSetup = sprintManagementEnabled();

  // Shared title and description across Personal / Official / Rework modes
  const [title, setTitle] = useState(
    reworkFrom ? `Rework task from task ${reworkFrom.title}` : '',
  );
  const [description, setDescription] = useState('');

  const createTaskMutation = useCreateTask();
  const taskRequest = useBoardRequest('The server could not create the task. Try again.');
  const refresh = useBoardRefresh(member.id);
  const showToast = useToast();
  const busy = taskRequest.busy || createTaskMutation.isPending;
  const error = taskRequest.error;
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  const isDateInvalid = Boolean(dueDate && dueDate < today());

  const canSubmit = Boolean(
    title.trim() &&
    (!isReworkMode || (description.trim() && parentId)) &&
    target &&
    dueDate &&
    !isDateInvalid &&
    (personal
      ? true
      : target.members.some(({ id }) => id === assigneeId)),
  );

  const changeProject = (id: number) => {
    if (isReworkMode) return;
    const next = projects.find(({ project }) => project.id === id);
    if (!next) return;
    setProjectId(id);
    setAssigneeId(defaultAssignee(next.members, member.id));
    setPurposeId(next.purposes[0]?.id ?? 0);
    setSprintId(0);
    setParentId(0);
  };

  const addLink = () => {
    try {
      const candidate = link.trim();
      if (!candidate) return;
      const url = new URL(candidate);
      if (!['https:', 'http:'].includes(url.protocol) || /\s/.test(candidate)) throw new Error();
      if (resources.includes(candidate)) {
        setInvalidLink('This link is already attached.');
        return;
      }
      setResources((previous) => [...previous, candidate]);
      setLink('');
      setInvalidLink('');
    } catch {
      setInvalidLink('Enter a complete HTTP or HTTPS link.');
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const newItems: AttachedFileItem[] = Array.from(files).map((f) => ({
      id: `${f.name}-${f.size}-${Date.now()}-${Math.random()}`,
      file: f,
      name: f.name,
      size: formatFileSize(f.size),
    }));

    setAttachedFiles((prev) => [...prev, ...newItems]);
    showToast(`Attached ${newItems.length} file(s) for Backblaze upload.`, 'info');
    event.target.value = '';
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !canSubmit || !target) return;
    if (link.trim()) {
      setInvalidLink('Add or clear this link before creating the task.');
      return;
    }

    const projectId = target.project.id;
    const taskDueDate = deadlineWithOffset(dueDate) ?? new Date().toISOString();

    void taskRequest.run(async () => {
      try {
        await createTaskMutation.mutateAsync({
          projectId,
          title: title.trim(),
          description: description.trim(),
          assigneeId: personal ? member.id : assigneeId,
          dueDate: taskDueDate,
          personal,
          isRework: isReworkMode,
          purposeId: purposeId || null,
          sprintId: sprintId || null,
          parentId: isReworkMode ? parentId || null : null,
          resources,
          files: attachedFiles.map((item) => item.file),
        });

        const fileNotice =
          attachedFiles.length > 0 ? ` with ${attachedFiles.length} file(s)` : '';
        showToast(
          personal
            ? `Personal task created${fileNotice}.`
            : `Created "${title.trim()}"${fileNotice}.`,
          'success',
        );

        if (isReworkMode && reworkFrom) {
          useModalsStore.getState().clearReworkReview(reworkFrom.id);
        }
        await refresh(projectId);
        onClose();
      } catch (err) {
        if (isTaskConflict(err)) await refresh(projectId);
        const detail = axios.isAxiosError(err) ? String(err.response?.data?.detail ?? '') : '';
        const msg = err instanceof Error ? err.message : '';
        if (
          detail.includes('CK_Task_DueDate') ||
          detail.includes('due_date') ||
          msg.includes('CK_Task_DueDate')
        ) {
          throw new Error('Due date has to be larger than assigned date.');
        }
        throw err;
      }
    });
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        closeDisabled={busy || setupModal !== null}
        className="task-creation"
        icon="plus"
        maxWidth={680}
        title={isReworkMode ? 'Create a rework task' : 'Create task'}
        badge={
          <span
            className={
              isReworkMode
                ? 'task-creation-badge rework'
                : personal
                  ? 'task-creation-badge personal'
                  : 'task-creation-badge'
            }
          >
            {isReworkMode ? 'Rework' : personal ? 'Personal' : 'Official'}
          </span>
        }
        footer={
          <>
            <Button size="md" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div className="task-personal-checkbox-wrapper">
                <label
                  className={`task-personal-checkbox-label ${!isManager || isReworkMode ? 'disabled' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={isReworkMode ? false : personal}
                    disabled={!isManager || isReworkMode || busy}
                    onChange={(e) => {
                      if (isManager && !isReworkMode) {
                        setPersonal(e.target.checked);
                      }
                    }}
                  />
                  <span>Personal task</span>
                </label>
                <div className="task-info-tooltip-wrapper">
                  <button
                    type="button"
                    className="task-info-btn"
                    aria-label="Task type information"
                    tabIndex={-1}
                  >
                    <Icon name="info" size={15} />
                  </button>
                  <div className="task-info-tooltip-content" role="tooltip">
                    <div className="tooltip-item">
                      <strong>Official:</strong> Logged and evaluated in performance reviews.
                    </div>
                    <div className="tooltip-item">
                      <strong>Personal:</strong> Self-tracked checklist; excluded from performance reviews.
                    </div>
                  </div>
                </div>
              </div>

              <Button
                size="md"
                variant="dark"
                type="submit"
                form={formId}
                disabled={busy || !canSubmit}
              >
                {busy
                  ? attachedFiles.length > 0
                    ? 'Creating task & uploading files…'
                    : 'Creating task…'
                  : 'Create task'}
              </Button>
            </div>
          </>
        }
      >
        <form id={formId} onSubmit={submit} aria-busy={busy}>
          {reworkFrom && (() => {
            const parentProject = projects.find(({ project }) => project.id === reworkFrom.projectId);
            const parentAssignee = parentProject?.members.find((m) => m.id === reworkFrom.assigneeId);
            return (
              <section
                aria-label="Parent task details"
                style={{
                  marginBottom: 14,
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--border)',
                  background: 'var(--clay-surface)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="font-mono text-[11px] font-bold text-muted">
                      Parent #{reworkFrom.id}
                    </span>
                    <Tag tone={TASK_STATUS_TONE[reworkFrom.status]}>
                      {TASK_STATUS_LABEL[reworkFrom.status]}
                    </Tag>
                    {reworkFrom.sprint && <Tag tone="ghost">{reworkFrom.sprint}</Tag>}
                  </div>
                  {reworkFrom.dueDate && (
                    <span className="text-[11.5px] font-mono text-muted">
                      Due: {formatLong(reworkFrom.dueDate)}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold text-ink" style={{ marginBottom: 4 }}>
                  {reworkFrom.title}
                </div>
                {reworkFrom.description && (
                  <p
                    className="m-0 text-[12px] text-ink-secondary"
                    style={{ lineHeight: 1.45, marginBottom: 8 }}
                  >
                    {reworkFrom.description}
                  </p>
                )}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    flexWrap: 'wrap',
                    fontSize: 12,
                    color: 'var(--muted)',
                  }}
                >
                  <span>
                    Project:{' '}
                    <strong className="text-ink">
                      {parentProject?.project.name ?? reworkFrom.projectId}
                    </strong>
                  </span>
                  <span>
                    Assignee:{' '}
                    <strong className="text-ink">{parentAssignee?.name ?? 'Unassigned'}</strong>
                  </span>
                  <span>
                    Purpose: <strong className="text-ink">{reworkFrom.purpose ?? 'No purpose'}</strong>
                  </span>
                </div>
                {reworkFrom.resources && reworkFrom.resources.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                      marginTop: 8,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <span className="text-[11px] font-semibold text-muted">Attachments:</span>
                    {reworkFrom.resources.map((res, idx) => {
                      const parsed = formatResourceLabel(res);
                      let label = parsed.label;
                      if (!parsed.isFile) {
                        try {
                          const u = new URL(res);
                          label =
                            u.hostname +
                            (u.pathname !== '/' && u.pathname.length < 24 ? u.pathname : '');
                        } catch {
                          label = res.length > 28 ? `${res.slice(0, 25)}...` : res;
                        }
                      }
                      return (
                        <a
                          key={idx}
                          href={res}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={res}
                          className="inline-flex items-center gap-1 font-mono text-[10.5px] text-primary hover:underline bg-clay-card px-2 py-0.5 rounded border border-border"
                        >
                          <Icon
                            name={parsed.isFile ? 'paperclip' : 'externalLink'}
                            size={10}
                            className="shrink-0"
                          />
                          <span>{label}</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}
          <fieldset disabled={busy} className="task-creation-fields">
            <div className="task-creation-section">
              <label>
                <span className="field-label">
                  Task title<span aria-hidden="true">*</span>
                </span>
                <input
                  type="text"
                  value={title}
                  maxLength={100}
                  placeholder={
                    'e.g. Compile SAD'
                  }
                  required
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label>
                <span className="field-label">
                  Description{isReworkMode && <span aria-hidden="true">*</span>}
                </span>
                <textarea
                  value={description}
                  required={isReworkMode}
                  placeholder={
                    isReworkMode
                      ? 'Explain why this task needs to be reworked...'
                      : 'e.g. Determine the architecture patterns, draw logical view, C1, C2 diagrams, ...'
                  }
                  rows={3}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </label>
            </div>

            <div className="task-creation-section task-creation-grid">
              <div>
                <span id={`${formId}-project-label`} className="field-label">
                  Target Project<span aria-hidden="true">*</span>
                </span>
                <Select
                  id={`${formId}-project`}
                  ariaLabelledBy={`${formId}-project-label`}
                  value={target ? String(target.project.id) : ''}
                  disabled={isReworkMode || !isAll || projects.length === 0}
                  onValueChange={(value) => changeProject(Number(value))}
                  options={projects.map(({ project }) => ({
                    value: String(project.id),
                    label: project.name,
                  }))}
                />
              </div>
              <div>
                {personal ? (
                  <label>
                    <span className="field-label">Assignee</span>
                    <input
                      id={`${formId}-assignee`}
                      type="text"
                      readOnly
                      value={`${member.fullName || member.name} (You)`}
                    />
                  </label>
                ) : (
                  <>
                    <span id={`${formId}-assignee-label`} className="field-label">
                      Assignee<span aria-hidden="true">*</span>
                    </span>
                    <Select
                      id={`${formId}-assignee`}
                      ariaLabelledBy={`${formId}-assignee-label`}
                      value={assigneeId ? String(assigneeId) : ''}
                      placeholder="Choose a project member"
                      required
                      disabled={isReworkMode}
                      onValueChange={(value) => {
                        if (!isReworkMode) setAssigneeId(Number(value));
                      }}
                      options={(target?.members ?? []).map((person) => ({
                        value: String(person.id),
                        label: person.fullName || person.name,
                      }))}
                    />
                  </>
                )}
              </div>
              <div>
                <span id={`${formId}-purpose-label`} className="field-label">
                  Purpose
                </span>
                <Select
                  id={`${formId}-purpose`}
                  ariaLabelledBy={`${formId}-purpose-label`}
                  value={String(purposeId)}
                  onValueChange={(value) => setPurposeId(Number(value))}
                  options={[
                    { value: '0', label: 'No purpose' },
                    ...(target?.purposes ?? []).map((purpose) => ({
                      value: String(purpose.id),
                      label: purpose.description,
                    })),
                  ]}
                  footerAction={
                    isTargetManager
                      ? {
                        label: 'New purpose',
                        onSelect: () => setSetupModal('purpose'),
                      }
                      : undefined
                  }
                />
              </div>
              <label>
                <span className="field-label">
                  Deadline<span aria-hidden="true">*</span>
                </span>
                <input
                  type="date"
                  required={!personal}
                  min={today()}
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  aria-invalid={isDateInvalid ? true : undefined}
                  aria-describedby={isDateInvalid ? `${formId}-date-error` : undefined}
                />
                {isDateInvalid && (
                  <p id={`${formId}-date-error`} className="form-error" role="alert" style={{ marginTop: 4, fontSize: '11.5px' }}>
                    Due date has to be larger than assigned date.
                  </p>
                )}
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
                  value={String(sprintId)}
                  onValueChange={(value) => setSprintId(Number(value))}
                  options={[
                    { value: '0', label: 'Unsprinted' },
                    ...(target?.sprints ?? []).map((sprint) => ({
                      value: String(sprint.id),
                      label: sprint.name,
                    })),
                  ]}
                  footerAction={
                    isTargetManager
                      ? {
                        label: 'New sprint',
                        onSelect: () => setSetupModal('sprint'),
                      }
                      : undefined
                  }
                />
              </div>
              <div>
                <span id={`${formId}-parent-label`} className="field-label">
                  Parent Task{isReworkMode && <span aria-hidden="true">*</span>}
                </span>
                <Select
                  id={`${formId}-parent`}
                  ariaLabelledBy={`${formId}-parent-label`}
                  ariaDescribedBy={`${formId}-parent-hint`}
                  value={String(parentId)}
                  disabled={!isReworkMode}
                  onValueChange={(value) => {
                    if (isReworkMode) setParentId(Number(value));
                  }}
                  options={
                    isReworkMode
                      ? parentOptions
                      : [{ value: '0', label: 'None' }]
                  }
                />
                <p id={`${formId}-parent-hint`} className="task-field-hint">
                  {isReworkMode
                    ? 'The task this rework answers. Only tasks in review that have no rework task yet.'
                    : 'Set only when a task is sent back for rework.'}
                </p>
              </div>
            </div>

            <div className="task-creation-section">
              <div className="task-resource-header">
                <label className="field-label" htmlFor={`${formId}-link`}>
                  Relevant resources and documents
                </label>
                <div className="task-resource-actions" role="toolbar" aria-label="Add resources">
                  <button
                    type="button"
                    className={`task-resource-icon-btn ${resourceType === 'link' ? 'active' : ''}`}
                    onClick={() => {
                      if (link.trim()) {
                        addLink();
                      } else {
                        setResourceType('link');
                        setInvalidLink('');
                        setTimeout(() => linkInputRef.current?.focus(), 50);
                      }
                    }}
                    title="Add link"
                    aria-label="Add link"
                  >
                    <Icon name="link" size={15} />
                  </button>
                  <button
                    type="button"
                    className={`task-resource-icon-btn ${resourceType === 'file' ? 'active' : ''}`}
                    onClick={() => {
                      setResourceType('file');
                      setInvalidLink('');
                      fileInputRef.current?.click();
                    }}
                    title="Attach file"
                    aria-label="Attach file"
                  >
                    <Icon name="paperclip" size={15} />
                  </button>
                </div>
              </div>

              {resourceType === 'link' ? (
                <div className="task-resource-link-input-wrapper">
                  <div className="task-creation-link">
                    <div className="task-resource-input-box">
                      <Icon name="link" size={14} className="task-resource-leading-icon" />
                      <input
                        ref={linkInputRef}
                        id={`${formId}-link`}
                        type="text"
                        value={link}
                        placeholder="Paste URL (e.g. https://...) and press Enter"
                        aria-invalid={Boolean(invalidLink)}
                        aria-describedby={invalidLink ? `${formId}-link-error` : undefined}
                        onChange={(event) => {
                          setLink(event.target.value);
                          setInvalidLink('');
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addLink();
                          }
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className="task-resource-add-icon-btn"
                      onClick={addLink}
                      title="Add URL"
                      aria-label="Add link"
                    >
                      <Icon name="plus" size={15} />
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className="task-file-dropzone-placeholder"
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  title="Click to browse files (Storage: Backblaze B2)"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    style={{ display: 'none' }}
                    onChange={handleFileSelect}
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
                        Files will be stored on Backblaze B2 (Placeholder ready to connect)
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {invalidLink && (
                <p id={`${formId}-link-error`} className="form-error" role="alert">
                  {invalidLink}
                </p>
              )}

              {/* List of attached resources (both links and files) */}
              {(resources.length > 0 || attachedFiles.length > 0) && (
                <div className="flex flex-col gap-1.5 w-full mt-1">
                  {resources.map((resource) => (
                    <div key={resource} className="task-resource-item">
                      <div className="task-resource-item-info">
                        <Icon name="link" size={13} className="shrink-0 text-primary" />
                        <span className="task-resource-name">{resource}</span>
                        <span className="task-resource-badge link-badge">Link</span>
                      </div>
                      <button
                        type="button"
                        className="task-resource-remove-btn"
                        aria-label={`Remove ${resource}`}
                        onClick={() =>
                          setResources((previous) => previous.filter((item) => item !== resource))
                        }
                        title="Remove link"
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                  ))}

                  {attachedFiles.map((item) => (
                    <div key={item.id} className="task-resource-item">
                      <div className="task-resource-item-info">
                        <Icon name="paperclip" size={13} className="shrink-0 text-amber-600" />
                        <span className="task-resource-name">{item.name}</span>
                        <span className="task-resource-meta">{item.size}</span>
                        <span className="task-resource-badge b2-badge">Backblaze File</span>
                      </div>
                      <button
                        type="button"
                        className="task-resource-remove-btn"
                        aria-label={`Remove ${item.name}`}
                        onClick={() =>
                          setAttachedFiles((previous) => previous.filter((f) => f.id !== item.id))
                        }
                        title="Remove file"
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </fieldset>
          {error && (
            <p ref={errorRef} className="form-error task-creation-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </Modal>

      {setupModal === 'purpose' && target && isTargetManager && (
        <NewPurposeModal
          project={target.project}
          memberId={member.id}
          enabled={canCreateSetup}
          onClose={() => setSetupModal(null)}
          onCreated={(id) => {
            setPurposeId(id);
            setSetupModal(null);
          }}
        />
      )}

      {setupModal === 'sprint' && target && isTargetManager && (
        <NewSprintModal
          project={target.project}
          memberId={member.id}
          enabled={canCreateSetup}
          onClose={() => setSetupModal(null)}
          onCreated={(id) => {
            setSprintId(id);
            setSetupModal(null);
          }}
        />
      )}
    </>
  );
}

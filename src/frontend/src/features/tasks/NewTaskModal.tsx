import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import axios from 'axios';
import { Modal } from '@/components/modals';
import { Button, Icon, Select } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { useModalsStore } from '@/stores/modalsStore';
import { deadlineWithOffset } from '@/services/api/inbox';
import { isTaskConflict, sprintManagementEnabled } from '@/services/api/tasks';
import type { Member, Task } from '@/types';
import { today } from '@/utils/date';
import type { StagedFile } from './editFields';
import {
  AddLinkField,
  AttachFileField,
  AttachmentModeToggle,
  StagedFileList,
  TaskLinkList,
} from './editPanelParts';
import { ParentTaskSummary } from './ParentTaskSummary';
import { RequiredMark, TaskSubmitButton } from './TaskFormControls';
import { NewPurposeModal, NewSprintModal } from './SprintSetupModals';
import { useBoardRefresh, useCreateTask, type BoardProject } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import { useTaskDiscard } from './useTaskDiscard';
import './taskCreation.css';

function defaultAssignee(members: Member[], memberId: number) {
  return members.find(({ id }) => id === memberId)?.id ?? members[0]?.id ?? 0;
}

export function NewTaskModal({
  projects,
  isAll,
  isManager,
  member,
  reworkFrom,
  onReworkCreated,
  onClose,
}: {
  projects: BoardProject[];
  isAll: boolean;
  isManager: boolean;
  personalEnabled: boolean;
  member: Member;
  reworkFrom?: Task;
  onReworkCreated?: (parentId: number, projectId: number) => void;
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
  const assignee = target?.members.find(({ id }) => id === assigneeId);
  const [purposeId, setPurposeId] = useState(reworkFrom?.purpose_id ?? 0);
  const [sprintId, setSprintId] = useState(reworkFrom?.sprint_id ?? 0);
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
  const [attachedFiles, setAttachedFiles] = useState<StagedFile[]>([]);
  const [setupModal, setSetupModal] = useState<'purpose' | 'sprint' | null>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const isTargetManager = target?.role === 'manager';
  const canCreateSetup = sprintManagementEnabled();

  // Shared title and description across Personal / Official / Rework modes
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState(
    () => (reworkFrom && useModalsStore.getState().reworkReviews[reworkFrom.id]) ?? '',
  );

  // Snapshot defaults once, including the inherited rework review and deadline.
  const [initial] = useState(() => ({
    personal, projectId, assigneeId, purposeId, sprintId, dueDate, description,
  }));
  const dirty =
    Boolean(title.trim() || link.trim()) ||
    description.trim() !== initial.description.trim() ||
    personal !== initial.personal ||
    projectId !== initial.projectId ||
    assigneeId !== initial.assigneeId ||
    purposeId !== initial.purposeId ||
    sprintId !== initial.sprintId ||
    dueDate !== initial.dueDate ||
    resources.length > 0 ||
    attachedFiles.length > 0;

  const createTaskMutation = useCreateTask();
  const taskRequest = useBoardRequest('The server could not create the task. Try again.');
  const refresh = useBoardRefresh(member.id);
  const showToast = useToast();
  const busy = taskRequest.busy || createTaskMutation.isPending;
  const closeDisabled = busy || setupModal !== null;
  const { close, discardPrompt } = useTaskDiscard(dirty, closeDisabled, onClose);
  const error = taskRequest.error;
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  const isDateInvalid = Boolean(dueDate && dueDate < today());

  function firstError() {
    if (!title.trim()) return 'Enter a task title.';
    if (reworkFrom && !description.trim()) return 'Enter a rework description.';
    if (!target) return 'Choose a target project.';
    if (!personal && !target.members.some(({ id }) => id === assigneeId)) {
      return 'Choose an assignee.';
    }
    if (!dueDate) return 'Choose a deadline.';
    if (isDateInvalid) return 'Choose today or a later deadline.';
    if (reworkFrom && !reworkFrom.id) return 'Open the parent task to start rework.';
    if (link.trim()) return invalidLink || 'Add or clear this link before creating the task.';
  }

  const validationError = firstError();

  const changeProject = (id: number) => {
    if (isReworkMode) return;
    const next = projects.find(({ project }) => project.id === id);
    if (!next) return;
    setProjectId(id);
    setAssigneeId(defaultAssignee(next.members, member.id));
    setPurposeId(0);
    setSprintId(0);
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

  const handleFileSelect = (newItems: StagedFile[]) => {
    setAttachedFiles((prev) => [...prev, ...newItems]);
    showToast(`Attached ${newItems.length} file(s) for Backblaze upload.`, 'info');
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || discardPrompt || validationError || !target) return;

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
          parentId: reworkFrom?.id ?? null,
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

        if (reworkFrom) {
          useModalsStore.getState().clearReworkReview(reworkFrom.id);
        }
        await refresh(projectId, { taskIds: reworkFrom ? [reworkFrom.id] : [] });
        if (reworkFrom && onReworkCreated) {
          onReworkCreated(reworkFrom.id, projectId);
        } else {
          onClose();
        }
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
        onClose={close}
        closeDisabled={closeDisabled}
        className="task-creation task-form"
        icon={isReworkMode ? 'rotateCcw' : 'plus'}
        maxWidth={680}
        title={isReworkMode ? 'Create a rework task' : 'Create task'}
        badge={
          !isReworkMode && (
            <span className={personal ? 'task-creation-badge personal' : 'task-creation-badge'}>
              {personal ? 'Personal' : 'Official'}
            </span>
          )
        }
        footer={
          discardPrompt ?? (
            <>
              <Button size="md" onClick={close} disabled={closeDisabled}>
                Cancel
              </Button>
              <div className="task-form-actions">
                {!isReworkMode && (
                  <div className="task-personal-checkbox-wrapper">
                    <label
                      className={`task-personal-checkbox-label ${!isManager ? 'disabled' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={personal}
                        disabled={!isManager || busy}
                        onChange={(e) => {
                          if (isManager) {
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
                        aria-describedby={`${formId}-task-type`}
                      >
                        <Icon name="info" size={15} />
                      </button>
                      <div id={`${formId}-task-type`} className="task-info-tooltip-content" role="tooltip">
                        <div className="tooltip-item">
                          <strong>Official:</strong> Logged and evaluated in performance reviews.
                        </div>
                        <div className="tooltip-item">
                          <strong>Personal:</strong> Self-tracked checklist; excluded from performance reviews.
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <TaskSubmitButton
                  formId={formId}
                  label={isReworkMode ? 'Create rework task' : 'Create task'}
                  busyLabel={attachedFiles.length > 0 ? 'Creating task & uploading files…' : 'Creating task…'}
                  busy={busy}
                  error={validationError}
                />
              </div>
            </>
          )
        }
      >
        <form id={formId} onSubmit={submit} aria-busy={busy}>
          {reworkFrom && (
            <ParentTaskSummary
              task={reworkFrom}
              projectName={target?.project.name}
              owner={target?.members.find(({ id }) => id === reworkFrom.assigneeId)}
            />
          )}
          <fieldset disabled={busy} className="task-creation-fields">
            <div className="task-creation-section task-creation-grid task-information">
              <label className="task-field-wide">
                <span className="field-label">
                  Task title<RequiredMark />
                </span>
                <input
                  type="text"
                  value={title}
                  maxLength={100}
                  placeholder={isReworkMode ? 'e.g. Fix mobile layout' : 'e.g. Compile SAD'}
                  required
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className="task-field-wide">
                <span className="field-label">
                  Description{isReworkMode && <RequiredMark />}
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
              <hr className="task-information-divider" />
              <div>
                <span id={`${formId}-project-label`} className="field-label">
                  {isReworkMode ? 'Project' : 'Target Project'}<RequiredMark />
                </span>
                {isReworkMode ? (
                  <input
                    aria-labelledby={`${formId}-project-label`}
                    type="text"
                    readOnly
                    value={target?.project.name ?? ''}
                  />
                ) : (
                  <Select
                    id={`${formId}-project`}
                    ariaLabelledBy={`${formId}-project-label`}
                    value={target ? String(target.project.id) : ''}
                    required
                    disabled={!isAll || projects.length === 0}
                    onValueChange={(value) => changeProject(Number(value))}
                    options={projects.map(({ project }) => ({
                      value: String(project.id),
                      label: project.name,
                    }))}
                  />
                )}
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
                      Assignee<RequiredMark />
                    </span>
                    {isReworkMode ? (
                      <input
                        aria-labelledby={`${formId}-assignee-label`}
                        type="text"
                        readOnly
                        value={assignee?.fullName || assignee?.name || ''}
                      />
                    ) : (
                      <Select
                        id={`${formId}-assignee`}
                        ariaLabelledBy={`${formId}-assignee-label`}
                        value={assigneeId ? String(assigneeId) : ''}
                        placeholder="Choose a project member"
                        required
                        onValueChange={(value) => setAssigneeId(Number(value))}
                        options={(target?.members ?? []).map((person) => ({
                          value: String(person.id),
                          label: person.fullName || person.name,
                        }))}
                      />
                    )}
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
              <label className="task-field-wide">
                <span className="field-label">
                  Deadline<RequiredMark />
                </span>
                <input
                  type="date"
                  required
                  min={today()}
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  aria-invalid={isDateInvalid ? true : undefined}
                />
              </label>
            </div>

            <div className="task-creation-section task-creation-resources">
              <div className="task-resource-header">
                <span className="field-label">Relevant resources and documents</span>
                <AttachmentModeToggle
                  mode={resourceType}
                  busy={busy}
                  onMode={(next) => {
                    setResourceType(next);
                    if (next === 'file') setInvalidLink('');
                    else setTimeout(() => linkInputRef.current?.focus(), 50);
                  }}
                />
              </div>
              <div className="task-resource-lists">
                <TaskLinkList
                  rows={resources.map((url) => ({ key: url, link: url, staged: true }))}
                  editing
                  busy={busy}
                  onMark={({ link }) =>
                    setResources((previous) => previous.filter((item) => item !== link))
                  }
                />
                <StagedFileList
                  files={attachedFiles}
                  busy={busy}
                  onRemove={(item) =>
                    setAttachedFiles((previous) => previous.filter((f) => f.id !== item.id))
                  }
                />
              </div>
              {resourceType === 'link' ? (
                <AddLinkField
                  value={link}
                  error={invalidLink}
                  busy={busy}
                  placeholder="Paste URL"
                  inputRef={(node) => {
                    linkInputRef.current = node;
                  }}
                  onChange={(value) => {
                    setLink(value);
                    setInvalidLink('');
                  }}
                  onAdd={addLink}
                />
              ) : (
                <AttachFileField busy={busy} onFiles={handleFileSelect} />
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

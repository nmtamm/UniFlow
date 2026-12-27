import { useId } from 'react';
import { Icon, Tag } from '@/components/ui';
import { useMemberLookup } from '@/hooks/useWorkspace';
import type { Task } from '@/types';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { TaskEditFormModal } from './TaskEditFormModal';
import {
  AddLinkField,
  AttachFileField,
  AttachmentModeToggle,
  StagedFileList,
  TaskLinkList,
} from './editPanelParts';
import type { BoardProject } from './useBoard';
import type { TaskEditDraft } from './useTaskEditDraft';

export function TaskEditModal({
  task,
  project,
  edit,
}: {
  task: Task;
  project: BoardProject;
  edit: TaskEditDraft;
}) {
  const formId = useId();
  const memberOf = useMemberLookup(task.projectId);
  const assignee = memberOf(task.assigneeId);

  return (
    <TaskEditFormModal
      title="Edit task"
      badge={<Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>}
      taskId={task.id}
      projectName={project.project.name}
      dirty={edit.dirty}
      saving={edit.busy}
      canSave={edit.canEdit}
      uploadingFiles={edit.files.length > 0}
      onClose={edit.stopEditing}
      onSave={edit.save}
    >
      <p className="m-0 flex items-center gap-1.5 text-[12px] text-muted">
        <Icon name="lock" size={13} />
        Fields shown in gray are locked.
      </p>
      <div className="task-creation-section">
        <label>
          <span className="field-label">
            Task title{edit.canEditDetails && <span aria-hidden="true">*</span>}
          </span>
          <input
            ref={edit.canEditDetails ? edit.registerFirstField : undefined}
            type="text"
            value={edit.canEditDetails ? edit.title : task.title}
            maxLength={100}
            required={edit.canEditDetails}
            disabled={!edit.canEditDetails}
            aria-invalid={Boolean(edit.titleError)}
            aria-describedby={edit.titleError ? `${formId}-title-error` : undefined}
            onChange={(event) => edit.setTitle(event.target.value)}
          />
          {edit.titleError && (
            <p id={`${formId}-title-error`} className="form-error" role="alert">
              {edit.titleError}
            </p>
          )}
        </label>
        <label>
          <span className="field-label">Description</span>
          <textarea
            value={edit.canEditDetails ? edit.description : (task.description ?? '')}
            rows={3}
            disabled={!edit.canEditDetails}
            onChange={(event) => edit.setDescription(event.target.value)}
          />
        </label>
      </div>

      <div className="task-creation-section task-creation-grid">
        <label>
          <span className="field-label">Project</span>
          <input type="text" value={project.project.name} disabled />
        </label>
        <label>
          <span className="field-label">Assignee</span>
          <input
            type="text"
            value={
              assignee?.fullName ||
              assignee?.name ||
              (task.assigneeId === null ? 'Unassigned' : `Member #${task.assigneeId}`)
            }
            disabled
          />
        </label>
        <label>
          <span className="field-label">Purpose</span>
          <select
            ref={!edit.canEditDetails && edit.canPlan ? edit.registerFirstField : undefined}
            value={edit.purposeId ?? ''}
            disabled={!edit.canPlan}
            onChange={(event) =>
              edit.setPurpose(event.target.value ? Number(event.target.value) : null)
            }
          >
            <option value="">No purpose</option>
            {edit.purposeId !== null &&
              !project.purposes.some(({ id }) => id === edit.purposeId) && (
                <option value={edit.purposeId}>{task.purpose ?? `#${edit.purposeId}`}</option>
              )}
            {project.purposes.map((purpose) => (
              <option key={purpose.id} value={purpose.id}>
                {purpose.description}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="field-label">
            Deadline{edit.canEditDetails && <span aria-hidden="true">*</span>}
          </span>
          <input
            type="date"
            value={edit.canEditDetails ? edit.dueDate : task.dueDate.slice(0, 10)}
            min={
              edit.canEditDetails && task.assignedDate ? task.assignedDate.slice(0, 10) : undefined
            }
            required={edit.canEditDetails}
            disabled={!edit.canEditDetails}
            aria-invalid={Boolean(edit.dueDateError)}
            aria-describedby={edit.dueDateError ? `${formId}-deadline-error` : undefined}
            onChange={(event) => edit.setDueDate(event.target.value)}
          />
          {edit.dueDateError && (
            <p id={`${formId}-deadline-error`} className="form-error" role="alert">
              {edit.dueDateError}
            </p>
          )}
        </label>
        <label>
          <span className="field-label">Sprint</span>
          <select
            value={edit.sprintId ?? ''}
            disabled={!edit.canPlan}
            onChange={(event) =>
              edit.setSprint(event.target.value ? Number(event.target.value) : null)
            }
          >
            <option value="">Unsprinted</option>
            {edit.sprintId !== null && !project.sprints.some(({ id }) => id === edit.sprintId) && (
              <option value={edit.sprintId}>{task.sprint ?? `#${edit.sprintId}`}</option>
            )}
            {project.sprints.map((sprint) => (
              <option key={sprint.id} value={sprint.id}>
                {sprint.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="field-label">Personal</span>
          <input type="text" value={task.isPersonal ? 'Yes' : 'No'} disabled />
        </label>
        {task.parentId != null && (
          <label>
            <span className="field-label">Parent task</span>
            <input type="text" value={`#${task.parentId}`} disabled />
          </label>
        )}
      </div>

      <div className="task-creation-section task-creation-resources">
        <div className="task-resource-header">
          <span className="field-label">Relevant resources and documents</span>
          <AttachmentModeToggle
            mode={edit.mode}
            busy={edit.busy || !edit.canEditLinks}
            onMode={edit.setMode}
          />
        </div>
        {!edit.loadingLinks && edit.linkRows.length === 0 && edit.files.length === 0 && (
          <p className="m-0 text-[12.5px] text-muted">Nothing is attached to this task.</p>
        )}
        <div className="task-resource-lists">
          <TaskLinkList
            rows={edit.linkRows}
            editing={edit.canEditLinks}
            loading={edit.loadingLinks}
            busy={edit.busy}
            onMark={edit.markLink}
            onUndo={edit.undoLink}
          />
          <StagedFileList files={edit.files} busy={edit.busy} onRemove={edit.removeFile} />
        </div>
        {edit.mode === 'link' ? (
          <AddLinkField
            value={edit.link}
            error={edit.linkError}
            busy={edit.busy || !edit.canEditLinks}
            inputRef={!edit.canEditDetails && !edit.canPlan ? edit.registerFirstField : undefined}
            onChange={edit.setLink}
            onAdd={edit.stageLink}
          />
        ) : (
          <AttachFileField busy={edit.busy || !edit.canEditLinks} onFiles={edit.addFiles} />
        )}
      </div>
    </TaskEditFormModal>
  );
}

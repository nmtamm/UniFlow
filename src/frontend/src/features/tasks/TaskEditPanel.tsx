import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import {
  AddLinkField,
  AttachFileField,
  AttachmentModeToggle,
  EditSection,
  StagedFileList,
  TaskLinkList,
} from './editPanelParts';
import { FIELD, TERMS } from './editFields';
import type { BoardProject } from './useBoard';
import type { TaskEditDraft } from './useTaskEditDraft';

/**
 * The editable half of a board task: a manager's sprint and purpose, plus the links the
 * assignee may change too.
 *
 * The draft itself lives in `useTaskEditDraft`, one level up, because the dialog's footer
 * carries Edit, Cancel and Save and the footer is not inside this section. What is left here
 * is the fields, which is all this file ever needed to decide.
 *
 * The frame, counter and link rows come from editPanelParts, which the extracted-candidate
 * panel uses too, so both halves of the task modal read alike.
 */
export function TaskEditPanel({
  task,
  project,
  edit,
}: {
  task: Task;
  project: BoardProject;
  edit: TaskEditDraft;
}) {
  const { editing, canPlan, canEditLinks, busy } = edit;

  if (edit.hidden) return null;

  return (
    <EditSection heading={edit.heading} editing={editing} dirty={edit.dirty} locked={edit.locked}>
      {/* Purpose and sprint are read in the modal's fact grid, which every task kind shows
          alike; this panel only owns changing them, so the two never disagree on screen. */}
      {!task.isPersonal && editing && canPlan && (
        <div className={cn(TERMS, 'mt-3')}>
          <label htmlFor={`purpose-${task.id}`} className="text-[12px] font-semibold text-muted">
            Purpose
          </label>
          <select
            id={`purpose-${task.id}`}
            ref={edit.registerFirstField}
            value={edit.purposeId ?? ''}
            disabled={busy}
            onChange={(event) =>
              edit.setPurpose(event.target.value ? Number(event.target.value) : null)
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
            value={edit.sprintId ?? ''}
            disabled={busy}
            onChange={(event) =>
              edit.setSprint(event.target.value ? Number(event.target.value) : null)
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

      {(editing || edit.linkRows.length > 0 || canEditLinks) && (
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
              <AttachmentModeToggle mode={edit.mode} busy={busy} onMode={edit.setMode} />
            </div>
          )}
          <TaskLinkList
            rows={edit.linkRows}
            editing={editing}
            loading={edit.loadingLinks}
            busy={busy}
            onMark={edit.markLink}
            onUndo={edit.undoLink}
          />

          {editing && <StagedFileList files={edit.files} busy={busy} onRemove={edit.removeFile} />}

          {!edit.loadingLinks &&
            edit.linkRows.length === 0 &&
            (editing ? (
              edit.files.length === 0 && (
                <p className="m-0 mt-1 text-[12.5px] text-muted">
                  {canEditLinks
                    ? 'No attachments yet. Paste a link or attach a file below.'
                    : 'Nothing is attached to this task.'}
                </p>
              )
            ) : (
              <p className="m-0 text-[12.5px] text-muted">Nothing is linked to this task.</p>
            ))}

          {editing && canEditLinks && edit.mode === 'file' && (
            <AttachFileField busy={busy} onFiles={edit.addFiles} />
          )}

          {editing && canEditLinks && edit.mode === 'link' && (
            <AddLinkField
              value={edit.link}
              error={edit.linkError}
              busy={busy}
              inputRef={(node) => {
                if (!canPlan) edit.registerFirstField(node);
              }}
              onChange={edit.setLink}
              onAdd={edit.stageLink}
            />
          )}
        </div>
      )}
    </EditSection>
  );
}

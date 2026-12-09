import { EditSectionActions } from './editPanelParts';
import type { TaskEditDraft } from './useTaskEditDraft';

/**
 * The task dialog's Edit switch, as the footer renders it.
 *
 * One place decides whether the footer offers editing at all, so the button and the section
 * it opens cannot disagree: a section that is not rendered has nothing to edit, and a task
 * in review is frozen and says so in the section rather than here.
 */
export function TaskEditActions({ edit }: { edit: TaskEditDraft }) {
  if (edit.hidden || (!edit.canEdit && !edit.editing)) return null;

  return (
    <EditSectionActions
      editing={edit.editing}
      canEdit={edit.canEdit}
      dirty={edit.dirty}
      busy={edit.busy}
      onStart={edit.startEditing}
      onCancel={edit.stopEditing}
      onSave={edit.save}
    />
  );
}

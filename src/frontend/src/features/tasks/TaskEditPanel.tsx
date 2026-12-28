import { TaskAttachments } from './editPanelParts';
import type { TaskEditDraft } from './useTaskEditDraft';

export function TaskEditPanel({ edit }: { edit: TaskEditDraft }) {
  return (
    <TaskAttachments heading={edit.heading} rows={edit.linkRows} loading={edit.loadingLinks} />
  );
}

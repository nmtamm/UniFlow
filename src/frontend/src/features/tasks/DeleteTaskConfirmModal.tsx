import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import type { Task } from '@/types';

export function DeleteTaskConfirmModal({
  task,
  busy,
  onConfirm,
  onClose,
}: {
  task: Task;
  projectName?: string;
  busy: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const isPersonal = task.isPersonal;
  const title = isPersonal ? 'Delete personal task?' : 'Delete pending task?';
  const note = isPersonal
    ? 'This cannot be undone.'
    : 'Linked notifications and attachments will also be removed, and this cannot be undone.';

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      maxWidth={480}
      className="status-confirm-modal"
      footerAlign="end"
      icon="trash"
      iconStyle="red"
      title={title}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="red"
            size="sm"
            icon={busy ? 'loader' : undefined}
            spinning={busy}
            disabled={busy}
            autoFocus
            className="task-delete-confirm-btn"
            onClick={() => void onConfirm()}
          >
            {busy ? 'Deleting…' : 'Delete task'}
          </Button>
        </>
      }
    >
      <div className="status-confirm-body">
        <p className="status-confirm-message">
          Do you want to permanently delete <strong>{task.title}</strong>?
        </p>
        <p className="status-confirm-note">{note}</p>
      </div>
    </Modal>
  );
}

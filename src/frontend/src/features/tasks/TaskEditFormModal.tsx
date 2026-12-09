import { useId, useState, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { cn } from '@/utils/cn';
import './taskCreation.css';

export function TaskEditFormModal({
  title,
  badge,
  taskId,
  projectName,
  dirty,
  saving,
  canSave,
  uploadingFiles,
  onClose,
  onSave,
  children,
}: {
  title: string;
  badge: ReactNode;
  taskId: number;
  projectName: string;
  dirty: number;
  saving: boolean;
  canSave: boolean;
  uploadingFiles: boolean;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const canSubmit = canSave && dirty > 0 && !saving;
  const unsaved =
    dirty === 0 ? 'No changes yet' : dirty === 1 ? '1 unsaved change' : `${dirty} unsaved changes`;

  const close = () => {
    if (saving) return;
    if (dirty > 0) {
      setConfirmingCancel(true);
      return;
    }
    onClose();
  };

  return (
    <Modal
      open
      onClose={close}
      closeDisabled={saving}
      className="task-creation task-edit-form"
      icon="edit"
      maxWidth={680}
      title={title}
      badge={badge}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono">#{taskId}</span>
          <span aria-hidden>·</span>
          <span>{projectName}</span>
        </span>
      }
      footer={
        confirmingCancel ? (
          <>
            <span className="text-[13px] font-semibold text-ink">Discard your changes?</span>
            <div className="flex items-center gap-2.5">
              <Button size="md" onClick={() => setConfirmingCancel(false)}>
                Keep editing
              </Button>
              <Button size="md" variant="red" onClick={onClose}>
                Discard
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button size="md" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <div className="flex flex-wrap items-center justify-end gap-x-3.5 gap-y-1">
              <span
                aria-live="polite"
                className={cn(
                  'text-[12px] font-semibold',
                  dirty > 0 ? 'text-primary' : 'text-muted',
                )}
              >
                {unsaved}
              </span>
              <Button
                size="md"
                variant="dark"
                type="submit"
                form={formId}
                spinning={saving}
                disabled={!canSubmit}
              >
                {saving
                  ? uploadingFiles
                    ? 'Saving & uploading files…'
                    : 'Saving…'
                  : 'Save changes'}
              </Button>
            </div>
          </>
        )
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && !confirmingCancel) onSave();
        }}
        aria-busy={saving}
      >
        <fieldset disabled={saving || !canSave} className="task-creation-fields">
          {children}
        </fieldset>
      </form>
    </Modal>
  );
}

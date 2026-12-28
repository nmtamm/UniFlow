import { useId, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { cn } from '@/utils/cn';
import { TaskSubmitButton } from './TaskFormControls';
import { useTaskDiscard } from './useTaskDiscard';
import './taskCreation.css';

export function TaskEditFormModal({
  title,
  badge,
  taskId,
  projectName,
  dirty,
  saving,
  canSave,
  validationError,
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
  validationError?: string;
  uploadingFiles: boolean;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  const { close, discardPrompt } = useTaskDiscard(dirty > 0, saving, onClose);
  const canSubmit = canSave && dirty > 0 && !saving && !validationError;
  const hint = canSave
    ? validationError || (dirty === 0 ? 'Make a change before saving.' : undefined)
    : undefined;
  const unsaved =
    dirty === 0 ? 'No changes yet' : dirty === 1 ? '1 unsaved change' : `${dirty} unsaved changes`;

  return (
    <Modal
      open
      onClose={close}
      closeDisabled={saving}
      className="task-creation task-edit-form task-form"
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
        discardPrompt ?? (
          <>
            <Button size="md" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <div className="task-form-actions">
              <span
                aria-live="polite"
                className={cn(
                  'text-[12px] font-semibold',
                  dirty > 0 ? 'text-primary' : 'text-muted',
                )}
              >
                {unsaved}
              </span>
              <TaskSubmitButton
                formId={formId}
                label="Save changes"
                busyLabel={uploadingFiles ? 'Saving & uploading files…' : 'Saving…'}
                busy={saving}
                disabled={!canSubmit}
                error={hint}
              />
            </div>
          </>
        )
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && !discardPrompt) onSave();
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

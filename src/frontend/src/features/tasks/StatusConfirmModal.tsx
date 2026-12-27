import { Modal } from '@/components/modals';
import { Button, type IconName } from '@/components/ui';
import type { Task } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';

export type ConfirmableStatus = 'to-do' | 'on-going' | 'in-review';

interface TransitionCopy {
  title: string;
  icon: IconName;
  confirmLabel: string;
  note?: string;
}

const TRANSITION_COPY: Record<ConfirmableStatus, TransitionCopy> = {
  'to-do': {
    title: 'Accept this task?',
    icon: 'check',
    confirmLabel: 'Accept task',
  },
  'on-going': {
    title: 'Start this task?',
    icon: 'play',
    confirmLabel: 'Move to On Going',
  },
  'in-review': {
    title: 'Send task to review?',
    icon: 'arrowUpRight',
    confirmLabel: 'Move to In Review',
    note: 'Editing is locked while your manager reviews this task.',
  },
};

export function StatusConfirmModal({
  task,
  targetStatus,
  busy,
  onConfirm,
  onClose,
}: {
  task: Task;
  targetStatus: ConfirmableStatus;
  projectName?: string;
  busy: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const copy = TRANSITION_COPY[targetStatus];
  const fromLabel = TASK_STATUS_LABEL[task.status];
  const toLabel = TASK_STATUS_LABEL[targetStatus];

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      maxWidth={480}
      className="status-confirm-modal"
      footerAlign="end"
      icon={copy.icon}
      iconStyle="soft"
      title={copy.title}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            icon={busy ? 'loader' : undefined}
            spinning={busy}
            disabled={busy}
            autoFocus
            className="task-advance-btn"
            onClick={() => void onConfirm()}
          >
            {busy ? 'Moving…' : copy.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="status-confirm-body">
        <p className="status-confirm-message">
          Do you want to move <strong>{task.title}</strong> from <strong>{fromLabel}</strong> to{' '}
          <strong>{toLabel}</strong>?
        </p>
        {copy.note && <p className="status-confirm-note">{copy.note}</p>}
      </div>
    </Modal>
  );
}

import { Modal } from '@/components/modals';
import { Button, Icon, Tag, type ButtonVariant, type IconName } from '@/components/ui';
import type { Task } from '@/types';
import { formatLong } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';

export type ConfirmableStatus = 'to-do' | 'on-going' | 'in-review';

interface TransitionCopy {
  title: string;
  icon: IconName;
  iconStyle: 'soft' | 'amber';
  accent?: 'amber';
  buttonVariant: ButtonVariant;
  confirmLabel: string;
  note: string;
}

const TRANSITION_COPY: Record<ConfirmableStatus, TransitionCopy> = {
  'to-do': {
    title: 'Accept this task?',
    icon: 'check',
    iconStyle: 'soft',
    buttonVariant: 'green',
    confirmLabel: 'Accept task',
    note: 'Accepting moves this task to To do so you can begin working on it.',
  },
  'on-going': {
    title: 'Start this task?',
    icon: 'play',
    iconStyle: 'soft',
    buttonVariant: 'primary',
    confirmLabel: 'Move to In progress',
    note: 'Status moves forward only — once moved to In progress, this task cannot return to To do.',
  },
  'in-review': {
    title: 'Send task to review?',
    icon: 'arrowUpRight',
    iconStyle: 'amber',
    accent: 'amber',
    buttonVariant: 'amber',
    confirmLabel: 'Move to In review',
    note: 'Status moves forward only — once sent to In review, this task cannot return to In progress.',
  },
};

export function StatusConfirmModal({
  task,
  targetStatus,
  projectName,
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
  const subtitleParts = [
    task.isPersonal ? 'Personal task' : `#${task.id}`,
    projectName,
  ].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      maxWidth={440}
      footerAlign="end"
      icon={copy.icon}
      iconStyle={copy.iconStyle}
      accent={copy.accent}
      title={copy.title}
      subtitle={subtitleParts.join(' · ')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={copy.buttonVariant}
            size="sm"
            icon={busy ? 'loader' : copy.icon}
            spinning={busy}
            disabled={busy}
            autoFocus
            onClick={() => void onConfirm()}
          >
            {busy ? 'Moving…' : copy.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border border-border bg-clay-card px-3.5 py-3 shadow-card-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="m-0 text-[14px] font-bold leading-snug text-ink break-words">
              {task.title}
            </p>
            {task.isPersonal && <Tag tone="purple">Personal</Tag>}
          </div>
          {(task.dueDate || task.sprint) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-muted">
              {task.dueDate && (
                <span className="inline-flex items-center gap-1">
                  <Icon name="calendar" size={12} className="shrink-0 opacity-80" />
                  <span>Due {formatLong(task.dueDate)}</span>
                </span>
              )}
              {task.sprint && (
                <span className="rounded border border-border/70 bg-surface2 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-secondary">
                  {task.sprint}
                </span>
              )}
            </div>
          )}
        </div>

        <div
          aria-label={`Status change from ${TASK_STATUS_LABEL[task.status]} to ${TASK_STATUS_LABEL[targetStatus]}`}
          className="flex items-center justify-center gap-3 rounded-xl border border-border bg-clay-card px-3.5 py-2.5"
        >
          <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          <Icon name="chevronRight" size={15} className="shrink-0 text-muted" aria-hidden="true" />
          <Tag tone={TASK_STATUS_TONE[targetStatus]}>{TASK_STATUS_LABEL[targetStatus]}</Tag>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface2/60 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary">
          <Icon name="info" size={14} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <span>{copy.note}</span>
        </div>
      </div>
    </Modal>
  );
}

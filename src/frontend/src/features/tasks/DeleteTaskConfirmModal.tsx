import { Modal } from '@/components/modals';
import { Button, Icon, Tag } from '@/components/ui';
import type { Task } from '@/types';
import { formatLong } from '@/utils/date';
import { TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';

export function DeleteTaskConfirmModal({
  task,
  projectName,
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
    ? 'This personal task will be permanently deleted from your board.'
    : 'This pending task and any linked notifications or attachments will be permanently deleted.';
  const subtitleParts = [isPersonal ? 'Personal task' : `#${task.id}`, projectName].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      maxWidth={440}
      footerAlign="end"
      icon="trash"
      iconStyle="red"
      title={title}
      subtitle={subtitleParts.join(' · ')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="red"
            size="sm"
            icon={busy ? 'loader' : 'trash'}
            spinning={busy}
            disabled={busy}
            autoFocus
            onClick={() => void onConfirm()}
          >
            {busy ? 'Deleting…' : 'Delete task'}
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
            {isPersonal ? (
              <Tag tone="purple">Personal</Tag>
            ) : (
              <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
            )}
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

        {/* This band read `bg-red-bg` before, which Tailwind never defined here (the red
            scale is DEFAULT/light/border), so it had no background at all. `bg-red-light`
            is the token it meant, and the candidate dialog's band now matches it. */}
        <div className="flex items-start gap-2 rounded-lg border border-red-border bg-red-light px-3 py-2 text-[12px] leading-relaxed text-red">
          <Icon name="alertTriangle" size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{note}</span>
        </div>
      </div>
    </Modal>
  );
}

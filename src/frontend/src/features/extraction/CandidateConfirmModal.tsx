import { Modal } from '@/components/modals';
import { Button, Icon, Tag } from '@/components/ui';
import { formatLong } from '@/utils/date';

/** Which of the two decisions is being confirmed. */
export type CandidateDecision = 'confirm' | 'discard';

/**
 * The confirmation step for a candidate's two irreversible decisions.
 *
 * A board task asks before it is deleted or moved forward, and a candidate's decisions are
 * no smaller: confirming creates a real task and notifies a person, discarding throws the
 * extraction away. So this is the board's confirmation dialog in the candidate's vocabulary
 * — same width, same summary card, same Cancel-then-act footer — and it replaces the detail
 * dialog while it is open rather than stacking on top of it, as the board's does.
 */
export function CandidateConfirmModal({
  decision,
  title,
  candidateId,
  projectName,
  dueDate,
  sprint,
  assigneeName,
  attachments,
  busy,
  onConfirm,
  onClose,
}: {
  decision: CandidateDecision;
  title: string;
  candidateId: number;
  projectName?: string;
  dueDate: string | null;
  sprint: string | null;
  assigneeName: string | null;
  attachments: number;
  busy: boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const discarding = decision === 'discard';
  const subtitleParts = [`#${candidateId}`, projectName].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      maxWidth={440}
      footerAlign="end"
      icon={discarding ? 'trash' : 'check'}
      iconStyle={discarding ? 'red' : 'soft'}
      title={discarding ? 'Discard this candidate?' : 'Confirm this task?'}
      subtitle={subtitleParts.join(' · ')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={discarding ? 'red' : 'primary'}
            size="sm"
            icon={busy ? 'loader' : discarding ? 'trash' : 'check'}
            spinning={busy}
            disabled={busy}
            autoFocus
            onClick={() => void onConfirm()}
          >
            {busy
              ? discarding
                ? 'Discarding…'
                : 'Confirming…'
              : discarding
                ? 'Discard candidate'
                : 'Confirm task'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border border-border bg-clay-card px-3.5 py-3 shadow-card-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="m-0 text-[14px] font-bold leading-snug text-ink break-words">{title}</p>
            <Tag tone="klein">Candidate</Tag>
          </div>
          {(dueDate || sprint || attachments > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-muted">
              {dueDate && (
                <span className="inline-flex items-center gap-1">
                  <Icon name="calendar" size={12} className="shrink-0 opacity-80" />
                  <span>Due {formatLong(dueDate)}</span>
                </span>
              )}
              {sprint && (
                <span className="rounded border border-border/70 bg-surface2 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-secondary">
                  {sprint}
                </span>
              )}
              {attachments > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Icon name="paperclip" size={12} className="shrink-0 opacity-80" />
                  <span>
                    {attachments} {attachments === 1 ? 'attachment' : 'attachments'}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Who hears about this, which is the whole point of confirming. */}
        {!discarding && assigneeName && (
          <div
            aria-label="Assignee"
            className="flex items-center justify-center gap-2 rounded-xl border border-border bg-clay-card px-3.5 py-2.5 text-[12.5px] text-ink-secondary"
          >
            <Icon name="user" size={14} className="shrink-0 text-muted" aria-hidden="true" />
            <span>
              Goes to <span className="font-semibold text-ink">{assigneeName}</span>
            </span>
          </div>
        )}

        <div
          className={
            discarding
              ? 'flex items-start gap-2 rounded-lg border border-red-border bg-red-light px-3 py-2 text-[12px] leading-relaxed text-red'
              : 'flex items-start gap-2 rounded-lg border border-border/70 bg-surface2/60 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary'
          }
        >
          <Icon
            name={discarding ? 'alertTriangle' : 'info'}
            size={14}
            className={discarding ? 'mt-0.5 shrink-0' : 'mt-0.5 shrink-0 text-muted'}
            aria-hidden="true"
          />
          <span>
            {discarding
              ? 'This candidate and the attachments added to it will be permanently deleted. Nothing reaches the board.'
              : 'Confirming creates the task and sends it to the assignee, who can then accept it or ask for a change. It leaves the candidate list for good.'}
          </span>
        </div>
      </div>
    </Modal>
  );
}

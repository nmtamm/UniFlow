import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DateTimePicker,
  Icon,
  LoadingState,
} from '@/components/ui';
import type { CycleTrackingSnapshot, PendingReviewerItem } from '@/types';
import {
  cycleDeadlineInputValue,
  formatCycleDeadline,
  serializeCycleDeadline,
  validateExtendedDeadline,
} from './logic';

interface ResolveDeadlineModalProps {
  onClose: () => void;
  snapshot: CycleTrackingSnapshot | undefined;
  errorMessage: string | null;
  isSubmitting: boolean;
  onRetry: () => void;
  onSaveDeadline: (extendedDeadline: string, skippedReviewerIds: string[]) => void;
}

export function ResolveDeadlineModal({
  onClose,
  snapshot,
  errorMessage,
  isSubmitting,
  onRetry,
  onSaveDeadline,
}: ResolveDeadlineModalProps) {
  const [deadlineDraft, setDeadlineDraft] = useState<string>();
  const [deadlineError, setDeadlineError] = useState<string | null>(null);
  const [isDeadlineShaking, setIsDeadlineShaking] = useState(false);
  const [confirmExtendOpen, setConfirmExtendOpen] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const triggerDeadlineShake = (message: string) => {
    setDeadlineError(message);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setIsDeadlineShaking(true);
    shakeTimerRef.current = window.setTimeout(() => {
      setIsDeadlineShaking(false);
      shakeTimerRef.current = null;
    }, 550);
  };

  const storedDeadline = snapshot?.cycle.deadline ?? '';
  const extendedDeadline = deadlineDraft ?? cycleDeadlineInputValue(storedDeadline);
  const deadline = deadlineDraft === undefined ? storedDeadline : serializeCycleDeadline(deadlineDraft);
  const blockingDeadlineError = snapshot ? validateExtendedDeadline(extendedDeadline) : null;
  const activeDeadlineError = deadlineError ?? blockingDeadlineError;

  const handleDeadlineChange = (nextDeadline: string) => {
    const err = validateExtendedDeadline(nextDeadline);
    if (err) {
      setDeadlineDraft('');
      triggerDeadlineShake(err);
      return;
    }
    setDeadlineError(null);
    setIsDeadlineShaking(false);
    setDeadlineDraft(nextDeadline);
  };

  const pendingReviewers = snapshot?.pendingReviewers.filter((reviewer) => !reviewer.skipped) ?? [];
  const groupedByReviewee: Array<{
    revieweeId: string;
    revieweeName: string;
    items: PendingReviewerItem[];
  }> = [];
  const groupIndex = new Map<string, number>();
  for (const item of pendingReviewers) {
    const existingIdx = groupIndex.get(item.revieweeId);
    if (existingIdx === undefined) {
      groupIndex.set(item.revieweeId, groupedByReviewee.length);
      groupedByReviewee.push({
        revieweeId: item.revieweeId,
        revieweeName: item.revieweeName,
        items: [item],
      });
    } else {
      groupedByReviewee[existingIdx].items.push(item);
    }
  }

  const canSubmit = Boolean(snapshot) && !isSubmitting;

  return (
    <>
      <Dialog
        open
        onOpenChange={(next) => !next && !isSubmitting && !confirmExtendOpen && onClose()}
      >
      <DialogContent
        className="pr-clay-dialog pr-scope"
        style={{ maxWidth: 680 }}
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-dtp-open]')) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Extend Deadline &amp; Pending Reviewers</DialogTitle>
          <DialogDescription>
            Set a new submission deadline to reopen peer reviews for everyone. Pending reviewers can
            submit, and submitted reviewers can edit until the new deadline.
          </DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <div>
            <p role="alert">
              Could not load the cycle deadline and pending reviewers. {errorMessage}
            </p>
            <Button variant="ghost" onClick={onRetry} disabled={isSubmitting}>
              Retry
            </Button>
          </div>
        ) : snapshot ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label className="ws-section-label" htmlFor="extended-cycle-deadline">
                Extended Deadline
              </label>
              <DateTimePicker
                id="extended-cycle-deadline"
                mode="datetime"
                value={extendedDeadline}
                placeholder="-- --, ----, --:--"
                shaking={isDeadlineShaking}
                onChange={handleDeadlineChange}
                disabled={isSubmitting}
              />
              {activeDeadlineError && (
                <p className="cycle-deadline-error" role="alert">
                  <Icon name="alert" size={14} />
                  <span>{activeDeadlineError}</span>
                </p>
              )}
            </div>

            <div>
              <div className="ws-section-label" style={{ marginBottom: '0.45rem' }}>
                Pending Reviewers ({pendingReviewers.length})
              </div>
              {groupedByReviewee.length === 0 ? (
                <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                  No pending reviewers remaining.
                </p>
              ) : (
                <div className="rdm-pending-tray">
                  {groupedByReviewee.map((group) => (
                    <div key={group.revieweeId} className="rdm-reviewee-row">
                      <div className="rdm-reviewee-col">
                        <span className="rdm-reviewee-name">{group.revieweeName}</span>
                        <span className="rdm-reviewee-count">
                          {group.items.length} overdue
                        </span>
                      </div>
                      <div className="rdm-reviewers-list">
                        {group.items.map((item) => (
                          <div key={item.id} className="rdm-reviewer-item">
                            <span className="rdm-reviewer-name">{item.reviewerName}</span>
                            <span className="rdm-reviewer-type">
                              {item.type === 'Self-Review' ? 'Self' : 'Peer'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <LoadingState
            size="sm"
            title="Loading cycle deadline and pending reviewers..."
          />
        )}

        <DialogFooter className="pr-clay-dialog-footer">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            className="ws-commit-btn"
            disabled={!canSubmit || !extendedDeadline || !deadline || Boolean(blockingDeadlineError)}
            onClick={() => setConfirmExtendOpen(true)}
          >
            Save Extension
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {confirmExtendOpen && Boolean(deadline) && (
      <Dialog
        open
        onOpenChange={(next) => !next && !isSubmitting && setConfirmExtendOpen(false)}
      >
        <DialogContent className="pr-clay-dialog" style={{ maxWidth: 460 }}>
          <div className="pr-scope">
            <DialogHeader>
              <DialogTitle style={{ fontSize: '1.08rem', fontWeight: 700 }}>
                Confirm Deadline Extension?
              </DialogTitle>
              <DialogDescription
                style={{ fontSize: '0.84rem', color: 'var(--cd-text-body)', marginTop: '0.35rem' }}
              >
                The submission deadline will be updated to{' '}
                <strong>{formatCycleDeadline(deadline)}</strong>.
              </DialogDescription>
            </DialogHeader>
            <div className="calib-confirm-warning-box" role="alert">
              <Icon name="alertTriangle" size={16} />
              <span>
                This will move the cycle back to <strong>Peer Reviewing</strong>. Pending reviewers
                can submit, and submitted reviewers can edit their reviews until the new deadline.
              </span>
            </div>
            <DialogFooter className="pr-clay-dialog-footer">
              <Button
                variant="ghost"
                disabled={isSubmitting}
                onClick={() => setConfirmExtendOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                icon="calendar"
                iconSize={15}
                className="ws-commit-btn"
                disabled={isSubmitting}
                onClick={() => {
                  setConfirmExtendOpen(false);
                  onSaveDeadline(deadline, []);
                }}
              >
                {isSubmitting ? 'Confirming...' : 'Confirm'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    )}
    </>
  );
}

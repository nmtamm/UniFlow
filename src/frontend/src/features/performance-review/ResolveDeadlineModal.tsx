import { useState } from 'react';
import {
  Button,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tag,
} from '@/components/ui';
import type { CycleTrackingSnapshot } from '@/types';

interface ResolveDeadlineModalProps {
  onClose: () => void;
  snapshot: CycleTrackingSnapshot | undefined;
  errorMessage: string | null;
  isSubmitting: boolean;
  onRetry: () => void;
  onSaveDeadline: (extendedDeadline: string, skippedReviewerIds: string[]) => void;
  onSkipAll: (reviewerIds: string[]) => void;
}

export function ResolveDeadlineModal({
  onClose,
  snapshot,
  errorMessage,
  isSubmitting,
  onRetry,
  onSaveDeadline,
  onSkipAll,
}: ResolveDeadlineModalProps) {
  const [deadlineDraft, setDeadlineDraft] = useState<string>();
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const extendedDeadline = deadlineDraft ?? snapshot?.cycle.deadline ?? '';
  const pendingReviewers = snapshot?.pendingReviewers.filter((reviewer) => !reviewer.skipped) ?? [];
  const pendingIds = pendingReviewers.map((reviewer) => reviewer.id);
  const canSubmit = Boolean(snapshot) && !isSubmitting;

  const toggleSkip = (id: string) => {
    setSkippedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent style={{ maxWidth: 620 }}>
        <DialogHeader>
          <DialogTitle>Resolve Overdue Deadlines</DialogTitle>
          <DialogDescription>
            Extend the cycle deadline or skip overdue reviewers to proceed with Manager calibration.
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
              <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
                Extended Deadline
              </div>
              <DateInput
                label="Extended Deadline"
                value={extendedDeadline}
                onChange={setDeadlineDraft}
                disabled={isSubmitting}
              />
            </div>

            <div>
              <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
                Pending Reviewers
              </div>
              {pendingReviewers.length === 0 ? (
                <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                  No pending reviewers remaining.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {pendingReviewers.map((item) => {
                    const isSkipped = skippedIds.includes(item.id);
                    return (
                      <div key={item.id} className="ws-pending-row">
                        <div>
                          <strong>{item.reviewerName}</strong>{' '}
                          <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                            ({item.type} for {item.revieweeName})
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          {isSkipped && <Tag tone="amber">Skipped</Tag>}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSubmitting}
                            onClick={() => toggleSkip(item.id)}
                          >
                            {isSkipped ? 'Undo' : 'Skip'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <p role="status">Loading cycle deadline and pending reviewers...</p>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            variant="ghost"
            disabled={!canSubmit || pendingIds.length === 0}
            onClick={() => onSkipAll(pendingIds)}
          >
            Skip all & Proceed
          </Button>
          <Button
            variant="primary"
            disabled={!canSubmit || !extendedDeadline}
            onClick={() =>
              onSaveDeadline(
                extendedDeadline,
                pendingIds.filter((id) => skippedIds.includes(id)),
              )
            }
          >
            Save Extension
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

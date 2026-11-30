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
import type { PendingReviewerItem } from '@/types';

interface ResolveDeadlineModalProps {
  open: boolean;
  onClose: () => void;
  defaultDeadline: string;
  pendingReviewers: PendingReviewerItem[];
  onSaveDeadline: (extendedDeadline: string, skippedReviewerIds: string[]) => Promise<void>;
  onSkipAll: (reviewerIds: string[]) => Promise<void>;
}

export function ResolveDeadlineModal({
  open,
  onClose,
  defaultDeadline,
  pendingReviewers,
  onSaveDeadline,
  onSkipAll,
}: ResolveDeadlineModalProps) {
  const [extendedDeadline, setExtendedDeadline] = useState(defaultDeadline || '2026-10-14');
  const [skippedIds, setSkippedIds] = useState<string[]>([]);

  const toggleSkip = (id: string) => {
    setSkippedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent style={{ maxWidth: 620 }}>
        <DialogHeader>
          <DialogTitle>Resolve Overdue Deadlines</DialogTitle>
          <DialogDescription>
            Extend the cycle deadline or skip overdue reviewers to proceed with Manager
            calibration.
          </DialogDescription>
        </DialogHeader>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
              Extended Deadline
            </div>
            <DateInput
              label="Extended Deadline"
              value={extendedDeadline}
              onChange={setExtendedDeadline}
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
                  const isSkipped = item.skipped || skippedIds.includes(item.id);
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

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="ghost"
            onClick={() => void onSkipAll(pendingReviewers.map((p) => p.id))}
          >
            Skip all & Proceed
          </Button>
          <Button
            variant="primary"
            onClick={() => void onSaveDeadline(extendedDeadline, skippedIds)}
          >
            Save Extension
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

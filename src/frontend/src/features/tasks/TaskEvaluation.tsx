import { useState } from 'react';
import { Button, Segmented } from '@/components/ui';
import { useModalsStore } from '@/stores/modalsStore';
import type { Task } from '@/types';
import { CollapsibleCard } from './editPanelParts';
import { canMoveTask, canRequestRework, openChildOf, type BoardViewer } from './logic';
import type { MoveTask } from './useBoard';

const REVIEW_BOX =
  'w-full box-border rounded-md border border-border bg-clay-card px-3 py-2.5 text-[13.5px] leading-relaxed text-ink outline-none focus:border-primary resize-y font-[inherit]';

/**
 * The decision on a task that has reached review, and the record of it afterwards.
 *
 * One section covers both, because they are the same thing at two moments: while the task is
 * `in-review` it asks for the review text and what to do with it; once the task is `done` it
 * shows the text that was written. A member completing a personal task reviews their own
 * work, so the same surface takes an optional self-review.
 *
 * Whether this section owns the status change matters to the caller: when it does, the modal
 * footer must not also offer the move, or there would be two Approve buttons.
 */
export function TaskEvaluation({
  task,
  allTasks,
  viewer,
  move,
  busy,
  isManager,
  onRework,
}: {
  task: Task;
  allTasks: Task[];
  viewer: BoardViewer;
  move: MoveTask;
  busy: boolean;
  isManager: boolean;
  onRework: (task: Task) => void;
}) {
  const openChild = openChildOf(task, allTasks);
  const isInReview = task.status === 'in-review';
  const canApprove = isInReview && canMoveTask(task, 'done', viewer, allTasks);
  const canRework = isInReview && canRequestRework(task, viewer, allTasks);
  const canEvaluateOfficial = isInReview && isManager && !task.isPersonal;
  const canEvaluatePersonal = isInReview && task.isPersonal && canApprove;

  const savedReworkReview = useModalsStore((s) => s.reworkReviews[task.id]);
  const setReworkReview = useModalsStore((s) => s.setReworkReview);

  const [decision, setDecision] = useState<'accept' | 'rework'>(
    savedReworkReview ? 'rework' : 'accept',
  );
  const [reviewText, setReviewText] = useState(savedReworkReview ?? '');
  const [submitting, setSubmitting] = useState(false);

  const canSubmit =
    !busy &&
    !submitting &&
    (canEvaluatePersonal
      ? canApprove
      : reviewText.trim().length > 0 && (decision === 'accept' ? canApprove : canRework));

  const submit = async () => {
    if (!canSubmit) return;
    if (canEvaluatePersonal) {
      setSubmitting(true);
      try {
        const trimmed = reviewText.trim();
        await move(task, 'done', trimmed ? { review: trimmed } : undefined);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (decision === 'rework') {
      setReworkReview(task.id, reviewText.trim());
      onRework(task);
      return;
    }
    setSubmitting(true);
    try {
      await move(task, 'done', { review: reviewText.trim() });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CollapsibleCard title="Evaluation">
      <div className="flex flex-col gap-3">
        {task.status === 'done' ? (
          task.review ? (
            <div>
              <div className="mb-1 text-[12px] font-semibold text-muted">
                {task.isPersonal ? 'Self-review' : 'Manager review'}
              </div>
              <p className="m-0 text-[13.5px] leading-relaxed text-ink whitespace-pre-line break-words">
                {task.review}
              </p>
            </div>
          ) : (
            <p className="m-0 text-[13px] text-muted">
              This task was completed without a written review.
            </p>
          )
        ) : canEvaluateOfficial ? (
          openChild ? (
            <p className="m-0 text-center text-[12px] font-mono text-amber">
              Resolving rework ({openChild.id})
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-ink">Your decision:</span>
                <Segmented
                  label="Your decision"
                  value={decision}
                  onChange={setDecision}
                  options={[
                    { value: 'accept', label: 'Accept' },
                    { value: 'rework', label: 'Rework' },
                  ]}
                />
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-ink">Your review:</span>
                <textarea
                  rows={3}
                  required
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  placeholder={
                    decision === 'accept'
                      ? 'Write your review before approving...'
                      : 'Write your review before requesting rework...'
                  }
                  aria-label="Your review"
                  className={REVIEW_BOX}
                />
              </label>

              <div className="mt-1 flex justify-center">
                <Button
                  size="md"
                  block
                  variant={decision === 'accept' ? 'green' : 'red'}
                  icon={decision === 'accept' ? 'check' : 'rotateCcw'}
                  disabled={!canSubmit}
                  onClick={() => void submit()}
                >
                  {decision === 'accept' ? 'Submit review' : 'Submit request'}
                </Button>
              </div>
            </>
          )
        ) : canEvaluatePersonal ? (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-ink">Your review (optional):</span>
              <textarea
                rows={3}
                value={reviewText}
                onChange={(e) => setReviewText(e.target.value)}
                placeholder="Write a self-review before completing (optional)..."
                aria-label="Your review"
                className={REVIEW_BOX}
              />
            </label>
            <div className="mt-1 flex justify-center">
              <Button
                size="md"
                block
                variant="green"
                icon="check"
                disabled={!canSubmit}
                onClick={() => void submit()}
              >
                {reviewText.trim().length > 0 ? 'Submit review' : 'Complete task'}
              </Button>
            </div>
          </>
        ) : (
          <p className="m-0 text-[13px] text-muted">This task is currently in manager review.</p>
        )}
      </div>
    </CollapsibleCard>
  );
}

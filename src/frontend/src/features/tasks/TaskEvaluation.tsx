import { useRef, useState } from 'react';
import { Button, Segmented, Tag } from '@/components/ui';
import { useModalsStore } from '@/stores/modalsStore';
import type { Task } from '@/types';
import { CollapsibleCard } from './editPanelParts';
import { canMoveTask, canRequestRework, openChildOf, type BoardViewer } from './logic';

export function TaskEvaluation({
  task,
  allTasks,
  viewer,
  onComplete,
  busy,
  isManager,
  onRework,
}: {
  task: Task;
  allTasks: Task[];
  viewer: BoardViewer;
  onComplete?: (review?: string) => Promise<void>;
  busy: boolean;
  isManager: boolean;
  onRework: (task: Task) => void;
}) {
  const openChild = openChildOf(task, allTasks);
  const isInReview = task.status === 'in-review';
  const canApprove = Boolean(onComplete) && canMoveTask(task, 'done', viewer, allTasks);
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
  const focusResult = useRef(false);
  const reworkChild =
    openChild ??
    (!task.isPersonal && task.status === 'done' && !task.review
      ? allTasks.reduce<Task | undefined>((latest, child) => {
          const isChild =
            child.projectId === task.projectId &&
            (child.parentId === task.id || child.id === task.childId);
          return isChild && (!latest || child.id > latest.id) ? child : latest;
        }, undefined)
      : undefined);
  const reworkRequested = task.status === 'rework-requested' || Boolean(reworkChild);
  const hasResult = task.status === 'done' || reworkRequested;
  const resultNote = reworkRequested ? reworkChild?.description : task.review;
  const resultLabel = reworkRequested
    ? 'Rework requested'
    : task.isPersonal || !task.review
      ? 'Completed'
      : 'Accepted';
  const isReworkDecision = canEvaluateOfficial && (!canApprove || decision === 'rework');
  const review = reviewText.trim();
  const actionLabel = isReworkDecision
    ? 'Continue to rework'
    : canEvaluatePersonal
      ? review
        ? 'Complete with self-review'
        : 'Complete task'
      : 'Submit review';
  const reviewPlaceholder = isReworkDecision
    ? 'What needs to change?'
    : canEvaluatePersonal
      ? 'Write a note about your work…'
      : 'Write a review…';

  const canSubmit =
    !busy &&
    !submitting &&
    (canEvaluatePersonal || review.length > 0) &&
    (isReworkDecision ? canRework : canApprove);

  const submit = async () => {
    if (!canSubmit) return;
    if (isReworkDecision) {
      setReworkReview(task.id, review);
      onRework(task);
      return;
    }
    setSubmitting(true);
    try {
      await onComplete?.(review || undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CollapsibleCard title="Evaluation">
      {hasResult ? (
        <div
          className="evaluation-result"
          role="group"
          aria-label="Submitted evaluation"
          tabIndex={-1}
          ref={(result) => {
            if (result && focusResult.current) {
              focusResult.current = false;
              result.focus();
            }
          }}
        >
          <div className="evaluation-result-header">
            <span className="evaluation-result-label">
              {task.isPersonal ? 'Self-review' : 'Manager review'}
            </span>
            <Tag tone={reworkRequested ? 'red' : 'green'}>{resultLabel}</Tag>
          </div>
          <p className="evaluation-note">
            {resultNote ||
              (reworkRequested
                ? 'No rework instructions available.'
                : 'This task was completed without a written review.')}
          </p>
        </div>
      ) : canEvaluateOfficial || canEvaluatePersonal ? (
        <form
          className="manage-form evaluation-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) {
              focusResult.current = event.currentTarget.contains(document.activeElement);
            }
            void submit();
          }}
        >
          {canEvaluateOfficial && canApprove && canRework && (
            <div className="evaluation-decision">
              <span>Decision</span>
              <Segmented
                label="Decision"
                value={decision}
                onChange={setDecision}
                options={[
                  { value: 'accept', label: 'Accept' },
                  { value: 'rework', label: 'Rework' },
                ]}
              />
            </div>
          )}
          <label className="manage-field">
            <span className="flex items-baseline gap-2">
              {canEvaluatePersonal ? 'Self-review' : 'Review'}
              {canEvaluatePersonal && <span className="font-normal text-muted">Optional</span>}
            </span>
            <textarea
              rows={2}
              required={canEvaluateOfficial}
              value={reviewText}
              onChange={(event) => setReviewText(event.target.value)}
              placeholder={reviewPlaceholder}
              aria-label={canEvaluatePersonal ? 'Self-review' : 'Review'}
            />
          </label>
          <Button
            type="submit"
            size="md"
            block
            variant="outline"
            className="evaluation-submit"
            data-decision={isReworkDecision ? 'rework' : 'complete'}
            icon={isReworkDecision ? 'rotateCcw' : 'check'}
            disabled={!canSubmit}
          >
            {actionLabel}
          </Button>
        </form>
      ) : (
        <p className="feedback-empty">
          {task.isPersonal
            ? 'Drag this task to Done on the board to complete it.'
            : 'This task is currently in manager review.'}
        </p>
      )}
    </CollapsibleCard>
  );
}

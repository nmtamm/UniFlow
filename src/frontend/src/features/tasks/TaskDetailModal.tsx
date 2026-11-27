import { useState } from 'react';
import { TaskFeedbackSection, useTaskDetail } from '@/features/notifications';
import { Modal } from '@/components/modals';
import { Avatar, Button, Icon, Segmented, Tag } from '@/components/ui';
import type { Task } from '@/types';
import { cn } from '@/utils/cn';
import { diffDays, formatLong, today } from '@/utils/date';
import { formatResourceLabel, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '@/utils/task';
import { TaskStatusActions } from './TaskStatusActions';
import {
  canDeleteTask,
  canMoveTask,
  canRequestRework,
  openChildOf,
  type BoardViewer,
} from './logic';
import type { BoardProject, MoveTask } from './useBoard';
function relativeDue(task: Task): string {
  if (task.status === 'done') return 'Completed';
  if (!task.dueDate) return '';
  const days = diffDays(today(), task.dueDate);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day overdue' : `${-days} days overdue`;
}

/** Opened by clicking a card on the task board: everything about one task in one place. */
export function TaskDetailModal({
  task: boardTask,
  allTasks,
  project,
  viewer,
  move,
  busy,
  open,
  onRework,
  onDelete,
  onClose,
}: {
  task: Task;
  allTasks: Task[];
  project: BoardProject;
  viewer: BoardViewer;
  move: MoveTask;
  busy: boolean;
  open: boolean;
  onRework: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onClose: () => void;
}) {
  const { data, isError } = useTaskDetail(boardTask.id, boardTask.projectId);
  const task = data
    ? {
        ...boardTask,
        title: data.task.title,
        description: data.task.description,
        assigneeId: data.task.assigneeId,
        dueDate: data.task.dueDate ?? '',
        parentId: data.task.parentId ?? null,
        resources: data.task.resources,
        review: data.task.review ?? boardTask.review ?? null,
        purpose:
          project.purposes.find(({ id }) => id === data.task.purpose_id)?.description ?? null,
        sprint: project.sprints.find(({ id }) => id === data.task.sprint_id)?.name ?? null,
      }
    : boardTask;
  const assignee = project.members.find((member) => member.id === task.assigneeId);
  const parent = allTasks.find(
    (item) => item.id === task.parentId && item.projectId === task.projectId,
  );
  const openChild = openChildOf(task, allTasks);
  const child =
    openChild ??
    allTasks.find(
      (item) =>
        item.projectId === task.projectId &&
        (item.parentId === task.id || item.id === task.childId),
    );
  const days = diffDays(today(), task.dueDate);
  const urgent = Boolean(task.dueDate) && task.status !== 'done' && days <= 1;
  const isInReview = task.status === 'in-review';
  const isManager = project.role === 'manager';
  const canApproveInReview = isInReview && canMoveTask(task, 'done', viewer, allTasks);
  const canReworkInReview = isInReview && canRequestRework(task, viewer, allTasks);
  const canDelete = Boolean(onDelete) && canDeleteTask(task, viewer);
  const showEvaluationCard = isInReview || (task.status === 'done' && Boolean(task.review));
  const canEvaluateOfficial = isInReview && isManager && !task.isPersonal;
  const canEvaluatePersonal = isInReview && task.isPersonal && canApproveInReview;
  const moveActionsInEvalCard = canEvaluateOfficial || canEvaluatePersonal;

  const [evalExpanded, setEvalExpanded] = useState(true);
  const [decision, setDecision] = useState<'accept' | 'rework'>('accept');
  const [reviewText, setReviewText] = useState('');
  const [submittingEval, setSubmittingEval] = useState(false);

  const canSubmitEval =
    !busy &&
    !submittingEval &&
    (canEvaluatePersonal
      ? canApproveInReview
      : decision === 'accept'
        ? reviewText.trim().length > 0 && canApproveInReview
        : canReworkInReview);

  const handleEvaluationSubmit = async () => {
    if (!canSubmitEval) return;
    if (canEvaluatePersonal) {
      setSubmittingEval(true);
      try {
        const trimmed = reviewText.trim();
        await move(task, 'done', trimmed ? { review: trimmed } : undefined);
      } finally {
        setSubmittingEval(false);
      }
      return;
    }
    if (decision === 'rework') {
      onRework(task);
      return;
    }
    setSubmittingEval(true);
    try {
      await move(task, 'done', { review: reviewText.trim() });
    } finally {
      setSubmittingEval(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon="fileText"
      maxWidth={600}
      title={task.title}
      subtitle={task.isPersonal ? 'Personal task' : `${task.id} in ${project.project.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {canDelete && (
            <Button
              variant="red"
              size="sm"
              icon="trash"
              disabled={busy}
              onClick={() => onDelete?.(task)}
            >
              Delete task
            </Button>
          )}
          {!moveActionsInEvalCard && (
            <TaskStatusActions
              task={task}
              allTasks={allTasks}
              viewer={viewer}
              move={move}
              busy={busy}
              onRework={onRework}
            />
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          <Tag tone={TASK_STATUS_TONE[task.status]}>{TASK_STATUS_LABEL[task.status]}</Tag>
          {task.isPersonal && <Tag tone="purple">Personal</Tag>}
          {task.sprint && <Tag tone="ghost">{task.sprint}</Tag>}
        </div>

        {task.description && (
          <p className="m-0 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line break-words">
            {task.description}
          </p>
        )}

        <div
          className={cn(
            'flex items-center gap-3 rounded-xl border px-3.5 py-3',
            urgent
              ? 'bg-red-light border-red-border text-red'
              : 'bg-clay-surface border-border text-primary',
          )}
        >
          <Icon name="calendar" size={18} />
          <div className="flex flex-col">
            <span className="text-[15px] font-bold text-ink">
              {task.dueDate ? formatLong(task.dueDate) : 'No deadline yet'}
            </span>
            <span className={cn('text-[12.5px] font-semibold', urgent ? 'text-red' : 'text-muted')}>
              {relativeDue(task)}
            </span>
          </div>
        </div>

        <dl className="m-0 grid grid-cols-1 gap-x-5 gap-y-3.5 sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-semibold text-muted">Assignee</dt>
            <dd className="m-0 mt-1 flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
              <Avatar member={assignee} />
              {assignee?.name ?? 'Unassigned'}
            </dd>
          </div>
          {!task.isPersonal && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Purpose</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">
                {task.purpose ?? 'No purpose'}
              </dd>
            </div>
          )}
          {task.parentId !== null && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Parent task</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">
                {parent ? `${parent.id}: ${parent.title}` : task.parentId}
              </dd>
            </div>
          )}
          {child && (
            <div>
              <dt className="text-[12px] font-semibold text-muted">Child task</dt>
              <dd className="m-0 mt-1 text-[13.5px] font-semibold text-ink">
                {child.id}: {openChild ? 'still open' : 'finished'}
              </dd>
            </div>
          )}
        </dl>

        {task.resources && task.resources.length > 0 && (
          <div>
            <h3 className="m-0 mb-2 text-[13px] font-bold text-ink">Links</h3>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {task.resources.map((url) => {
                const { label, isFile } = formatResourceLabel(url);
                return (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={url}
                      className="inline-flex items-center gap-1.5 break-all text-[13px] text-primary hover:underline"
                    >
                      <Icon name={isFile ? 'paperclip' : 'externalLink'} size={12} className="shrink-0" />
                      {label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {showEvaluationCard && (
          <section className="manage-feedback" aria-label="Evaluation">
            <button
              type="button"
              onClick={() => setEvalExpanded((v) => !v)}
              aria-expanded={evalExpanded}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                background: 'transparent',
                border: 0,
                padding: 0,
                cursor: 'pointer',
                textAlign: 'left',
                color: 'var(--ink)',
              }}
            >
              <h3 style={{ margin: 0 }}>Evaluation</h3>
              <Icon name={evalExpanded ? 'chevronUp' : 'chevronDown'} size={16} />
            </button>

            {evalExpanded && (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {task.status === 'done' && task.review ? (
                  <div>
                    <div className="text-[12px] font-semibold text-muted" style={{ marginBottom: 4 }}>
                      {task.isPersonal ? 'Self-review' : 'Manager review'}
                    </div>
                    <p className="m-0 text-[13.5px] leading-relaxed text-ink whitespace-pre-line break-words">
                      {task.review}
                    </p>
                  </div>
                ) : canEvaluateOfficial ? (
                  openChild ? (
                    <p className="m-0 text-center text-[12px] font-mono text-amber">
                      Resolving rework ({openChild.id})
                    </p>
                  ) : (
                    <>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                        }}
                      >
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

                      {decision === 'accept' ? (
                        <label className="flex flex-col gap-1.5">
                          <span className="text-[13px] font-semibold text-ink">Your review:</span>
                          <textarea
                            rows={3}
                            required
                            value={reviewText}
                            onChange={(e) => setReviewText(e.target.value)}
                            placeholder="Write your review before approving..."
                            aria-label="Your review"
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border)',
                              background: 'var(--clay-card)',
                              color: 'var(--ink)',
                              fontFamily: 'inherit',
                              fontSize: 13.5,
                              lineHeight: 1.5,
                              resize: 'vertical',
                            }}
                          />
                        </label>
                      ) : (
                        <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-surface2/60 px-3 py-2 text-[12px] leading-relaxed text-ink-secondary">
                          <Icon
                            name="info"
                            size={14}
                            className="mt-0.5 shrink-0 text-muted"
                            aria-hidden="true"
                          />
                          <span>Opens the Create a rework task form linked to this task.</span>
                        </div>
                      )}

                      <div className="mt-1 flex justify-center">
                        <Button
                          size="md"
                          block
                          variant={decision === 'accept' ? 'green' : 'red'}
                          icon={decision === 'accept' ? 'check' : 'rotateCcw'}
                          disabled={!canSubmitEval}
                          onClick={() => void handleEvaluationSubmit()}
                        >
                          {decision === 'accept' ? 'Submit review' : 'Submit request'}
                        </Button>
                      </div>
                    </>
                  )
                ) : canEvaluatePersonal ? (
                  <>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[13px] font-semibold text-ink">
                        Your review (optional):
                      </span>
                      <textarea
                        rows={3}
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="Write a self-review before completing (optional)..."
                        aria-label="Your review"
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border)',
                          background: 'var(--clay-card)',
                          color: 'var(--ink)',
                          fontFamily: 'inherit',
                          fontSize: 13.5,
                          lineHeight: 1.5,
                          resize: 'vertical',
                        }}
                      />
                    </label>
                    <div className="mt-1 flex justify-center">
                      <Button
                        size="md"
                        block
                        variant="green"
                        icon="check"
                        disabled={!canSubmitEval}
                        onClick={() => void handleEvaluationSubmit()}
                      >
                        {reviewText.trim().length > 0 ? 'Submit review' : 'Complete task'}
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="m-0 text-[13px] text-muted">
                    This task is currently in manager review.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
        {data && task.status !== 'done' && (
          <TaskFeedbackSection
            key={`${task.id}-${task.status}`}
            task={data.task}
            feedback={data.feedback}
            unavailable={data.feedbackUnavailable}
            isManager={project.role === 'manager'}
            user_id={viewer.memberId}
            defaultCollapsed={isInReview}
          />
        )}
        {isError && <p role="status">Could not load the latest task details and feedback.</p>}
      </div>
    </Modal>
  );
}

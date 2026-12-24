import { useEffect, useRef, useState } from 'react';
import { EmptyState, Select } from '@/components/ui';
import type { ReviewEvidenceTask, TaskWeight } from '@/types';
import { sortMemberTasks, TASK_SORT_OPTIONS, WEIGHT_POINTS, type TaskSortMode } from './logic';
import './taskWeightReview.css';

type Role = 'manager' | 'self' | 'peer' | 'final';
type Props = {
  tasks: ReviewEvidenceTask[];
  role: Role;
  compareSelf?: boolean;
  locked?: boolean;
  historical?: boolean;
  onChange?: (id: number, weight: TaskWeight) => Promise<void>;
};

const choices = ['light', 'normal', 'heavy'] as const;
function reviewed(t: ReviewEvidenceTask, role: Role) {
  return role === 'manager' || role === 'final' ? t.managerWeightReviewed : t.selfWeightReviewed;
}
export function weightProgress(tasks: ReviewEvidenceTask[], role: Role) {
  const eligible = tasks.filter((t) => t.status !== 'Pending');
  const checked = eligible.filter((t) => reviewed(t, role));
  return {
    total: eligible.length,
    checked: checked.length,
    missing: eligible.length - checked.length,
  };
}

export function TaskWeightReview({
  tasks,
  role,
  compareSelf,
  locked,
  historical,
  onChange,
}: Props) {
  const [sort, setSort] = useState<TaskSortMode>('on_time_first');
  const rows = sortMemberTasks(tasks, sort);
  const canEdit = role !== 'peer' && role !== 'final' && !locked && !!onChange;
  const needsWeight = (t: ReviewEvidenceTask) =>
    canEdit && t.status !== 'Pending' && !reviewed(t, role);
  const [selected, select] = useState(() => (rows.find(needsWeight) ?? rows[0])?.id);
  const [savingIds, setSavingIds] = useState<Record<number, boolean>>({});
  const [errorIds, setErrorIds] = useState<Record<number, boolean>>({});
  const list = useRef<HTMLDivElement>(null);
  const evidence = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    rows.findIndex((t) => t.id === selected),
  );
  const task = rows[index];
  const progress = weightProgress(rows, role);
  const firstMissing = rows.findIndex(needsWeight);
  const last = index === rows.length - 1;
  const next = last ? firstMissing : index + 1;
  const field = role === 'manager' || role === 'final' ? 'managerWeight' : 'selfWeight';
  const points = (t: ReviewEvidenceTask) =>
    t.status === 'Pending'
      ? '0 pts'
      : role === 'final' || historical || reviewed(t, role)
        ? WEIGHT_POINTS[t[field]] + (t[field] === 'light' ? ' pt' : ' pts')
        : '—';

  useEffect(() => {
    const box = list.current;
    const row = box?.children[index] as HTMLElement | undefined;
    if (!box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
    if (evidence.current) evidence.current.scrollTop = 0;
  }, [index, task?.id]);

  const isTaskSaving = task ? Boolean(savingIds[task.id]) : false;
  const isTaskError = task ? Boolean(errorIds[task.id]) : false;

  async function choose(weight: TaskWeight) {
    const targetTask = task;
    if (!canEdit || !targetTask || savingIds[targetTask.id] || targetTask.status === 'Pending') {
      return;
    }
    const targetId = targetTask.id;
    setSavingIds((prev) => ({ ...prev, [targetId]: true }));
    setErrorIds((prev) => (prev[targetId] ? { ...prev, [targetId]: false } : prev));
    try {
      await onChange?.(targetId, weight);
    } catch {
      setErrorIds((prev) => ({ ...prev, [targetId]: true }));
    } finally {
      setSavingIds((prev) => ({ ...prev, [targetId]: false }));
    }
  }

  if (!task) return <EmptyState mascot="gigi" size="sm" title="No tasks logged yet." />;
  return (
    <section
      className="tw-review"
      aria-label="Assigned tasks"
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !(event.target as HTMLElement).closest('.tw-list,.tw-choices')
        )
          return;
        if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          const target = index + (event.key === 'ArrowUp' ? -1 : 1);
          if (rows[target]) {
            select(rows[target].id);
            (list.current?.children[target] as HTMLElement)?.focus({ preventScroll: true });
          }
        } else if (/^[123]$/.test(event.key) && !event.repeat) {
          void choose(choices[Number(event.key) - 1]);
        }
      }}
    >
      <div className="tw-bar">
        <h4>Assigned tasks ({rows.length})</h4>
        {canEdit && (
          <span role="status">
            {progress.total
              ? progress.checked + '/' + progress.total + ' reviewed'
              : 'No completed tasks'}
          </span>
        )}
        <Select
          size="sm"
          ariaLabel="Sort tasks"
          value={sort}
          options={TASK_SORT_OPTIONS}
          onValueChange={(v) => setSort(v as TaskSortMode)}
        />
      </div>
      <div className="tw-grid">
        <div className="tw-list" ref={list}>
          {rows.map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={t.id === task.id}
              onClick={() => select(t.id)}
            >
              <span>{t.title}</span>
              {t.status !== 'On-Time' && <small>{t.status}</small>}
              <strong>{points(t)}</strong>
            </button>
          ))}
        </div>
        <div className="tw-detail">
          <div ref={evidence} className="tw-evidence" aria-live="polite">
            <h4>{task.title}</h4>
            <dl>
              <div>
                <dt>Deadline</dt>
                <dd>{task.deadline}</dd>
              </div>
              <div>
                <dt>Completion Time</dt>
                <dd>{task.completionTime}</dd>
              </div>
            </dl>
            {task.managerReview && (
              <>
                <span>Manager Review</span>
                <p>{task.managerReview}</p>
              </>
            )}
          </div>
          {task.status === 'Pending' ? (
            <span>Pending, 0 pts</span>
          ) : role === 'peer' ? (
            <div className="tw-label">
              <b>Self weight</b>
              <span>
                {task.selfWeightReviewed
                  ? `${task.selfWeight[0].toUpperCase() + task.selfWeight.slice(1)} (${points(task)})`
                  : 'Not rated'}
              </span>
            </div>
          ) : role === 'final' ? (
            <div className="tw-label">
              <b>Calibrated weight</b>
              <span>
                {`${task.managerWeight[0].toUpperCase() + task.managerWeight.slice(1)} (${points(task)})`}
                {compareSelf && task.selfWeight !== task.managerWeight
                  ? ` · Self: ${WEIGHT_POINTS[task.selfWeight]} ${task.selfWeight === 'light' ? 'pt' : 'pts'}`
                  : ''}
              </span>
            </div>
          ) : (
            <div>
              <div className="tw-label">
                <b>{role === 'manager' ? 'Manager weight' : 'Your weight'}</b>
                {compareSelf && (
                  <span>Self: {task.selfWeightReviewed ? task.selfWeight : 'Not rated'}</span>
                )}
              </div>
              <div
                className="tw-choices"
                role="group"
                aria-label={
                  role === 'manager' ? 'Manager weight calibration' : 'Self scope weight'
                }
              >
                {choices.map((w) => (
                  <button
                    type="button"
                    key={w}
                    disabled={!canEdit}
                    aria-disabled={!canEdit || isTaskSaving}
                    aria-pressed={!!(historical || reviewed(task, role)) && task[field] === w}
                    onClick={() => void choose(w)}
                  >
                    {w[0].toUpperCase() + w.slice(1)}{' '}
                    <small>
                      {WEIGHT_POINTS[w]} {w === 'light' ? 'pt' : 'pts'}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="tw-bar">
        {isTaskError ? (
          <span role="alert">Weight not saved. Try again.</span>
        ) : (
          <span>
            {isTaskSaving ? 'Saving…' : canEdit ? 'Rate effort separately from timing.' : 'Read only'}
          </span>
        )}
        <div className="tw-nav">
          <button type="button" disabled={!index} onClick={() => select(rows[index - 1].id)}>
            Previous
          </button>
          <span>
            {index + 1} / {rows.length}
          </span>
          <button
            type="button"
            disabled={next < 0 || next === index}
            onClick={() => select(rows[next].id)}
          >
            {last && firstMissing >= 0 && firstMissing !== index ? 'Next unchecked' : 'Next'}
          </button>
        </div>
      </div>
    </section>
  );
}

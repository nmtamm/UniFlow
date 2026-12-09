import { useEffect, useState } from 'react';
import { Avatar, Button, Icon, Select, Tag } from '@/components/ui';
import type { CycleTrackingSnapshot, FinalReportExportFormat, Member } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import {
  RATING_LABELS,
  RATING_TONES,
  TASK_SORT_OPTIONS,
  WEIGHT_POINTS,
  calculateTaskPoints,
  formatCycleDeadline,
  formatCycleTimeSpan,
  sortFinalReports,
  sortMemberTasks,
  type TaskSortMode,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';

interface FinalReportProps {
  isManager: boolean;
  currentUserId: string;
  snapshot: CycleTrackingSnapshot;
  members?: Member[];
  onReturn: () => void;
  onExport: (userId: string, format: FinalReportExportFormat) => Promise<void>;
}

export function FinalReport({
  isManager,
  currentUserId,
  snapshot,
  members,
  onReturn,
  onExport,
}: FinalReportProps) {
  const { cycle, reviewees } = snapshot;
  const activeMembers = sortFinalReports(reviewees.filter((m) => !m.excluded));
  const [selectedId, setSelectedId] = useState<string>(activeMembers[0]?.id ?? currentUserId);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [taskSort, setTaskSort] = useState<TaskSortMode>('oldest');

  useEffect(() => {
    if (!isManager) {
      setSelectedId(currentUserId);
      return;
    }
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedId)) {
      setSelectedId(activeMembers[0].id);
    }
  }, [isManager, currentUserId, activeMembers, selectedId]);

  useEffect(() => {
    setSelectedTaskId(null);
  }, [selectedId]);

  const resolveAvatarMember = (target: { id: string; name: string }) => {
    const matched = members?.find(
      (m) => String(m.id) === target.id || m.fullName === target.name || m.name === target.name,
    );
    return {
      name: matched?.fullName ?? target.name,
      initials: matched?.initials ?? initialsFor(target.name),
      avatarColor: matched?.avatarColor ?? avatarColorFor(target.name),
    };
  };

  const targetMember = isManager
    ? (activeMembers.find((m) => m.id === selectedId) ?? activeMembers[0])
    : (reviewees.find((m) => m.id === currentUserId) ?? activeMembers[0]);

  if (!targetMember) {
    return (
      <div className="pr-scope">
        <div className="ws-sheet">
          <header className="ws-sheet-header">
            <h1 className="pr-page-title">
              Final Performance Report:{' '}
              <span className="ws-cycle-name-accent">{cycle.name}</span>
            </h1>
            <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturn}>
              Return to cycle overview
            </Button>
          </header>
          <div className="ws-band-context">No finalized report data available for this cycle yet.</div>
        </div>
      </div>
    );
  }

  const publishedCount = activeMembers.filter((m) => m.isCalibrated).length;
  const ratingNum = targetMember.finalRating ?? 4;
  const ratingLabel = RATING_LABELS[ratingNum] ?? 'Exceeds Expectations';
  const ratingTone = RATING_TONES[ratingNum] ?? 'green';
  const calibratedPoints =
    targetMember.tasks.length > 0
      ? calculateTaskPoints(targetMember.tasks, 'managerWeight')
      : targetMember.defaultPoints;
  const sortedTasks = sortMemberTasks(targetMember.tasks, taskSort);
  const selectedTask = sortedTasks.find((t) => t.id === selectedTaskId) ?? null;

  return (
    <div className="pr-scope">
      <div className="ws-sheet">
        <header className="ws-sheet-header">
          <h1 className="pr-page-title">
            Final Performance Report:{' '}
            <span className="ws-cycle-name-accent">{cycle.name}</span>
          </h1>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturn}>
            Return to cycle overview
          </Button>
        </header>

        <section className="ws-band-top" aria-label="Final Report Cycle Context">
          <div className="pr-card-header">
            <div className="ws-cycle-meta">
              <div className="ws-meta-pill">
                <Icon name="calendarRange" size={14} className="ws-meta-icon" />
                <span className="ws-meta-label">Time Span</span>
                <span className="ws-meta-value">{formatCycleTimeSpan(cycle.timeSpan)}</span>
              </div>
              <div className="ws-meta-pill is-deadline">
                <Icon name="clock" size={14} className="ws-meta-icon" />
                <span className="ws-meta-label">Deadline</span>
                <span className="ws-meta-value">{formatCycleDeadline(cycle.deadline)}</span>
              </div>
            </div>
            <div className="ws-export-actions">
              <Button
                variant="ghost"
                size="sm"
                icon="download"
                onClick={() => void onExport(targetMember.id, 'pdf')}
              >
                Export PDF
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="fileText"
                onClick={() => void onExport(targetMember.id, 'docx')}
              >
                Export DOCX
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="download"
                onClick={() => void onExport(targetMember.id, 'markdown')}
              >
                Export Markdown
              </Button>
            </div>
          </div>

          {isManager && (
            <div>
              <div className="ws-reviewees-bar">
                <div className="ws-section-label">Team Final Reports</div>
                <Tag tone="ghost">
                  Published: {publishedCount}/{activeMembers.length}
                </Tag>
              </div>
              <div className="ws-reviewee-card-grid">
                {activeMembers.map((member) => {
                  const isSelected = member.id === targetMember.id;
                  const pts =
                    member.tasks.length > 0
                      ? calculateTaskPoints(member.tasks, 'managerWeight')
                      : member.defaultPoints;
                  const rate = member.finalRating ?? 4;
                  return (
                    <div
                      key={member.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      className={`ws-reviewee-card ${isSelected ? 'active' : ''}`}
                      onClick={() => setSelectedId(member.id)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          setSelectedId(member.id);
                        }
                      }}
                    >
                      <div className="ws-reviewee-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                          <Avatar member={resolveAvatarMember(member)} size="sm" />
                          <span className="ws-reviewee-card-name">{member.name}</span>
                        </div>
                        <Tag tone={member.isCalibrated ? 'green' : 'ghost'}>
                          {member.isCalibrated ? 'Published' : 'Draft'}
                        </Tag>
                      </div>
                      <div className="ws-reviewee-meta-row">
                        <div className="ws-status-chips">
                          <span className={`ws-status-chip ${member.isCalibrated ? 'done' : ''}`}>
                            Rating: {rate}/5
                          </span>
                          <span className="ws-status-chip">{pts} pts</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="ws-band-context" aria-label="Final Evaluation Rating and Metrics">
          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Avatar member={resolveAvatarMember(targetMember)} size="lg" />
              <div>
                <h3 className="pr-card-title">{targetMember.name}</h3>
              </div>
            </div>

            <div className="kpi-grid compact">
              <div className="kpi-card">
                <div className="kpi-value">{targetMember.stats.completion}</div>
                <div className="kpi-label">Completion</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{targetMember.stats.onTime}</div>
                <div className="kpi-label">On-Time</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value" style={{ color: 'var(--primary)' }}>
                  {calibratedPoints} pts
                </div>
                <div className="kpi-label">Calibrated Points</div>
              </div>
            </div>
          </div>

          <div className="ws-tasks-panel">
            <div className="ws-reviewees-bar">
              <h4 className="ws-tasks-heading">
                Assigned Tasks:{' '}
                <span className="ws-cycle-name-accent">
                  {sortedTasks.length} {sortedTasks.length === 1 ? 'Task' : 'Tasks'}
                </span>
              </h4>
              {sortedTasks.length > 0 && (
                <div className="ws-task-sort-wrap">
                  <label htmlFor="final-task-sort-select" className="ws-task-sort-label">
                    Sort:
                  </label>
                  <Select
                    id="final-task-sort-select"
                    size="sm"
                    ariaLabel="Sort tasks"
                    className="ws-task-sort-select"
                    value={taskSort}
                    onValueChange={(value) => setTaskSort(value as TaskSortMode)}
                    options={TASK_SORT_OPTIONS}
                  />
                </div>
              )}
            </div>

            {sortedTasks.length === 0 ? (
              <p className="ws-tasks-empty">No completed tasks logged for this member.</p>
            ) : (
              <div className="ws-task-chip-grid">
                {sortedTasks.map((task) => {
                  const isSelected = selectedTask?.id === task.id;
                  const toneClass =
                    task.status === 'On-Time'
                      ? 'is-green'
                      : task.status === 'Pending'
                        ? 'is-neutral'
                        : 'is-amber';
                  const selfPts = WEIGHT_POINTS[task.selfWeight];
                  const mgrPts = WEIGHT_POINTS[task.managerWeight];
                  const ptsLabel =
                    task.status === 'Pending'
                      ? '0 pts'
                      : selfPts !== mgrPts
                        ? `Self ${selfPts} → ${mgrPts} pts`
                        : `${mgrPts} ${mgrPts === 1 ? 'pt' : 'pts'}`;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      className={`ws-task-chip ${toneClass} ${isSelected ? 'active' : ''}`}
                      aria-expanded={isSelected}
                      onClick={() => setSelectedTaskId(isSelected ? null : task.id)}
                    >
                      <span className="ws-task-chip-title">{task.title}</span>
                      <span className="ws-task-chip-weight">{ptsLabel}</span>
                      <Icon
                        name={isSelected ? 'chevronUp' : 'chevronDown'}
                        size={14}
                        className="ws-task-chip-caret"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {selectedTask && (
              <div className="ws-task-detail-card">
                <div className="pr-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.9rem' }}>{selectedTask.title}</strong>
                    <Tag
                      tone={
                        selectedTask.status === 'On-Time'
                          ? 'green'
                          : selectedTask.status === 'Pending'
                            ? 'ghost'
                            : 'amber'
                      }
                    >
                      {selectedTask.status}
                    </Tag>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="close"
                    onClick={() => setSelectedTaskId(null)}
                  >
                    Close
                  </Button>
                </div>

                {selectedTask.status === 'Pending' ? (
                  <div className="weight-pills">
                    <span style={{ fontSize: '0.76rem', color: 'var(--cd-text-muted)' }}>
                      Weight: <strong>0 pts</strong> (Pending)
                    </span>
                  </div>
                ) : (
                  <div className="calib-self-weight-callout">
                    <span className="calib-self-weight-label">
                      Calibrated Weight ({WEIGHT_POINTS[selectedTask.managerWeight]}{' '}
                      {WEIGHT_POINTS[selectedTask.managerWeight] === 1 ? 'pt' : 'pts'})
                    </span>
                    <span className="calib-self-weight-value">
                      {selectedTask.selfWeight !== selectedTask.managerWeight
                        ? `Self-Evaluated: ${WEIGHT_POINTS[selectedTask.selfWeight]} pts`
                        : `${selectedTask.managerWeight.charAt(0).toUpperCase()}${selectedTask.managerWeight.slice(1)}`}
                    </span>
                  </div>
                )}

                <div className="task-detail-panel">
                  <div className="task-detail-meta-grid">
                    <div className="task-detail-meta-item">
                      <span className="task-detail-meta-label">Deadline</span>
                      <span className="task-detail-meta-val">{selectedTask.deadline}</span>
                    </div>
                    <div className="task-detail-meta-item">
                      <span className="task-detail-meta-label">Completion Time</span>
                      <span className="task-detail-meta-val">{selectedTask.completionTime}</span>
                    </div>
                  </div>
                  <div className="task-detail-review-box">
                    <div className="task-detail-meta-label">Manager Review</div>
                    <p style={{ margin: 0, fontSize: '0.8rem' }}>{selectedTask.managerReview}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="ws-band-editor" aria-label="Official Evaluation Report">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">Official Performance Evaluation</h3>
              <span className="pr-card-subtitle" style={{ marginTop: 0 }}>
                Manager&apos;s finalized cycle evaluation &amp; qualitative feedback
              </span>
            </div>

            <div className="ws-rating-pill-box">
              <span className="ws-section-label">Official Final Rating</span>
              <div className="ws-rating-score">
                {ratingNum} <span style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>/ 5</span>
              </div>
              <Tag tone={ratingTone}>{ratingLabel}</Tag>
            </div>
          </div>

          <div className="ws-report-card">
            <MarkdownPreview text={targetMember.managerReportMarkdown} framed={false} />
          </div>

          <div className="ws-signoff-row">
            <div>
              Evaluation cycle: <strong>{cycle.name}</strong>
            </div>
            <div>
              Cycle Period: <strong>{formatCycleTimeSpan(cycle.timeSpan)}</strong>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import type {
  CycleTrackingSnapshot,
  Member,
  ReviewEditorMode,
  RevieweeProgress,
  SendCycleReminderPayload,
  TaskWeight,
} from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import {
  RATING_LABELS,
  WEIGHT_POINTS,
  calculateTaskPoints,
  computeCycleProgress,
  formatCycleDeadline,
  formatCycleTimeSpan,
  isManagerMember,
  resolveRevieweeStatus,
  sortManagerReviewees,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';

interface ManagerCalibrationProps {
  projectId: number;
  snapshot: CycleTrackingSnapshot;
  members?: Member[];
  currentUserId: string;
  onReturnOverview: () => void;
  onSendReminder: (payload: SendCycleReminderPayload) => Promise<void>;
  onUpdateManagerWeight: (userId: string, taskId: number, weight: TaskWeight) => Promise<void>;
  onGenerateAiReport: (args: {
    targetUserId: string;
    kind: 'manager';
    mode: 'generate' | 'polish';
    draftText: string;
  }) => Promise<string>;
  onPublishReview: (userId: string, rating: number, markdown: string) => Promise<void>;
}

const WEIGHT_OPTIONS: Array<{ key: TaskWeight; label: string }> = [
  { key: 'light', label: `Light (${WEIGHT_POINTS.light} pt)` },
  { key: 'normal', label: `Normal (${WEIGHT_POINTS.normal} pts)` },
  { key: 'heavy', label: `Heavy (${WEIGHT_POINTS.heavy} pts)` },
];

export function ManagerCalibration({
  projectId,
  snapshot,
  members,
  currentUserId,
  onReturnOverview,
  onSendReminder,
  onUpdateManagerWeight,
  onGenerateAiReport,
  onPublishReview,
}: ManagerCalibrationProps) {
  const { cycle, reviewees } = snapshot;
  const activeMembers = sortManagerReviewees(
    reviewees.filter((m) => !m.excluded),
    currentUserId,
  );
  const [selectedId, setSelectedId] = useState<string>(activeMembers[0]?.id ?? '');
  const [tasksOpen, setTasksOpen] = useState(false);
  const [selfOpen, setSelfOpen] = useState(false);
  const [peersOpen, setPeersOpen] = useState(false);
  const [expandedTasks, setExpandedTasks] = useState<Record<number, boolean>>({});
  const [editorMode, setEditorMode] = useState<ReviewEditorMode>('write');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [aiBusy, setAiBusy] = useState<'generate' | 'polish' | null>(null);

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedId)) {
      setSelectedId(activeMembers[0].id);
    }
  }, [activeMembers, selectedId]);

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

  const selected = activeMembers.find((m) => m.id === selectedId) ?? activeMembers[0];
  const isSelectedManager = Boolean(
    selected && (selected.role === 'manager' || selected.id === currentUserId),
  );

  if (!selected) {
    return (
      <div className="pr-scope">
        <div className="ws-sheet">
          <header className="ws-sheet-header">
            <h1 className="pr-page-title">
              Cycle Tracking &amp; Calibration:{' '}
              <span className="ws-cycle-name-accent">{cycle.name}</span>
            </h1>
            <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
              Return to cycle overview
            </Button>
          </header>
          <div className="ws-band-context">No active reviewees in this cycle.</div>
        </div>
      </div>
    );
  }

  const progress = computeCycleProgress(reviewees, currentUserId);
  const calibratedPoints =
    selected.tasks.length > 0
      ? calculateTaskPoints(selected.tasks, 'managerWeight')
      : selected.defaultPoints;
  const currentMarkdown = drafts[selected.id] ?? selected.managerReportMarkdown;
  const currentRating = ratings[selected.id] ?? selected.finalRating ?? 4;

  const buildRevieweeTargets = (member: RevieweeProgress): SendCycleReminderPayload['targets'] => {
    const targets: SendCycleReminderPayload['targets'] = [];
    if (!isManagerMember(member, currentUserId) && !member.hasSubmittedSelf) {
      targets.push({ revieweeId: member.id, reviewerId: member.id, reviewType: 'self' });
    }
    member.peerReports
      .filter((p) => !p.submitted && p.reviewerId !== currentUserId)
      .forEach((p) => {
        targets.push({ revieweeId: member.id, reviewerId: p.reviewerId, reviewType: 'peer' });
      });
    return targets;
  };

  const reminderTargetsByReviewee = new Map(
    activeMembers.map((member) => [member.id, buildRevieweeTargets(member)]),
  );
  const pendingReminderGroups = [...reminderTargetsByReviewee.values()].filter(
    (targets) => targets.length > 0,
  );

  const sendReminders = async (
    scope: SendCycleReminderPayload['scope'],
    targets: SendCycleReminderPayload['targets'],
  ) => {
    if (targets.length === 0) return;
    await onSendReminder({ cycleId: cycle.id, projectId, scope, targets });
  };

  const handleRemindSingle = async (
    revieweeId: string,
    reviewerId: string,
    reviewType: 'self' | 'peer',
  ) => {
    if (reviewerId === currentUserId) return;
    await sendReminders('reviewer', [{ revieweeId, reviewerId, reviewType }]);
  };

  const handleAiAction = async (mode: 'generate' | 'polish') => {
    setAiBusy(mode);
    try {
      const markdown = await onGenerateAiReport({
        targetUserId: selected.id,
        kind: 'manager',
        mode,
        draftText: currentMarkdown,
      });
      setDrafts((prev) => ({ ...prev, [selected.id]: markdown }));
    } catch {
      // The mutation shows the API error and the draft stays in the editor.
    } finally {
      setAiBusy(null);
    }
  };

  return (
    <div className="pr-scope">
      <div className="ws-sheet">
        <header className="ws-sheet-header">
          <h1 className="pr-page-title">
            Cycle Tracking &amp; Calibration:{' '}
            <span className="ws-cycle-name-accent">{cycle.name}</span>
          </h1>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
            Return to cycle overview
          </Button>
        </header>
        <section className="ws-band-top" aria-label="Cycle Tracking and Team Reviewees">
          <div className="pr-card-header">
            <div className="ws-cycle-meta">
              <span className="ws-meta-pill">
                <Icon name="calendarRange" size={13} className="ws-meta-icon" />
                <span className="ws-meta-label">Span</span>
                <span className="ws-meta-value">{formatCycleTimeSpan(cycle.timeSpan)}</span>
              </span>
              <span className="ws-meta-pill is-deadline">
                <Icon name="clock" size={13} className="ws-meta-icon" />
                <span className="ws-meta-label">Due</span>
                <span className="ws-meta-value">{formatCycleDeadline(cycle.deadline)}</span>
              </span>
            </div>
            <div className="ws-cycle-tracking-summary">
              <span>
                Self:{' '}
                <strong>
                  {progress.selfDoneCount}/{progress.totalTracked}
                </strong>
              </span>
              <span>·</span>
              <span>
                Peers:{' '}
                <strong>
                  {progress.peerSubmittedTotal}/{progress.peerExpectedTotal}
                </strong>
              </span>
              <span>·</span>
              <span>
                Ready:{' '}
                <strong>
                  {progress.readyCount}/{progress.totalTracked}
                </strong>
              </span>
              <div
                className="ws-cycle-progress-track"
                title={`${progress.overallPct}% cycle reviews submitted`}
              >
                <div
                  className="ws-cycle-progress-fill"
                  style={{ width: `${progress.overallPct}%` }}
                />
              </div>
              <span style={{ fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--primary)' }}>
                {progress.overallPct}%
              </span>
            </div>
          </div>

          <div>
            <div className="ws-reviewees-bar">
              <div className="ws-section-label">Team Reviewees</div>
              {pendingReminderGroups.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void sendReminders('all_pending', pendingReminderGroups.flat())}
                >
                  Remind All Pending ({pendingReminderGroups.length})
                </Button>
              )}
            </div>

            <div className="ws-reviewee-card-grid">
              {activeMembers.map((member) => {
                const isSelected = member.id === selected.id;
                const isMemberManager = Boolean(
                  member.role === 'manager' || member.id === currentUserId,
                );
                const badge = resolveRevieweeStatus(member, cycle, currentUserId);
                const reminderTargets = reminderTargetsByReviewee.get(member.id) ?? [];
                const peersComplete =
                  member.peers.length === 0 || member.peersSubmittedCount >= member.peers.length;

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
                      <Tag tone={badge.tone}>{badge.label}</Tag>
                    </div>
                    <div className="ws-reviewee-meta-row">
                      <div className="ws-status-chips">
                        {isMemberManager ? (
                          <span className="ws-status-chip done">Manager (Peer Review)</span>
                        ) : (
                          <span
                            className={`ws-status-chip ${member.hasSubmittedSelf ? 'done' : 'pending'}`}
                          >
                            {member.hasSubmittedSelf ? 'Self: Submitted' : 'Self: Pending'}
                          </span>
                        )}
                        <span className={`ws-status-chip ${peersComplete ? 'done' : 'pending'}`}>
                          Peers: {member.peersSubmittedCount} / {member.peers.length}
                        </span>
                      </div>
                      {reminderTargets.length > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void sendReminders('reviewee', reminderTargets);
                          }}
                        >
                          Remind
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="ws-band-context" aria-label="Calibration Evidence">
          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Avatar member={resolveAvatarMember(selected)} size="lg" />
              <div>
                <h3 className="pr-card-title">{selected.name}</h3>
              </div>
            </div>
            <div className="kpi-grid compact">
              <div className="kpi-card">
                <div className="kpi-value">{selected.stats.completion}</div>
                <div className="kpi-label">Completion</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{selected.stats.onTime}</div>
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

          <div className="ws-accordion">
            {/* Accordion 1: Task Weight Review & Manager Calibration */}
            <div className="ws-acc-item">
              <div
                role="button"
                tabIndex={0}
                aria-expanded={tasksOpen}
                className="ws-acc-trigger"
                onClick={() => setTasksOpen((prev) => !prev)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setTasksOpen((prev) => !prev);
                  }
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h4 className="ws-acc-title">Task Weight Review & Manager Calibration</h4>
                    <Tag tone="ghost">{selected.tasks.length} tasks</Tag>
                  </div>
                  <p className="pr-card-subtitle">
                    {tasksOpen
                      ? 'Review self-assigned weights and calibrate final manager scope weights'
                      : 'Expand to inspect task evidence and calibrate scope weights'}
                  </p>
                </div>
                <span className="collapse-toggle-pill">{tasksOpen ? 'Collapse ▾' : 'Expand ▸'}</span>
              </div>

              {tasksOpen && (
                <div className="ws-acc-body">
                  {selected.tasks.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
                      No completed tasks logged for this member.
                    </p>
                  ) : (
                    selected.tasks.map((task) => {
                      const isExpanded = Boolean(expandedTasks[task.id]);
                      return (
                        <div
                          key={task.id}
                          role="button"
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          className={`task-mini-card ${isExpanded ? 'expanded' : ''}`}
                          onClick={() =>
                            setExpandedTasks((prev) => ({ ...prev, [task.id]: !prev[task.id] }))
                          }
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter' || ev.key === ' ') {
                              ev.preventDefault();
                              setExpandedTasks((prev) => ({ ...prev, [task.id]: !prev[task.id] }));
                            }
                          }}
                        >
                          <div className="task-mini-header">
                            <span className="task-title">{task.title}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Tag
                                tone={
                                  task.status === 'On-Time'
                                    ? 'green'
                                    : task.status === 'Pending'
                                      ? 'ghost'
                                      : 'amber'
                                }
                              >
                                {task.status}
                              </Tag>
                              <Tag tone="ghost">
                                Self: {task.status === 'Pending' ? '0 pts' : task.selfWeight}
                              </Tag>
                            </div>
                          </div>

                          {task.status === 'Pending' ? (
                            <div className="weight-pills">
                              <span style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                                Weight: <strong>0 pts</strong> (Pending)
                              </span>
                            </div>
                          ) : (
                            <div
                              className="weight-pills"
                              role="group"
                              aria-label="Manager weight calibration"
                            >
                              {WEIGHT_OPTIONS.map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  className={`weight-pill ${task.managerWeight === opt.key ? 'selected' : ''}`}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    void onUpdateManagerWeight(selected.id, task.id, opt.key);
                                  }}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}

                          {isExpanded && (
                            <div className="task-detail-panel">
                              <div className="task-detail-meta-grid">
                                <div className="task-detail-meta-item">
                                  <span className="task-detail-meta-label">Deadline</span>
                                  <span className="task-detail-meta-val">{task.deadline}</span>
                                </div>
                                <div className="task-detail-meta-item">
                                  <span className="task-detail-meta-label">Completion Time</span>
                                  <span className="task-detail-meta-val">{task.completionTime}</span>
                                </div>
                              </div>
                              <div className="task-detail-review-box">
                                <div className="task-detail-meta-label">Manager Review</div>
                                <p style={{ margin: 0, fontSize: '0.8rem' }}>
                                  {task.managerReview}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Accordion 2: Self-Review Report (omitted for Manager) */}
            {!isSelectedManager && (
              <div className="ws-acc-item">
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={selfOpen}
                  className="ws-acc-trigger"
                  onClick={() => setSelfOpen((prev) => !prev)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      setSelfOpen((prev) => !prev);
                    }
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <h4 className="ws-acc-title">Self-Review Report</h4>
                      <Tag tone={selected.hasSubmittedSelf ? 'green' : 'amber'}>
                        {selected.hasSubmittedSelf ? 'Submitted' : 'Pending'}
                      </Tag>
                    </div>
                    <p className="pr-card-subtitle">
                      {selfOpen
                        ? `Self-review report for ${selected.name}`
                        : 'Expand to read submitted Markdown self-review or send a reminder'}
                    </p>
                  </div>
                  <span className="collapse-toggle-pill">{selfOpen ? 'Collapse ▾' : 'Expand ▸'}</span>
                </div>

                {selfOpen && (
                  <div className="ws-acc-body">
                    {selected.hasSubmittedSelf ? (
                      <div className="pr-card" style={{ boxShadow: 'none' }}>
                        <MarkdownPreview text={selected.selfReportMarkdown} framed={false} />
                      </div>
                    ) : (
                      <div className="ws-pending-row">
                        <span style={{ fontSize: '0.84rem', color: 'var(--amber-ink)' }}>
                          Self-review has not been submitted yet by <strong>{selected.name}</strong>.
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleRemindSingle(selected.id, selected.id, 'self')}
                        >
                          Remind Self-Review
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Accordion 3: Peer Review Reports */}
            <div className="ws-acc-item">
              <div
                role="button"
                tabIndex={0}
                aria-expanded={peersOpen}
                className="ws-acc-trigger"
                onClick={() => setPeersOpen((prev) => !prev)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setPeersOpen((prev) => !prev);
                  }
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h4 className="ws-acc-title">Peer Review Reports</h4>
                    <Tag
                      tone={
                        selected.peersSubmittedCount >= selected.peers.length &&
                        selected.peers.length > 0
                          ? 'green'
                          : 'amber'
                      }
                    >
                      {selected.peersSubmittedCount}/{selected.peers.length} submitted
                    </Tag>
                  </div>
                  <p className="pr-card-subtitle">
                    {peersOpen
                      ? `Assigned peer evaluations for ${selected.name}`
                      : 'Expand to inspect submitted peer reviews or remind pending reviewers'}
                  </p>
                </div>
                <span className="collapse-toggle-pill">{peersOpen ? 'Collapse ▾' : 'Expand ▸'}</span>
              </div>

              {peersOpen && (
                <div className="ws-acc-body">
                  {selected.peerReports.map((pr) =>
                    pr.submitted ? (
                      <div key={pr.reviewerId} className="pr-card" style={{ boxShadow: 'none' }}>
                        <div className="pr-card-header has-divider">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Avatar
                              member={resolveAvatarMember({
                                id: pr.reviewerId,
                                name: pr.reviewerName,
                              })}
                              size="sm"
                            />
                            <strong>{pr.reviewerName}</strong>
                            <Tag tone="green">Submitted</Tag>
                          </div>
                          {pr.submittedAt && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                              Submitted {pr.submittedAt}
                            </span>
                          )}
                        </div>
                        <MarkdownPreview text={pr.markdown} framed={false} />
                      </div>
                    ) : (
                      <div key={pr.reviewerId} className="ws-pending-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <Avatar
                            member={resolveAvatarMember({
                              id: pr.reviewerId,
                              name: pr.reviewerName,
                            })}
                            size="sm"
                          />
                          <strong>{pr.reviewerName}</strong>
                          <Tag tone="amber">Pending Peer Review</Tag>
                        </div>
                        {pr.reviewerId !== currentUserId && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void handleRemindSingle(selected.id, pr.reviewerId, 'peer')
                            }
                          >
                            Remind
                          </Button>
                        )}
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="ws-band-editor" aria-label="Official Performance Report Editor">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">Official Performance Report Editor</h3>
              <p className="pr-card-subtitle">
                Synthesize task metrics, self-review, and peer evaluations into the official cycle
                report.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div className="editor-mode-tabs">
                {(['write', 'split', 'preview'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`editor-mode-btn ${editorMode === mode ? 'active' : ''}`}
                    onClick={() => setEditorMode(mode)}
                  >
                    {mode === 'write'
                      ? 'Edit Markdown'
                      : mode === 'split'
                        ? 'Split View'
                        : 'Preview Markdown'}
                  </button>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                icon="wand"
                className="ws-ai-btn-generate"
                disabled={aiBusy !== null}
                onClick={() => void handleAiAction('generate')}
              >
                {aiBusy === 'generate' ? 'Generating...' : 'Generate new report'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="feather"
                className="ws-ai-btn-polish"
                disabled={aiBusy !== null}
                onClick={() => void handleAiAction('polish')}
              >
                {aiBusy === 'polish' ? 'Polishing...' : 'Polish my report'}
              </Button>
            </div>
          </div>

          {editorMode === 'write' ? (
            <textarea
              className="report-textarea"
              value={currentMarkdown}
              onChange={(e) => setDrafts((prev) => ({ ...prev, [selected.id]: e.target.value }))}
              placeholder="Write official manager performance evaluation..."
            />
          ) : editorMode === 'preview' ? (
            <MarkdownPreview text={currentMarkdown} />
          ) : (
            <div className="editor-split-grid">
              <textarea
                className="report-textarea"
                value={currentMarkdown}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [selected.id]: e.target.value }))}
                placeholder="Write official manager performance evaluation..."
              />
              <MarkdownPreview text={currentMarkdown} />
            </div>
          )}

          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="ws-section-label">Official Rating:</span>
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  className={`weight-pill ${currentRating === num ? 'selected' : ''}`}
                  onClick={() => setRatings((prev) => ({ ...prev, [selected.id]: num }))}
                >
                  {num} · {RATING_LABELS[num]}
                </button>
              ))}
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void onPublishReview(selected.id, currentRating, currentMarkdown)}
            >
              Finalize & Publish Performance Review
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

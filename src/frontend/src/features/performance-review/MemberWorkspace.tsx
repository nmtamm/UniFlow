import { useEffect, useRef, useState } from 'react';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import type {
  CycleTrackingSnapshot,
  Member,
  ReviewEditorMode,
  TaskWeight,
  UpsertReviewReportInput,
} from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import {
  WEIGHT_POINTS,
  calculateTaskPoints,
  formatCycleDeadline,
  formatCycleTimeSpan,
  sortMemberWorkspaceTargets,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';

interface MemberWorkspaceProps {
  snapshot: CycleTrackingSnapshot;
  members?: Member[];
  onReturnOverview: () => void;
  onUpdateSelfWeight: (userId: string, taskId: number, weight: TaskWeight) => Promise<void>;
  onSaveReport: (input: UpsertReviewReportInput) => Promise<void>;
  onGenerateAiReport: (args: {
    targetUserId: string;
    kind: 'self' | 'peer';
    mode: 'generate' | 'polish';
    draftText: string;
  }) => Promise<string>;
}

const WEIGHT_OPTIONS: Array<{ key: TaskWeight; label: string }> = [
  { key: 'light', label: `Light (${WEIGHT_POINTS.light} pt)` },
  { key: 'normal', label: `Normal (${WEIGHT_POINTS.normal} pts)` },
  { key: 'heavy', label: `Heavy (${WEIGHT_POINTS.heavy} pts)` },
];

export function MemberWorkspace({
  snapshot,
  members,
  onReturnOverview,
  onUpdateSelfWeight,
  onSaveReport,
  onGenerateAiReport,
}: MemberWorkspaceProps) {
  const { cycle, memberAssignments } = snapshot;
  const sortedTargets = sortMemberWorkspaceTargets(memberAssignments);
  const [selectedId, setSelectedId] = useState<string>(sortedTargets[0]?.id ?? '');
  const [tasksOpen, setTasksOpen] = useState(true);
  const [expandedTasks, setExpandedTasks] = useState<Record<number, boolean>>({});
  const [editorMode, setEditorMode] = useState<ReviewEditorMode>('write');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingSubmitted, setEditingSubmitted] = useState<Record<string, boolean>>({});
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, string>>({});
  const [lastSavedAt, setLastSavedAt] = useState<Record<string, string>>({});
  const [aiBusy, setAiBusy] = useState<'generate' | 'polish' | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveReportRef = useRef(onSaveReport);
  onSaveReportRef.current = onSaveReport;

  const clearAutoSaveTimer = () => {
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (sortedTargets.length > 0 && !sortedTargets.some((t) => t.id === selectedId)) {
      setSelectedId(sortedTargets[0].id);
    }
  }, [sortedTargets, selectedId]);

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

  const activeTarget = sortedTargets.find((t) => t.id === selectedId) ?? sortedTargets[0];
  if (!activeTarget) {
    return (
      <div className="pr-scope">
        <div className="ws-sheet">
          <div className="ws-sheet-header">
            <h1 className="pr-page-title">
              Review Workspace: <span className="ws-cycle-name-accent">{cycle.name}</span>
            </h1>
            <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
              Return to cycle overview
            </Button>
          </div>
          <div className="ws-band-context">No review assignments found for this cycle.</div>
        </div>
      </div>
    );
  }

  const isManagerReviewing =
    cycle.status === 'manager_reviewing' || cycle.status === 'completed';
  const totalAssigned = sortedTargets.length;
  const doneAssigned = sortedTargets.filter((t) => t.submitted).length;
  const selfTarget = sortedTargets.find((t) => t.isSelf);
  const peerTargets = sortedTargets.filter((t) => !t.isSelf);
  const peerDoneCount = peerTargets.filter((t) => t.submitted).length;
  const memberPct = totalAssigned > 0 ? Math.round((doneAssigned / totalAssigned) * 100) : 0;

  const isEditingSubmitted = Boolean(editingSubmitted[activeTarget.id]);
  const isEditorLocked = isManagerReviewing || (activeTarget.submitted && !isEditingSubmitted);
  const currentText = isManagerReviewing
    ? activeTarget.draftMarkdown
    : (drafts[activeTarget.id] ?? activeTarget.draftMarkdown);
  const currentDraftValue = drafts[activeTarget.id];
  const savedBaseline = savedDrafts[activeTarget.id] ?? activeTarget.draftMarkdown;
  const hasUnsavedDraftChanges =
    !isManagerReviewing &&
    !activeTarget.submitted &&
    currentDraftValue !== undefined &&
    currentDraftValue !== savedBaseline;
  const currentAutoSaveStatus = autoSaveStatus[activeTarget.id] ?? 'idle';
  const currentLastSavedAt = lastSavedAt[activeTarget.id];

  useEffect(() => {
    clearAutoSaveTimer();
    if (!hasUnsavedDraftChanges || currentDraftValue === undefined) {
      return;
    }

    const targetId = activeTarget.id;
    const kind = activeTarget.isSelf ? 'self' : 'peer';
    const markdownToSave = currentDraftValue;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      setAutoSaveStatus((prev) => ({ ...prev, [targetId]: 'saving' }));
      void onSaveReportRef
        .current({
          targetUserId: targetId,
          kind,
          markdown: markdownToSave,
          submit: false,
        })
        .then(() => {
          const now = new Date();
          const hh = String(now.getHours()).padStart(2, '0');
          const mm = String(now.getMinutes()).padStart(2, '0');
          setSavedDrafts((prev) => ({ ...prev, [targetId]: markdownToSave }));
          setAutoSaveStatus((prev) => ({ ...prev, [targetId]: 'saved' }));
          setLastSavedAt((prev) => ({ ...prev, [targetId]: `${hh}:${mm}` }));
        })
        .catch(() => {
          setAutoSaveStatus((prev) => ({ ...prev, [targetId]: 'error' }));
        });
    }, 800);

    return () => {
      clearAutoSaveTimer();
    };
  }, [
    activeTarget.id,
    activeTarget.isSelf,
    currentDraftValue,
    hasUnsavedDraftChanges,
  ]);
  const points = activeTarget.isSelf
    ? calculateTaskPoints(activeTarget.tasks, 'selfWeight')
    : calculateTaskPoints(activeTarget.tasks, 'managerWeight');

  const handleAiAction = async (mode: 'generate' | 'polish') => {
    setAiBusy(mode);
    try {
      const markdown = await onGenerateAiReport({
        targetUserId: activeTarget.id,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        mode,
        draftText: currentText,
      });
      setDrafts((prev) => ({ ...prev, [activeTarget.id]: markdown }));
    } catch {
      // The mutation shows the API error and the draft stays in the editor.
    } finally {
      setAiBusy(null);
    }
  };

  const handleSave = async (submit: boolean) => {
    clearAutoSaveTimer();
    try {
      await onSaveReport({
        targetUserId: activeTarget.id,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        markdown: currentText,
        submit,
      });
      if (submit) {
        setEditingSubmitted((prev) => ({ ...prev, [activeTarget.id]: false }));
      }
    } catch {
      // The mutation shows the API error.
    }
  };

  return (
    <div className="pr-scope">
      <div className="ws-sheet">
        <header className="ws-sheet-header">
          <h1 className="pr-page-title">
            Review Workspace: <span className="ws-cycle-name-accent">{cycle.name}</span>
          </h1>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
            Return to cycle overview
          </Button>
        </header>
        <section className="ws-band-top" aria-label="Cycle and Reviewees">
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
            <div className="ws-cycle-tracking-summary">
              <span>
                Self:{' '}
                <strong>
                  {selfTarget?.submitted ? '1/1' : '0/1'}
                </strong>
              </span>
              <span>·</span>
              <span>
                Peers:{' '}
                <strong>
                  {peerDoneCount}/{peerTargets.length}
                </strong>
              </span>
              <span>·</span>
              <span>
                Completed:{' '}
                <strong>
                  {doneAssigned}/{totalAssigned}
                </strong>
              </span>
              <div
                className="ws-cycle-progress-track"
                title={`${memberPct}% of your assigned reviews submitted`}
              >
                <div className="ws-cycle-progress-fill" style={{ width: `${memberPct}%` }} />
              </div>
              <span style={{ fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--primary)' }}>
                {memberPct}%
              </span>
            </div>
          </div>

          <div>
            <div className="ws-reviewees-bar">
              <div className="ws-section-label">Assigned Reviewees</div>
              <Tag tone={doneAssigned === totalAssigned ? 'green' : 'ghost'}>
                {totalAssigned === 0
                  ? 'No reviews remaining'
                  : doneAssigned === totalAssigned
                    ? 'All Submitted'
                    : `${totalAssigned - doneAssigned} remaining`}
              </Tag>
            </div>
            <div className="ws-reviewee-card-grid">
              {sortedTargets.map((target) => {
                const isSelected = target.id === activeTarget.id;
                return (
                  <div
                    key={target.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    className={`ws-reviewee-card ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedId(target.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelectedId(target.id);
                      }
                    }}
                  >
                    <div className="ws-reviewee-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                        <Avatar member={resolveAvatarMember(target)} size="sm" />
                        <span className="ws-reviewee-card-name">{target.name}</span>
                      </div>
                      <Tag tone={target.isSelf ? 'klein' : 'ghost'}>
                        {target.isSelf ? 'Self-Review' : 'Peer Review'}
                      </Tag>
                    </div>
                    <div className="ws-reviewee-meta-row">
                      <div className="ws-status-chips">
                        <span className={`ws-status-chip ${target.submitted ? 'done' : 'pending'}`}>
                          {target.submitted ? 'Submitted' : 'Pending'}
                        </span>
                        <span className="ws-status-chip">
                          {target.tasks.length} tasks · {target.stats.completion}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="ws-band-context" aria-label="Evidence and Context">
          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Avatar member={resolveAvatarMember(activeTarget)} size="lg" />
              <div>
                <h3 className="pr-card-title">{activeTarget.name}</h3>
              </div>
            </div>
            <div className="kpi-grid compact">
              <div className="kpi-card">
                <div className="kpi-value">{activeTarget.stats.completion}</div>
                <div className="kpi-label">Completion</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{activeTarget.stats.onTime}</div>
                <div className="kpi-label">On-Time</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value" style={{ color: 'var(--primary)' }}>
                  {points} pts
                </div>
                <div className="kpi-label">Task Points</div>
              </div>
            </div>
          </div>

          <div className="ws-accordion">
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
                    <h4 className="ws-acc-title">
                      {activeTarget.isSelf
                        ? 'Task Evidence & Scope Weighting'
                        : 'Task Evidence & Delivery Context'}
                    </h4>
                    <Tag tone="ghost">{activeTarget.tasks.length} tasks</Tag>
                  </div>
                  <p className="pr-card-subtitle">
                    {tasksOpen
                      ? 'Click any task to inspect deadline, completion time, and manager review'
                      : 'Expand to inspect task evidence and scope weights'}
                  </p>
                </div>
                <span className="collapse-toggle-pill">{tasksOpen ? 'Collapse ▾' : 'Expand ▸'}</span>
              </div>

              {tasksOpen && (
                <div className="ws-acc-body">
                  {activeTarget.tasks.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
                      No completed tasks logged in this cycle yet.
                    </p>
                  ) : (
                    activeTarget.tasks.map((task) => {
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
                              <span className="collapse-toggle-pill">
                                {isExpanded ? 'Hide ▾' : 'Details ▸'}
                              </span>
                            </div>
                          </div>

                          {activeTarget.isSelf &&
                            (task.status === 'Pending' ? (
                              <div className="weight-pills">
                                <span style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                                  Weight: <strong>0 pts</strong> (Pending)
                                </span>
                              </div>
                            ) : (
                              <div
                                className="weight-pills"
                                role="group"
                                aria-label="Self scope weight"
                              >
                                {WEIGHT_OPTIONS.map((opt) => (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    className={`weight-pill ${task.selfWeight === opt.key ? 'selected' : ''}`}
                                    disabled={isManagerReviewing}
                                    onClick={async (ev) => {
                                      ev.stopPropagation();
                                      try {
                                        await onUpdateSelfWeight(activeTarget.id, task.id, opt.key);
                                      } catch {
                                        // The mutation shows the API error.
                                      }
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            ))}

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
          </div>
        </section>

        <section className="ws-band-editor" aria-label="Markdown Report Editor">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">
                {activeTarget.isSelf ? 'Self-Review Report' : `Peer Review for ${activeTarget.name}`}
              </h3>
              <p className="pr-card-subtitle">
                {isManagerReviewing ? (
                  'This cycle is in Manager Reviewing. Your final review is locked and shown in preview mode.'
                ) : activeTarget.submitted && !isEditingSubmitted ? (
                  'This review has been submitted and locked. Click "Edit Review" to make changes.'
                ) : (
                  <>
                    You can use LLM-based features to help write your report. Click &ldquo;Generate
                    new report&rdquo; to generate a draft based on past tasks and manager reviews,
                    or click &ldquo;Polish my report&rdquo; to refine your draft ideas.
                  </>
                )}
              </p>
            </div>
            {!isManagerReviewing && (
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
                        ? (isEditorLocked ? 'View Markdown' : 'Edit Markdown')
                        : mode === 'split'
                          ? 'Split View'
                          : 'Preview Markdown'}
                    </button>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon="sparkles"
                  disabled={isEditorLocked || aiBusy !== null}
                  onClick={() => void handleAiAction('generate')}
                >
                  {aiBusy === 'generate' ? 'Generating...' : 'Generate new report'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isEditorLocked || aiBusy !== null}
                  onClick={() => void handleAiAction('polish')}
                >
                  {aiBusy === 'polish' ? 'Polishing...' : 'Polish my report'}
                </Button>
              </div>
            )}
          </div>

          {isManagerReviewing || editorMode === 'preview' ? (
            <MarkdownPreview text={currentText} />
          ) : editorMode === 'write' ? (
            <textarea
              className="report-textarea"
              value={currentText}
              readOnly={isEditorLocked}
              onChange={(e) =>
                setDrafts((prev) => ({ ...prev, [activeTarget.id]: e.target.value }))
              }
              placeholder="Write your Markdown performance evaluation here..."
            />
          ) : (
            <div className="editor-split-grid">
              <textarea
                className="report-textarea"
                value={currentText}
                readOnly={isEditorLocked}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [activeTarget.id]: e.target.value }))
                }
                placeholder="Write your Markdown performance evaluation here..."
              />
              <MarkdownPreview text={currentText} />
            </div>
          )}

          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              <Tag tone={activeTarget.submitted ? 'green' : isManagerReviewing ? 'ghost' : 'amber'}>
                {activeTarget.submitted
                  ? 'Submitted'
                  : isManagerReviewing
                    ? 'Not Submitted'
                    : 'Draft'}
              </Tag>
              {!isManagerReviewing && !activeTarget.submitted && (
                <span
                  className={`ws-autosave-status ${
                    currentAutoSaveStatus === 'saving'
                      ? 'is-saving'
                      : currentAutoSaveStatus === 'error'
                        ? 'is-error'
                        : hasUnsavedDraftChanges
                          ? 'is-pending'
                          : currentAutoSaveStatus === 'saved'
                            ? 'is-saved'
                            : ''
                  }`}
                >
                  {currentAutoSaveStatus === 'saving'
                    ? 'Saving draft...'
                    : currentAutoSaveStatus === 'error'
                      ? 'Auto-save failed — changes not saved'
                      : hasUnsavedDraftChanges
                        ? 'Unsaved changes · Saving automatically...'
                        : currentAutoSaveStatus === 'saved'
                          ? `All changes saved automatically${currentLastSavedAt ? ` at ${currentLastSavedAt}` : ''}`
                          : 'All changes saved · Auto-save on'}
                </span>
              )}
            </div>
            {!isManagerReviewing && (
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {activeTarget.submitted ? (
                  isEditingSubmitted ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDrafts((prev) => ({
                            ...prev,
                            [activeTarget.id]: activeTarget.draftMarkdown,
                          }));
                          setEditingSubmitted((prev) => ({ ...prev, [activeTarget.id]: false }));
                        }}
                      >
                        Cancel
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => void handleSave(true)}>
                        Update Review
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setEditingSubmitted((prev) => ({ ...prev, [activeTarget.id]: true }))
                      }
                    >
                      Edit Review
                    </Button>
                  )
                ) : (
                  <Button variant="primary" size="sm" onClick={() => void handleSave(true)}>
                    Submit Review
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

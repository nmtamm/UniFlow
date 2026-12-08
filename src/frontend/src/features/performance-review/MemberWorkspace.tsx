import { useEffect, useRef, useState } from 'react';
import { Avatar, Button, Icon, Select, Tag } from '@/components/ui';
import type {
  CycleTrackingSnapshot,
  Member,
  ReviewEditorMode,
  TaskWeight,
  UpsertReviewReportInput,
} from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import {
  MIN_REVIEW_NON_WHITESPACE_CHARS,
  TASK_SORT_OPTIONS,
  WEIGHT_POINTS,
  calculateTaskPoints,
  countNonWhitespaceChars,
  formatCycleDeadline,
  formatCycleTimeSpan,
  sortMemberTasks,
  sortMemberWorkspaceTargets,
  type TaskSortMode,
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
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [taskSort, setTaskSort] = useState<TaskSortMode>('oldest');
  const [editorMode, setEditorMode] = useState<ReviewEditorMode>('write');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingSubmitted, setEditingSubmitted] = useState<Record<string, boolean>>({});
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, string>>({});
  const [lastSavedAt, setLastSavedAt] = useState<Record<string, string>>({});
  const [aiBusy, setAiBusy] = useState<'generate' | 'polish' | null>(null);
  const [historyByTarget, setHistoryByTarget] = useState<
    Record<string, { past: string[]; future: string[] }>
  >({});
  const typingBurstRef = useRef<Record<string, boolean>>({});
  const typingTimerRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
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
    const timers = typingTimerRef.current;
    return () => {
      Object.values(timers).forEach((timer) => {
        if (timer) clearTimeout(timer);
      });
    };
  }, []);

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
  const nonWhitespaceCount = countNonWhitespaceChars(currentText);
  const isReviewTooShort = nonWhitespaceCount < MIN_REVIEW_NON_WHITESPACE_CHARS;
  const targetHistory = historyByTarget[activeTarget.id] ?? { past: [], future: [] };
  const canUndo = !isEditorLocked && targetHistory.past.length > 0;
  const canRedo = !isEditorLocked && targetHistory.future.length > 0;

  const updateDraftWithHistory = (
    targetId: string,
    nextText: string,
    prevText: string,
    immediate = false,
  ) => {
    if (nextText === prevText) return;
    if (immediate) {
      const pendingTimer = typingTimerRef.current[targetId];
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        typingTimerRef.current[targetId] = null;
      }
      typingBurstRef.current[targetId] = false;
      setHistoryByTarget((prev) => {
        const entry = prev[targetId] ?? { past: [], future: [] };
        return {
          ...prev,
          [targetId]: { past: [...entry.past.slice(-49), prevText], future: [] },
        };
      });
    } else {
      if (!typingBurstRef.current[targetId]) {
        typingBurstRef.current[targetId] = true;
        setHistoryByTarget((prev) => {
          const entry = prev[targetId] ?? { past: [], future: [] };
          return {
            ...prev,
            [targetId]: { past: [...entry.past.slice(-49), prevText], future: [] },
          };
        });
      }
      const existingTimer = typingTimerRef.current[targetId];
      if (existingTimer) clearTimeout(existingTimer);
      typingTimerRef.current[targetId] = setTimeout(() => {
        typingBurstRef.current[targetId] = false;
        typingTimerRef.current[targetId] = null;
      }, 450);
    }
    setDrafts((prev) => ({ ...prev, [targetId]: nextText }));
  };

  const handleUndo = () => {
    if (!canUndo) return;
    const targetId = activeTarget.id;
    const pendingTimer = typingTimerRef.current[targetId];
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      typingTimerRef.current[targetId] = null;
    }
    typingBurstRef.current[targetId] = false;
    const previousValue = targetHistory.past[targetHistory.past.length - 1];
    setHistoryByTarget((prev) => {
      const entry = prev[targetId] ?? { past: [], future: [] };
      if (entry.past.length === 0) return prev;
      return {
        ...prev,
        [targetId]: {
          past: entry.past.slice(0, -1),
          future: [currentText, ...entry.future],
        },
      };
    });
    setDrafts((prev) => ({ ...prev, [targetId]: previousValue }));
  };

  const handleRedo = () => {
    if (!canRedo) return;
    const targetId = activeTarget.id;
    const pendingTimer = typingTimerRef.current[targetId];
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      typingTimerRef.current[targetId] = null;
    }
    typingBurstRef.current[targetId] = false;
    const nextValue = targetHistory.future[0];
    setHistoryByTarget((prev) => {
      const entry = prev[targetId] ?? { past: [], future: [] };
      if (entry.future.length === 0) return prev;
      return {
        ...prev,
        [targetId]: {
          past: [...entry.past, currentText],
          future: entry.future.slice(1),
        },
      };
    });
    setDrafts((prev) => ({ ...prev, [targetId]: nextValue }));
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isEditorLocked || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const keyLower = e.key.toLowerCase();
    if (keyLower === 'z' && !e.shiftKey) {
      if (canUndo) {
        e.preventDefault();
        handleUndo();
      }
      return;
    }
    if (keyLower === 'y' || (keyLower === 'z' && e.shiftKey)) {
      if (canRedo) {
        e.preventDefault();
        handleRedo();
      }
    }
  };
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
    const targetId = activeTarget.id;
    const baseline = currentText;
    setAiBusy(mode);
    try {
      const markdown = await onGenerateAiReport({
        targetUserId: targetId,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        mode,
        draftText: baseline,
      });
      updateDraftWithHistory(targetId, markdown, baseline, true);
    } catch {
      // The mutation shows the API error and the draft stays in the editor.
    } finally {
      setAiBusy(null);
    }
  };

  const handleSave = async (submit: boolean) => {
    if (submit && countNonWhitespaceChars(currentText) < MIN_REVIEW_NON_WHITESPACE_CHARS) {
      return;
    }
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
                    onClick={() => {
                      setSelectedId(target.id);
                      setSelectedTaskId(null);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelectedId(target.id);
                        setSelectedTaskId(null);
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

          {(() => {
            const sortedTasks = sortMemberTasks(activeTarget.tasks, taskSort);
            const selectedTask =
              sortedTasks.find((task) => task.id === selectedTaskId) ?? null;
            return (
              <div className="ws-tasks-panel">
                <div className="ws-reviewees-bar">
                  <h4 className="ws-tasks-heading">
                    Assigned Tasks:{' '}
                    <span className="ws-cycle-name-accent">
                      {sortedTasks.length}{' '}
                      {sortedTasks.length === 1 ? 'Task' : 'Tasks'}
                    </span>
                  </h4>
                  {sortedTasks.length > 0 && (
                    <div className="ws-task-sort-wrap">
                      <label htmlFor="ws-task-sort-select" className="ws-task-sort-label">
                        Sort:
                      </label>
                      <Select
                        id="ws-task-sort-select"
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
                  <p className="ws-tasks-empty">No tasks logged yet.</p>
                ) : (
                  <div className="ws-task-chip-grid" role="list" aria-label="Task evidence chips">
                    {sortedTasks.map((task) => {
                      const isSelected = selectedTask?.id === task.id;
                      const statusTone =
                        task.status === 'On-Time'
                          ? 'is-green'
                          : task.status === 'Pending'
                            ? 'is-neutral'
                            : 'is-amber';
                      const weightLabel =
                        task.status === 'Pending'
                          ? '0 pts'
                          : `${WEIGHT_POINTS[task.selfWeight]} pt${WEIGHT_POINTS[task.selfWeight] === 1 ? '' : 's'}`;
                      return (
                        <button
                          key={task.id}
                          type="button"
                          aria-pressed={isSelected}
                          className={`ws-task-chip ${statusTone} ${isSelected ? 'active' : ''}`}
                          onClick={() => setSelectedTaskId(isSelected ? null : task.id)}
                        >
                          <span className="ws-task-chip-title">{task.title}</span>
                          {activeTarget.isSelf && (
                            <span className="ws-task-chip-weight">{weightLabel}</span>
                          )}
                          <Icon
                            name="chevronDown"
                            size={14}
                            className="ws-task-chip-caret"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedTask && (
                  <div className="ws-task-detail-card" role="region" aria-label={selectedTask.title}>
                    <div className="task-mini-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span className="task-title">{selectedTask.title}</span>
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

                    {activeTarget.isSelf &&
                      (selectedTask.status === 'Pending' ? (
                        <div className="weight-pills">
                          <span style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                            Weight: <strong>0 pts</strong> (Pending)
                          </span>
                        </div>
                      ) : (
                        <div className="ws-task-weight-bar">
                          <span className="ws-section-label">Calibrate Weight</span>
                          <div
                            className="weight-pills"
                            role="group"
                            aria-label="Self scope weight"
                          >
                            {WEIGHT_OPTIONS.map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                className={`weight-pill ${selectedTask.selfWeight === opt.key ? 'selected' : ''}`}
                                disabled={isManagerReviewing}
                                onClick={async () => {
                                  try {
                                    await onUpdateSelfWeight(
                                      activeTarget.id,
                                      selectedTask.id,
                                      opt.key,
                                    );
                                  } catch {
                                    // The mutation shows the API error.
                                  }
                                }}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}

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
                        <p style={{ margin: 0, fontSize: '0.8rem' }}>
                          {selectedTask.managerReview}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </section>

        <section className="ws-band-editor" aria-label="Markdown Report Editor">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">
                {activeTarget.isSelf ? 'Self-Review Report' : `Peer Review for ${activeTarget.name}`}
              </h3>
              {(isManagerReviewing || (activeTarget.submitted && !isEditingSubmitted)) && (
                <p className="pr-card-subtitle">
                  {isManagerReviewing
                    ? 'This cycle is in Manager Reviewing. Your final review is locked and shown in preview mode.'
                    : 'This review has been submitted and locked. Click "Edit Review" to make changes.'}
                </p>
              )}
            </div>
            {!isEditorLocked && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className="ws-ai-btn-tooltip">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="wand"
                    className="ws-ai-btn-generate"
                    disabled={aiBusy !== null}
                    aria-describedby="ws-ai-tip-generate"
                    onClick={() => void handleAiAction('generate')}
                  >
                    {aiBusy === 'generate' ? 'Generating...' : 'Generate new report'}
                  </Button>
                  <span id="ws-ai-tip-generate" role="tooltip" className="ws-ai-tooltip-bubble">
                    Generate a draft based on past tasks and manager reviews.
                  </span>
                </span>
                <span className="ws-ai-btn-tooltip">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="feather"
                    className="ws-ai-btn-polish"
                    disabled={aiBusy !== null}
                    aria-describedby="ws-ai-tip-polish"
                    onClick={() => void handleAiAction('polish')}
                  >
                    {aiBusy === 'polish' ? 'Polishing...' : 'Polish my report'}
                  </Button>
                  <span id="ws-ai-tip-polish" role="tooltip" className="ws-ai-tooltip-bubble">
                    Refine and polish your current draft ideas.
                  </span>
                </span>
              </div>
            )}
          </div>

          {isEditorLocked ? (
            <MarkdownPreview text={currentText} />
          ) : (
            <div className="ws-editor-frame">
              <div className="ws-editor-frame-bar">
                <div className="ws-history-controls">
                  <span className="ws-ai-btn-tooltip">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="undo"
                      className="ws-history-btn"
                      aria-label="Undo"
                      aria-describedby="ws-tip-undo"
                      disabled={!canUndo}
                      onClick={handleUndo}
                    />
                    <span id="ws-tip-undo" role="tooltip" className="ws-ai-tooltip-bubble is-left">
                      Undo (Ctrl + Z)
                    </span>
                  </span>
                  <span className="ws-ai-btn-tooltip">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="redo"
                      className="ws-history-btn"
                      aria-label="Redo"
                      aria-describedby="ws-tip-redo"
                      disabled={!canRedo}
                      onClick={handleRedo}
                    />
                    <span id="ws-tip-redo" role="tooltip" className="ws-ai-tooltip-bubble is-left">
                      Redo (Ctrl + Y)
                    </span>
                  </span>
                </div>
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
                <span className="ws-editor-frame-spacer" aria-hidden="true" />
              </div>

              {editorMode === 'preview' ? (
                <MarkdownPreview text={currentText} />
              ) : editorMode === 'write' ? (
                <textarea
                  className="report-textarea"
                  value={currentText}
                  readOnly={isEditorLocked}
                  onKeyDown={handleEditorKeyDown}
                  onChange={(e) =>
                    updateDraftWithHistory(activeTarget.id, e.target.value, currentText)
                  }
                  placeholder="Write your Markdown performance evaluation here..."
                />
              ) : (
                <div className="editor-split-grid">
                  <textarea
                    className="report-textarea"
                    value={currentText}
                    readOnly={isEditorLocked}
                    onKeyDown={handleEditorKeyDown}
                    onChange={(e) =>
                      updateDraftWithHistory(activeTarget.id, e.target.value, currentText)
                    }
                    placeholder="Write your Markdown performance evaluation here..."
                  />
                  <MarkdownPreview text={currentText} />
                </div>
              )}
            </div>
          )}

          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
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
              {!isEditorLocked && isReviewTooShort && (
                <span className="ws-autosave-status" role="status">
                  {nonWhitespaceCount}/{MIN_REVIEW_NON_WHITESPACE_CHARS} non-space chars minimum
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
                          setHistoryByTarget((prev) => ({
                            ...prev,
                            [activeTarget.id]: { past: [], future: [] },
                          }));
                          setEditingSubmitted((prev) => ({ ...prev, [activeTarget.id]: false }));
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        icon="check"
                        className="ws-commit-btn"
                        disabled={isReviewTooShort}
                        onClick={() => void handleSave(true)}
                      >
                        Update Review
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="md"
                      icon="edit"
                      className="ws-commit-btn"
                      onClick={() =>
                        setEditingSubmitted((prev) => ({ ...prev, [activeTarget.id]: true }))
                      }
                    >
                      Edit Review
                    </Button>
                  )
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    icon="check"
                    className="ws-commit-btn"
                    disabled={isReviewTooShort}
                    onClick={() => void handleSave(true)}
                  >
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

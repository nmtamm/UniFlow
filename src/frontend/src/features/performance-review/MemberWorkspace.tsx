import { useEffect, useState } from 'react';
import { Button, Tag } from '@/components/ui';
import type {
  CycleTrackingSnapshot,
  ReviewEditorMode,
  TaskWeight,
  UpsertReviewReportInput,
} from '@/types';
import {
  WEIGHT_POINTS,
  calculateTaskPoints,
  formatCycleDeadline,
  getInitials,
  sortMemberWorkspaceTargets,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';

interface MemberWorkspaceProps {
  snapshot: CycleTrackingSnapshot;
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
  const [aiBusy, setAiBusy] = useState<'generate' | 'polish' | null>(null);

  useEffect(() => {
    if (sortedTargets.length > 0 && !sortedTargets.some((t) => t.id === selectedId)) {
      setSelectedId(sortedTargets[0].id);
    }
  }, [sortedTargets, selectedId]);

  const activeTarget = sortedTargets.find((t) => t.id === selectedId) ?? sortedTargets[0];
  if (!activeTarget) {
    return (
      <div className="pr-scope">
        <div className="pr-page-header">
          <h1 className="pr-page-title">Review Execution Workspace</h1>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
            Return to cycle overview
          </Button>
        </div>
        <div className="pr-card">No review assignments found for this cycle.</div>
      </div>
    );
  }

  const requiredTargets = sortedTargets.filter((t) => !t.skipped);
  const totalAssigned = requiredTargets.length;
  const doneAssigned = requiredTargets.filter((t) => t.submitted).length;
  const selfTarget = sortedTargets.find((t) => t.isSelf);
  const peerTargets = requiredTargets.filter((t) => !t.isSelf);
  const peerDoneCount = peerTargets.filter((t) => t.submitted).length;
  const memberPct = totalAssigned > 0 ? Math.round((doneAssigned / totalAssigned) * 100) : 0;

  const isSkipped = Boolean(activeTarget.skipped);
  const currentText = isSkipped
    ? activeTarget.draftMarkdown
    : (drafts[activeTarget.id] ?? activeTarget.draftMarkdown);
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
    try {
      await onSaveReport({
        targetUserId: activeTarget.id,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        markdown: currentText,
        submit,
      });
    } catch {
      // The mutation shows the API error.
    }
  };

  return (
    <div className="pr-scope">
      <div className="pr-page-header">
        <h1 className="pr-page-title">Review Execution Workspace</h1>
        <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturnOverview}>
          Return to cycle overview
        </Button>
      </div>

      <div className="ws-sheet">
        <section className="ws-band-top" aria-label="Cycle and Reviewees">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">{cycle.name}</h3>
              <div className="ws-cycle-meta">
                <span>Time Span: {cycle.timeSpan}</span>
                <span>•</span>
                <span>Deadline: {formatCycleDeadline(cycle.deadline)}</span>
              </div>
            </div>
            <div className="ws-cycle-tracking-summary">
              <span>
                Self:{' '}
                <strong>
                  {selfTarget?.skipped ? 'Skipped' : selfTarget?.submitted ? '1/1' : '0/1'}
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div className="ws-avatar-dot">{getInitials(target.name)}</div>
                        <span className="ws-reviewee-card-name">{target.name}</span>
                      </div>
                      <Tag tone={target.isSelf ? 'klein' : 'ghost'}>
                        {target.isSelf ? 'Self-Review' : 'Peer Review'}
                      </Tag>
                    </div>
                    <div className="ws-reviewee-meta-row">
                      <div className="ws-status-chips">
                        <span className={`ws-status-chip ${target.skipped ? '' : target.submitted ? 'done' : 'pending'}`}>
                          {target.skipped ? 'Skipped' : target.submitted ? 'Submitted' : 'Pending'}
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
              <div className="ws-avatar-dot lg">{getInitials(activeTarget.name)}</div>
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
                                    disabled={isSkipped}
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
                {isSkipped ? (
                  'This review was skipped. You can still view your saved draft.'
                ) : (
                  <>
                    You can use LLM-based features to help write your report. Click &ldquo;Generate
                    new report&rdquo; to generate a draft based on past tasks and manager reviews,
                    or click &ldquo;Polish my report&rdquo; to refine your draft ideas.
                  </>
                )}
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
                      ? (isSkipped ? 'View Markdown' : 'Edit Markdown')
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
                disabled={isSkipped || aiBusy !== null}
                onClick={() => void handleAiAction('generate')}
              >
                {aiBusy === 'generate' ? 'Generating...' : 'Generate new report'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isSkipped || aiBusy !== null}
                onClick={() => void handleAiAction('polish')}
              >
                {aiBusy === 'polish' ? 'Polishing...' : 'Polish my report'}
              </Button>
            </div>
          </div>

          {editorMode === 'write' ? (
            <textarea
              className="report-textarea"
              value={currentText}
              readOnly={isSkipped}
              onChange={(e) =>
                setDrafts((prev) => ({ ...prev, [activeTarget.id]: e.target.value }))
              }
              placeholder="Write your Markdown performance evaluation here..."
            />
          ) : editorMode === 'preview' ? (
            <MarkdownPreview text={currentText} />
          ) : (
            <div className="editor-split-grid">
              <textarea
                className="report-textarea"
                value={currentText}
                readOnly={isSkipped}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [activeTarget.id]: e.target.value }))
                }
                placeholder="Write your Markdown performance evaluation here..."
              />
              <MarkdownPreview text={currentText} />
            </div>
          )}

          <div className="pr-card-header">
            <Tag tone={isSkipped ? 'ghost' : activeTarget.submitted ? 'green' : 'amber'}>
              {isSkipped ? 'Skipped' : activeTarget.submitted ? 'Submitted' : 'Draft'}
            </Tag>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <Button
                variant="ghost"
                size="sm"
                disabled={isSkipped}
                onClick={() => void handleSave(false)}
              >
                Save Draft
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isSkipped}
                onClick={() => void handleSave(true)}
              >
                {activeTarget.isSelf
                  ? activeTarget.submitted
                    ? 'Update Self-Review'
                    : 'Submit Self-Review'
                  : activeTarget.submitted
                    ? 'Update Peer Review'
                    : 'Submit Peer Review'}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

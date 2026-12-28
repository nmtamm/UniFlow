import { TaskWeightReview } from "./TaskWeightReview";
import { weightProgress } from "./weightReviewLogic";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Button, LoadingState, Tag } from '@/components/ui';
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
  calculateTaskPoints,
  countNonWhitespaceChars,
  sortMemberWorkspaceTargets,
} from './logic';
import { ApiError } from '@/services/api/client';
import { AiReviewGuardrail } from './AiReviewGuardrail';
import { MarkdownPreview } from './MarkdownPreview';
import { RevieweeMetricsHeader } from './RevieweeMetricsHeader';
import { useAiActivity } from '@/hooks/useAiActivity';
import { useDraftHistory } from './useDraftHistory';

interface MemberWorkspaceProps {
  isManager?: boolean;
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

export function MemberWorkspace({
  isManager = false,
  snapshot,
  members,
  onReturnOverview,
  onUpdateSelfWeight,
  onSaveReport,
  onGenerateAiReport,
}: MemberWorkspaceProps) {
  const { cycle, memberAssignments } = snapshot;
  const sortedTargets = useMemo(
    () => (isManager ? [] : sortMemberWorkspaceTargets(memberAssignments)),
    [isManager, memberAssignments],
  );
  const [selectedId, setSelectedId] = useState<string>(() => sortedTargets.find(t => t.isSelf && !t.submitted)?.id ?? sortedTargets[0]?.id ?? '');
  const [editorMode, setEditorMode] = useState<ReviewEditorMode>('write');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingSubmitted, setEditingSubmitted] = useState<Record<string, boolean>>({});
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, string>>({});
  const [lastSavedAt, setLastSavedAt] = useState<Record<string, string>>({});
  const activity = useAiActivity(cycle.projectId, 'review', cycle.id);
  const [localAiBusy, setAiBusy] = useState<{ mode: 'generate' | 'polish'; targetId: string } | null>(
    null,
  );
  const [aiGuardrail, setAiGuardrail] = useState<{
    targetId: string;
    message: string;
    nonce: number;
  } | null>(null);
  const [submittingTargetId, setSubmittingTargetId] = useState<string | null>(null);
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
  const activeTargetId = activeTarget?.id ?? '';
  const activeTargetIsSelf = activeTarget?.isSelf ?? false;
  const isManagerReviewing = cycle.status === 'manager_reviewing' || cycle.status === 'completed';
  const isEditingSubmitted = Boolean(activeTarget && editingSubmitted[activeTarget.id]);
  const isEditorLocked =
    !activeTarget || isManagerReviewing || (activeTarget.submitted && !isEditingSubmitted);

  const currentText = activeTarget
    ? isManagerReviewing
      ? activeTarget.draftMarkdown
      : (drafts[activeTarget.id] ?? activeTarget.draftMarkdown)
    : '';
  const {
    canUndo,
    canRedo,
    updateDraftWithHistory,
    clearDraftHistory,
    handleUndo,
    handleRedo,
    handleEditorKeyDown,
  } = useDraftHistory(activeTargetId, currentText, isEditorLocked, setDrafts);
  const currentDraftValue = activeTarget ? drafts[activeTarget.id] : undefined;
  const savedBaseline = activeTarget
    ? (savedDrafts[activeTarget.id] ?? activeTarget.draftMarkdown)
    : '';
  const hasUnsavedDraftChanges = Boolean(
    activeTarget &&
      !isManagerReviewing &&
      !activeTarget.submitted &&
      currentDraftValue !== undefined &&
      currentDraftValue !== savedBaseline,
  );

  useEffect(() => {
    clearAutoSaveTimer();
    if (!activeTargetId || !hasUnsavedDraftChanges || currentDraftValue === undefined) {
      return;
    }

    const targetId = activeTargetId;
    const kind = activeTargetIsSelf ? 'self' : 'peer';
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
  }, [activeTargetId, activeTargetIsSelf, currentDraftValue, hasUnsavedDraftChanges]);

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

  const totalAssigned = sortedTargets.length;
  const doneAssigned = sortedTargets.filter((t) => t.submitted).length;
  const selfTarget = sortedTargets.find((t) => t.isSelf);
  const peerTargets = sortedTargets.filter((t) => !t.isSelf);
  const peerDoneCount = peerTargets.filter((t) => t.submitted).length;
  const memberPct = totalAssigned > 0 ? Math.round((doneAssigned / totalAssigned) * 100) : 0;

  const missing = activeTarget.isSelf ? weightProgress(activeTarget.tasks, 'self').missing : 0;
  const nonWhitespaceCount = countNonWhitespaceChars(currentText);
  const isReviewTooShort = nonWhitespaceCount < MIN_REVIEW_NON_WHITESPACE_CHARS;
  const currentAutoSaveStatus = autoSaveStatus[activeTarget.id] ?? 'idle';
  const currentLastSavedAt = lastSavedAt[activeTarget.id];
  const points = calculateTaskPoints(
    activeTarget.tasks.filter((t) => t.selfWeightReviewed),
    'selfWeight',
  );

  const aiBusy = localAiBusy ?? activity.job ?? null;
  const isAnyAiBusy = activity.checking || aiBusy !== null;
  const isTargetAiBusy = aiBusy !== null && aiBusy.targetId === activeTarget.id;
  const activeGuardrail = aiGuardrail?.targetId === activeTarget.id ? aiGuardrail : null;

  const clearTargetGuardrail = (targetId: string) => {
    setAiGuardrail((prev) => (prev?.targetId === targetId ? null : prev));
  };

  const handleAiAction = async (mode: 'generate' | 'polish') => {
    if (isAnyAiBusy) return;
    const targetId = activeTarget.id;
    const baseline = currentText;
    clearTargetGuardrail(targetId);
    setAiBusy({ mode, targetId });
    try {
      const markdown = await onGenerateAiReport({
        targetUserId: targetId,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        mode,
        draftText: baseline,
      });
      updateDraftWithHistory(targetId, markdown, baseline, true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setAiGuardrail((prev) => ({
          targetId,
          message: err.message || 'The provided draft is not genuine workplace performance feedback.',
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
      // Other API errors are surfaced by the mutation toast; draft stays in the editor.
    } finally {
      setAiBusy((prev) => (prev?.targetId === targetId ? null : prev));
    }
  };

  const isTargetSubmitting = submittingTargetId === activeTarget.id;

  const handleSave = async (submit: boolean) => {
    if (submit && (missing > 0 || isReviewTooShort || isTargetSubmitting)) {
      return;
    }
    const targetId = activeTarget.id;
    clearAutoSaveTimer();
    if (submit) {
      setSubmittingTargetId(targetId);
    }
    try {
      await onSaveReport({
        targetUserId: targetId,
        kind: activeTarget.isSelf ? 'self' : 'peer',
        markdown: currentText,
        submit,
      });
      if (submit) {
        setEditingSubmitted((prev) => ({ ...prev, [targetId]: false }));
      }
    } catch {
      // The mutation shows the API error.
    } finally {
      if (submit) {
        setSubmittingTargetId((prev) => (prev === targetId ? null : prev));
      }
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
          <div>
            <div className="ws-reviewees-bar">
              <div className="ws-section-label">Assigned reviewees</div>
              <div className="ws-cycle-tracking-summary">
                <span>
                  Self <strong>{selfTarget?.submitted ? '1/1' : '0/1'}</strong>
                </span>
                <span>·</span>
                <span>
                  Peers{' '}
                  <strong>
                    {peerDoneCount}/{peerTargets.length}
                  </strong>
                </span>
                <div
                  className="ws-cycle-progress-track"
                  title={`${memberPct}% of your assigned reviews submitted`}
                >
                  <div className="ws-cycle-progress-fill" style={{ width: `${memberPct}%` }} />
                </div>
                <span style={{ fontWeight: 700, fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--primary)' }}>
                  {memberPct}%
                </span>
              </div>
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
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelectedId(target.id);
                      }
                    }}
                  >
                    <div className="ws-reviewee-card-top">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          minWidth: 0,
                          width: '100%',
                        }}
                      >
                        <Avatar member={resolveAvatarMember(target)} size="sm" />
                        <span className="ws-reviewee-card-name" title={target.name}>
                          {target.name}
                        </span>
                      </div>
                    </div>
                    <div className="ws-reviewee-meta-row">
                      <span className={`ws-status-chip ${target.submitted ? 'done' : 'pending'}`}>
                        {target.submitted ? 'Submitted' : 'Pending'}
                      </span>
                      {target.isSelf && <Tag tone="klein">Self-Review</Tag>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="ws-band-context" aria-label="Evidence and Context">
          <RevieweeMetricsHeader
            member={resolveAvatarMember(activeTarget)}
            completion={activeTarget.stats.completion}
            onTime={activeTarget.stats.onTime}
            points={points}
            pointsLabel="Task Points"
          />

          <TaskWeightReview key={activeTarget.id} tasks={activeTarget.tasks}
            role={activeTarget.isSelf ? 'self' : 'peer'} locked={isEditorLocked}
            historical={isEditorLocked && activeTarget.submitted}
            onChange={activeTarget.isSelf ? (id,w) => onUpdateSelfWeight(activeTarget.id,id,w) : undefined} />
        </section>

        <section className="ws-band-editor" aria-label="Markdown Report Editor">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">
                {activeTarget.isSelf
                  ? 'Self-Review Report'
                  : `Peer Review for ${activeTarget.name}`}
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
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}
              >
                <span className="ws-ai-btn-tooltip">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="wand"
                    className="ws-ai-btn-generate"
                    disabled={isAnyAiBusy}
                    aria-describedby="ws-ai-tip-generate"
                    onClick={() => void handleAiAction('generate')}
                  >
                    {isTargetAiBusy && aiBusy?.mode === 'generate'
                      ? 'Generating...'
                      : 'Generate new report'}
                  </Button>
                  <span id="ws-ai-tip-generate" role="tooltip" className="ws-ai-tooltip-bubble">
                    {isAnyAiBusy && !isTargetAiBusy
                      ? 'Another AI review request is currently running.'
                      : 'Generate a draft based on past tasks and manager reviews.'}
                  </span>
                </span>
                <span className="ws-ai-btn-tooltip">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="feather"
                    className="ws-ai-btn-polish"
                    disabled={isAnyAiBusy}
                    aria-describedby="ws-ai-tip-polish"
                    onClick={() => void handleAiAction('polish')}
                  >
                    {isTargetAiBusy && aiBusy?.mode === 'polish'
                      ? 'Polishing...'
                      : 'Polish my report'}
                  </Button>
                  <span id="ws-ai-tip-polish" role="tooltip" className="ws-ai-tooltip-bubble">
                    {isAnyAiBusy && !isTargetAiBusy
                      ? 'Another AI review request is currently running.'
                      : 'Refine and polish your current draft ideas.'}
                  </span>
                </span>
              </div>
            )}
          </div>

          {isEditorLocked ? (
            <MarkdownPreview text={currentText} />
          ) : (
            <div className={`ws-editor-frame${activeGuardrail ? ' is-rejected' : ''}`}>
              {activeGuardrail && (
                <AiReviewGuardrail
                  key={activeGuardrail.nonce}
                  message={activeGuardrail.message}
                  busy={isAnyAiBusy}
                  onUseTaskEvidence={() => void handleAiAction('generate')}
                  onDismiss={() => clearTargetGuardrail(activeTarget.id)}
                />
              )}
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
                      disabled={!canUndo || isTargetAiBusy}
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
                      disabled={!canRedo || isTargetAiBusy}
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
                      disabled={isTargetAiBusy}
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

              {isTargetAiBusy ? (
                <div className="ws-editor-ai-loading">
                  <LoadingState
                    size="md"
                    title={
                      aiBusy?.mode === 'generate'
                        ? `Drafting review for ${activeTarget.name}…`
                        : 'Polishing your review draft…'
                    }
                    description={
                      aiBusy?.mode === 'generate'
                        ? 'Analyzing completed tasks and recorded manager feedback.'
                        : 'Refining clarity and structure while keeping your original points.'
                    }
                  />
                </div>
              ) : editorMode === 'preview' ? (
                <MarkdownPreview text={currentText} />
              ) : editorMode === 'write' ? (
                <textarea
                  className="report-textarea"
                  value={currentText}
                  readOnly={isEditorLocked}
                  onKeyDown={handleEditorKeyDown}
                  onChange={(e) => {
                    clearTargetGuardrail(activeTarget.id);
                    updateDraftWithHistory(activeTarget.id, e.target.value, currentText);
                  }}
                  placeholder="Write your Markdown performance evaluation here..."
                />
              ) : (
                <div className="editor-split-grid">
                  <textarea
                    className="report-textarea"
                    value={currentText}
                    readOnly={isEditorLocked}
                    onKeyDown={handleEditorKeyDown}
                    onChange={(e) => {
                      clearTargetGuardrail(activeTarget.id);
                      updateDraftWithHistory(activeTarget.id, e.target.value, currentText);
                    }}
                    placeholder="Write your Markdown performance evaluation here..."
                  />
                  <MarkdownPreview text={currentText} />
                </div>
              )}
            </div>
          )}

          <div className="pr-card-header">
            <div
              style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}
            >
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
              {!isEditorLocked && missing > 0 && <span>Weights left to review: {missing}</span>}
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
                        disabled={isTargetSubmitting}
                        onClick={() => {
                          setDrafts((prev) => ({
                            ...prev,
                            [activeTarget.id]: activeTarget.draftMarkdown,
                          }));
                          clearDraftHistory(activeTarget.id);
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
                        disabled={isReviewTooShort || missing > 0 || isTargetSubmitting || isTargetAiBusy}
                        onClick={() => void handleSave(true)}
                      >
                        {isTargetSubmitting ? 'Updating...' : 'Update Review'}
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
                    disabled={isReviewTooShort || missing > 0 || isTargetSubmitting || isTargetAiBusy}
                    onClick={() => void handleSave(true)}
                  >
                    {isTargetSubmitting ? 'Submitting...' : 'Submit Review'}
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

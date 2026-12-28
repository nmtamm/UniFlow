import { RevieweeMetricsHeader } from './RevieweeMetricsHeader';
import { TaskWeightReview } from './TaskWeightReview';
import { weightProgress } from './weightReviewLogic';
import { useEffect, useRef, useState } from 'react';
import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  LoadingState,
  Tag,
} from '@/components/ui';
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
  MIN_REVIEW_NON_WHITESPACE_CHARS,
  RATING_LABELS,
  calculateTaskPoints,
  computeCycleProgress,
  countNonWhitespaceChars,
  formatCycleDeadline,
  isManagerMember,
  resolveRevieweeStatus,
  sortManagerReviewees,
} from './logic';
import { ApiError } from '@/services/api/client';
import { AiReviewGuardrail } from './AiReviewGuardrail';
import { MarkdownPreview } from './MarkdownPreview';
import { useAiActivity } from '@/hooks/useAiActivity';
import { useDraftHistory } from './useDraftHistory';

interface ManagerCalibrationProps {
  projectId: number;
  snapshot: CycleTrackingSnapshot;
  members?: Member[];
  currentUserId: string;
  onReturnOverview: () => void;
  onExtendDeadline?: () => void;
  onFinishPeerReview?: () => Promise<void>;
  isFinishingPeerReview?: boolean;
  onCompleteCycle?: () => Promise<void>;
  isCompletingCycle?: boolean;
  onSendReminder: (payload: SendCycleReminderPayload) => Promise<void>;
  onUpdateManagerWeight: (userId: string, taskId: number, weight: TaskWeight) => Promise<void>;
  onGenerateAiReport: (args: {
    targetUserId: string;
    kind: 'manager';
    mode: 'generate' | 'polish';
    draftText: string;
  }) => Promise<string>;
  onSaveDraft?: (userId: string, markdown: string, rating?: number) => Promise<void>;
  onPublishReview: (userId: string, rating: number, markdown: string) => Promise<void>;
}

export function ManagerCalibration({
  projectId,
  snapshot,
  members,
  currentUserId,
  onReturnOverview,
  onExtendDeadline,
  onFinishPeerReview,
  isFinishingPeerReview = false,
  onCompleteCycle,
  isCompletingCycle = false,
  onSendReminder,
  onUpdateManagerWeight,
  onGenerateAiReport,
  onSaveDraft,
  onPublishReview,
}: ManagerCalibrationProps) {
  const { cycle, reviewees } = snapshot;
  const activeMembers = sortManagerReviewees(
    reviewees.filter((m) => !m.excluded),
    currentUserId,
  );
  const [selectedId, setSelectedId] = useState<string>(activeMembers[0]?.id ?? '');
  const [reviewSlideIndex, setReviewSlideIndex] = useState(0);
  const [expandedReviewOpen, setExpandedReviewOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<ReviewEditorMode>('write');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savedDrafts, setSavedDrafts] = useState<Record<string, string>>({});
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [lastSavedAt, setLastSavedAt] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [editingFinalized, setEditingFinalized] = useState<Record<string, boolean>>({});
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;

  const clearAutoSaveTimer = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  };
  const activity = useAiActivity(cycle.projectId, 'review', cycle.id);
  const [localAiBusy, setAiBusy] = useState<{ mode: 'generate' | 'polish'; targetId: string } | null>(
    null,
  );
  const [aiGuardrail, setAiGuardrail] = useState<{
    targetId: string;
    message: string;
    nonce: number;
  } | null>(null);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [confirmCompleteCycleOpen, setConfirmCompleteCycleOpen] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const isPeerReviewing = cycle.status === 'peer_reviewing';
  const isManagerReviewing = cycle.status === 'manager_reviewing';
  const isCompleted = cycle.status === 'completed';
  const remainingUncalibrated = activeMembers.filter(
    m => !m.isCalibrated || weightProgress(m.tasks, 'manager').missing > 0,
  );
  const calibratedCount = activeMembers.length - remainingUncalibrated.length;
  const allMembersCalibrated = activeMembers.length > 0 && remainingUncalibrated.length === 0;

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedId)) {
      setSelectedId(activeMembers[0].id);
    }
  }, [activeMembers, selectedId]);

  useEffect(() => {
    setReviewSlideIndex(0);
    setExpandedReviewOpen(false);
    setConfirmFinalizeOpen(false);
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

  const selected = activeMembers.find((m) => m.id === selectedId) ?? activeMembers[0];
  const isSelectedManager = Boolean(
    selected && (selected.role === 'manager' || selected.id === currentUserId),
  );
  const isEditingFinalized = Boolean(selected && editingFinalized[selected.id]);
  const isEditorLocked =
    isCompleted || (Boolean(selected?.isCalibrated) && !isEditingFinalized);

  const currentMarkdown = selected
    ? isCompleted
      ? selected.managerReportMarkdown
      : (drafts[selected.id] ?? selected.managerReportMarkdown)
    : '';
  const nonWhitespaceCount = countNonWhitespaceChars(currentMarkdown);
  const isReportTooShort = nonWhitespaceCount < MIN_REVIEW_NON_WHITESPACE_CHARS;
  const {
    canUndo,
    canRedo,
    updateDraftWithHistory,
    handleUndo,
    handleRedo,
    handleEditorKeyDown,
  } = useDraftHistory(selected?.id ?? '', currentMarkdown, isEditorLocked, setDrafts);

  const selectedIdForHooks = selected?.id ?? '';
  const currentRating = selected
    ? isCompleted
      ? (selected.finalRating ?? 4)
      : (ratings[selected.id] ?? selected.finalRating ?? 4)
    : 4;
  const currentDraftValue = selected ? drafts[selected.id] : undefined;
  const savedBaseline = selected ? (savedDrafts[selected.id] ?? selected.managerReportMarkdown) : '';
  const hasUnsavedDraftChanges = Boolean(
    selected &&
      onSaveDraft &&
      isManagerReviewing &&
      !selected.isCalibrated &&
      currentDraftValue !== undefined &&
      currentDraftValue !== savedBaseline,
  );

  useEffect(() => {
    clearAutoSaveTimer();
    if (
      !selectedIdForHooks ||
      !hasUnsavedDraftChanges ||
      currentDraftValue === undefined ||
      !onSaveDraftRef.current
    ) {
      return;
    }

    const targetId = selectedIdForHooks;
    const markdownToSave = currentDraftValue;
    const ratingToSave = currentRating;

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      setAutoSaveStatus((prev) => ({ ...prev, [targetId]: 'saving' }));
      void onSaveDraftRef
        .current?.(targetId, markdownToSave, ratingToSave)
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
  }, [selectedIdForHooks, currentDraftValue, currentRating, hasUnsavedDraftChanges]);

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
  const missing = weightProgress(selected.tasks, 'manager').missing;
  const displayPoints =
    selected.tasks.length > 0
      ? calculateTaskPoints(selected.tasks.filter(t => isEditorLocked || (isPeerReviewing ? t.selfWeightReviewed : t.managerWeightReviewed)), isPeerReviewing ? 'selfWeight' : 'managerWeight')
      : isPeerReviewing
        ? (selected.selfCalibratedPoints ?? 0)
        : selected.defaultPoints;
  const currentAutoSaveStatus = autoSaveStatus[selected.id] ?? 'idle';
  const currentLastSavedAt = lastSavedAt[selected.id];

  const reviewSlides: Array<{
    key: string;
    reviewType: 'self' | 'peer';
    typeLabel: string;
    reviewerId: string;
    reviewerName: string;
    submitted: boolean;
    submittedAt: string | null;
    markdown: string;
  }> = [];

  if (!isSelectedManager) {
    reviewSlides.push({
      key: `self-${selected.id}`,
      reviewType: 'self',
      typeLabel: 'Self-Review',
      reviewerId: selected.id,
      reviewerName: selected.name,
      submitted: selected.hasSubmittedSelf,
      submittedAt: null,
      markdown: selected.selfReportMarkdown,
    });
  }

  selected.peerReports.forEach((pr) => {
    reviewSlides.push({
      key: `peer-${pr.reviewerId}`,
      reviewType: 'peer',
      typeLabel: 'Peer Review',
      reviewerId: pr.reviewerId,
      reviewerName: pr.reviewerName,
      submitted: pr.submitted,
      submittedAt: pr.submittedAt,
      markdown: pr.markdown,
    });
  });

  const safeSlideIndex =
    reviewSlides.length > 0 ? Math.min(reviewSlideIndex, reviewSlides.length - 1) : 0;
  const activeSlide = reviewSlides[safeSlideIndex] ?? null;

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

  const aiBusy = localAiBusy ?? activity.job ?? null;
  const isAnyAiBusy = activity.checking || aiBusy !== null;
  const isTargetAiBusy = aiBusy !== null && aiBusy.targetId === selected.id;
  const activeGuardrail = aiGuardrail?.targetId === selected.id ? aiGuardrail : null;

  const clearTargetGuardrail = (targetId: string) => {
    setAiGuardrail((prev) => (prev?.targetId === targetId ? null : prev));
  };

  const handleAiAction = async (mode: 'generate' | 'polish') => {
    if (isAnyAiBusy) return;
    const targetId = selected.id;
    const baseline = currentMarkdown;
    clearTargetGuardrail(targetId);
    setAiBusy({ mode, targetId });
    try {
      const markdown = await onGenerateAiReport({
        targetUserId: targetId,
        kind: 'manager',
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
          <div className="calib-team-bar">
            <div className="ws-section-label">Team reviewees</div>
            <div className="calib-team-bar-right">
              <div className="ws-cycle-tracking-summary">
                <span>
                  Self{' '}
                  <strong>
                    {progress.selfDoneCount}/{progress.totalTracked}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Peers{' '}
                  <strong>
                    {progress.peerSubmittedTotal}/{progress.peerExpectedTotal}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Ready{' '}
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
                <span className="ws-cycle-progress-pct">{progress.overallPct}%</span>
              </div>

              {isPeerReviewing && pendingReminderGroups.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="bell"
                  className="calib-inline-action-btn"
                  onClick={() => void sendReminders('all_pending', pendingReminderGroups.flat())}
                >
                  Remind All Pending ({pendingReminderGroups.length})
                </Button>
              )}

              {isManagerReviewing && (onExtendDeadline || onCompleteCycle) && (
                <div className="calib-cycle-actions">
                  {onExtendDeadline && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="clock"
                      className="calib-inline-action-btn calib-extend-deadline-btn"
                      onClick={onExtendDeadline}
                    >
                      Extend Deadline
                    </Button>
                  )}
                  {onCompleteCycle && (
                    <Button
                      variant={allMembersCalibrated ? 'green' : 'ghost'}
                      size="sm"
                      icon="shieldCheck"
                      iconSize={15}
                      className={
                        allMembersCalibrated ? 'ws-commit-btn' : 'calib-inline-action-btn'
                      }
                      disabled={!allMembersCalibrated || isCompletingCycle}
                      title={
                        allMembersCalibrated
                          ? 'Finalize and complete this review cycle'
                          : `Remaining reviews: ${remainingUncalibrated.map((m) => m.name).join(', ')}`
                      }
                      onClick={() => setConfirmCompleteCycleOpen(true)}
                    >
                      {allMembersCalibrated
                        ? 'Finalize Cycle'
                        : `Finalize Cycle (${calibratedCount}/${activeMembers.length})`}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="ws-reviewee-card-grid">
            {activeMembers.map((member) => {
              const isSelected = member.id === selected.id;
              const weights = weightProgress(member.tasks, 'manager');
              const isMemberManager = Boolean(
                member.role === 'manager' || member.id === currentUserId,
              );
              const badge = resolveRevieweeStatus(member, cycle, currentUserId);
              const reminderTargets = reminderTargetsByReviewee.get(member.id) ?? [];
              const peersComplete =
                member.peers.length === 0 || member.peersSubmittedCount >= member.peers.length;
              const displayName = `${member.name}${member.id === currentUserId ? ' (You)' : ''}`;

              return (
                <div
                  key={member.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  className={`ws-reviewee-card is-manager-card ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelectedId(member.id)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      setSelectedId(member.id);
                    }
                  }}
                >
                  <div className="ws-reviewee-card-top">
                    <div className="calib-card-identity">
                      <Avatar member={resolveAvatarMember(member)} size="sm" />
                      <span className="ws-reviewee-card-name" title={displayName}>
                        {displayName}
                      </span>
                    </div>
                  </div>

                  <div className="calib-card-progress-line">
                    {isPeerReviewing &&
                      (isMemberManager ? (
                        <span className="calib-card-meta-item is-role">Manager</span>
                      ) : (
                        <span
                          className={`calib-card-meta-item ${member.hasSubmittedSelf ? 'is-done' : 'is-pending'}`}
                        >
                          Self {member.hasSubmittedSelf ? 'Done' : 'Pending'}
                        </span>
                      ))}
                    {isPeerReviewing && (
                      <>
                        <span className="calib-card-meta-sep" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`calib-card-meta-item ${peersComplete ? 'is-done' : 'is-pending'}`}
                        >
                          Peers {member.peersSubmittedCount}/{member.peers.length}
                        </span>
                      </>
                    )}
                    {isManagerReviewing && (
                      <span
                        className={`calib-card-meta-item ${weights.missing === 0 ? 'is-done' : ''}`}
                      >
                        Weights {weights.checked}/{weights.total}
                      </span>
                    )}
                  </div>

                  <div className="ws-reviewee-meta-row">
                    <Tag tone={badge.tone}>{badge.label}</Tag>
                    {isPeerReviewing && reminderTargets.length > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="bell"
                        className="calib-card-remind-btn"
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
        </section>

        <section className="ws-band-context" aria-label="Calibration Evidence">
          <RevieweeMetricsHeader
            member={resolveAvatarMember(selected)}
            completion={selected.stats.completion}
            onTime={selected.stats.onTime}
            points={displayPoints}
            pointsLabel={
              isPeerReviewing
                ? isSelectedManager
                  ? 'Default Points'
                  : 'Self-Evaluated Points'
                : 'Calibrated Points'
            }
          />

          <TaskWeightReview key={selected.id} tasks={selected.tasks}
            role={isPeerReviewing ? 'self' : 'manager'} locked={isPeerReviewing || isEditorLocked}
            historical={isEditorLocked} compareSelf={!isPeerReviewing && !isSelectedManager}
            onChange={isManagerReviewing ? (id,w) => onUpdateManagerWeight(selected.id,id,w) : undefined} />

          {/* Self & Peer Reviews Carousel */}
          <div className="calib-review-carousel">
            <div className="calib-carousel-header">
              <div className="calib-carousel-title-group">
                <h4 className="ws-tasks-heading">
                  Self &amp; Peer Reviews:{' '}
                  <span className="ws-cycle-name-accent">
                    {reviewSlides.length > 0 ? `${safeSlideIndex + 1} / ${reviewSlides.length}` : '0'}
                  </span>
                </h4>
                {reviewSlides.length > 1 && (
                  <div className="calib-carousel-nav-group">
                    <button
                      type="button"
                      className="calib-carousel-nav-btn is-prev"
                      aria-label="Previous review"
                      disabled={safeSlideIndex <= 0}
                      onClick={() => setReviewSlideIndex((i) => Math.max(0, i - 1))}
                    >
                      <Icon name="chevronLeft" size={15} />
                    </button>
                    <button
                      type="button"
                      className="calib-carousel-nav-btn is-next"
                      aria-label="Next review"
                      disabled={safeSlideIndex >= reviewSlides.length - 1}
                      onClick={() =>
                        setReviewSlideIndex((i) => Math.min(reviewSlides.length - 1, i + 1))
                      }
                    >
                      <Icon name="chevronRight" size={15} />
                    </button>
                  </div>
                )}
              </div>

              {reviewSlides.length > 0 && (
                <div className="calib-carousel-controls">
                  <div className="calib-carousel-pills" role="tablist" aria-label="Review slides">
                    {reviewSlides.map((slide, idx) => (
                      <button
                        key={slide.key}
                        type="button"
                        role="tab"
                        aria-selected={idx === safeSlideIndex}
                        className={`calib-carousel-pill ${slide.submitted ? 'is-done' : 'is-pending'} ${idx === safeSlideIndex ? 'active' : ''}`}
                        onClick={() => setReviewSlideIndex(idx)}
                      >
                        {slide.submitted && (
                          <Icon name="check" size={12} strokeWidth={2.5} className="calib-pill-check" />
                        )}
                        <span>{slide.reviewType === 'self' ? 'Self-Review' : slide.reviewerName}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {!activeSlide ? (
              <p className="ws-tasks-empty">No self or peer reviews assigned for this member.</p>
            ) : (
              <div className="calib-carousel-stage">
                <div className="calib-carousel-card" role="tabpanel" aria-label={activeSlide.typeLabel}>
                  <div className="pr-card-header has-divider calib-carousel-card-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <Avatar
                        member={resolveAvatarMember({
                          id: activeSlide.reviewerId,
                          name: activeSlide.reviewerName,
                        })}
                        size="sm"
                      />
                      <strong>{activeSlide.reviewerName}</strong>
                      <Tag tone={activeSlide.reviewType === 'self' ? 'klein' : 'ghost'}>
                        {activeSlide.typeLabel}
                      </Tag>
                      <Tag tone={activeSlide.submitted ? 'green' : 'amber'}>
                        {activeSlide.submitted ? 'Submitted' : 'Pending'}
                      </Tag>
                    </div>
                    <div className="calib-carousel-card-meta">
                      {activeSlide.submitted && activeSlide.submittedAt && (
                        <span className="calib-submitted-at">
                          Submitted {formatCycleDeadline(activeSlide.submittedAt)}
                        </span>
                      )}
                      {activeSlide.submitted && (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon="maximize"
                          className="calib-expand-btn"
                          aria-label="Expand full review"
                          title="Expand full review"
                          onClick={() => setExpandedReviewOpen(true)}
                        />
                      )}
                    </div>
                  </div>

                  <div className={`calib-carousel-body ${activeSlide.submitted ? 'is-submitted' : 'is-pending'}`}>
                    {activeSlide.submitted ? (
                      <MarkdownPreview text={activeSlide.markdown} framed={false} />
                    ) : (
                      <div className="calib-pending-state">
                        <div className="calib-pending-orb" aria-hidden="true">
                          <Icon name="clock" size={18} />
                        </div>
                        <h5 className="calib-pending-title">
                          {activeSlide.reviewType === 'self'
                            ? 'Self-Review Not Submitted Yet'
                            : 'Peer Review Not Submitted Yet'}
                        </h5>
                        <p className="calib-pending-desc">
                          {isPeerReviewing ? (
                            <>
                              <strong>{activeSlide.reviewerName}</strong> hasn&apos;t turned in their{' '}
                              {activeSlide.reviewType === 'self' ? 'self-review' : 'peer review'} yet.
                              {activeSlide.reviewerId !== currentUserId
                                ? ' Send a reminder before the submission deadline.'
                                : ''}
                            </>
                          ) : (
                            <>
                              <strong>{activeSlide.reviewerName}</strong> did not submit their{' '}
                              {activeSlide.reviewType === 'self' ? 'self-review' : 'peer review'} before the
                              peer review phase closed.
                            </>
                          )}
                        </p>
                        {isPeerReviewing && activeSlide.reviewerId !== currentUserId && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon="bell"
                            className="calib-pending-remind-btn"
                            onClick={() =>
                              void handleRemindSingle(
                                selected.id,
                                activeSlide.reviewerId,
                                activeSlide.reviewType,
                              )
                            }
                          >
                            Remind
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="ws-band-editor" aria-label="Official Performance Report Editor">
          {isPeerReviewing ? (
            <div className="calib-peer-phase-gate">
              <div className="calib-peer-phase-copy">
                <span className="calib-phase-pill">
                  <Icon name="clock" size={13} />
                  Peer Reviewing Active
                </span>
                <h3 className="pr-card-title">Official Performance Report Editor</h3>
                <p className="pr-card-subtitle">
                  Members can still submit and edit reviews until{' '}
                  <strong>{formatCycleDeadline(cycle.deadline)}</strong>, when this cycle
                  automatically moves to Manager Reviewing. To begin finalizing official reports
                  now, finish the peer review phase early.
                </p>
              </div>
              <Button
                variant="primary"
                size="md"
                icon="unlock"
                iconSize={16}
                className="ws-commit-btn calib-finish-phase-btn"
                disabled={!onFinishPeerReview || isFinishingPeerReview}
                onClick={() => setConfirmFinishOpen(true)}
              >
                Finish Peer Review Phase
              </Button>
            </div>
          ) : (
            <>
              <div className="pr-card-header">
                <div>
                  <h3 className="pr-card-title">Official Performance Report Editor</h3>
                </div>
                {!isEditorLocked && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span className="ws-ai-btn-tooltip">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="wand"
                        className="ws-ai-btn-generate"
                        disabled={isAnyAiBusy}
                        aria-describedby="calib-ai-tip-generate"
                        onClick={() => void handleAiAction('generate')}
                      >
                        {isTargetAiBusy && aiBusy?.mode === 'generate'
                          ? 'Generating...'
                          : 'Generate new report'}
                      </Button>
                      <span id="calib-ai-tip-generate" role="tooltip" className="ws-ai-tooltip-bubble">
                        {isAnyAiBusy && !isTargetAiBusy
                          ? 'Another AI review request is currently running.'
                          : 'Synthesize task metrics, self-review, and peer evaluations into a new official report.'}
                      </span>
                    </span>
                    <span className="ws-ai-btn-tooltip">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="feather"
                        className="ws-ai-btn-polish"
                        disabled={isAnyAiBusy}
                        aria-describedby="calib-ai-tip-polish"
                        onClick={() => void handleAiAction('polish')}
                      >
                        {isTargetAiBusy && aiBusy?.mode === 'polish'
                          ? 'Polishing...'
                          : 'Polish my report'}
                      </Button>
                      <span id="calib-ai-tip-polish" role="tooltip" className="ws-ai-tooltip-bubble">
                        {isAnyAiBusy && !isTargetAiBusy
                          ? 'Another AI review request is currently running.'
                          : 'Refine and polish your current official report draft.'}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {isEditorLocked ? (
                <MarkdownPreview text={currentMarkdown} />
              ) : (
                <div className={`ws-editor-frame${activeGuardrail ? ' is-rejected' : ''}`}>
                  {activeGuardrail && (
                    <AiReviewGuardrail
                      key={activeGuardrail.nonce}
                      message={activeGuardrail.message}
                      busy={isAnyAiBusy}
                      onUseTaskEvidence={() => void handleAiAction('generate')}
                      onDismiss={() => clearTargetGuardrail(selected.id)}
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
                          aria-describedby="calib-tip-undo"
                          disabled={!canUndo || isTargetAiBusy}
                          onClick={handleUndo}
                        />
                        <span id="calib-tip-undo" role="tooltip" className="ws-ai-tooltip-bubble is-left">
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
                          aria-describedby="calib-tip-redo"
                          disabled={!canRedo || isTargetAiBusy}
                          onClick={handleRedo}
                        />
                        <span id="calib-tip-redo" role="tooltip" className="ws-ai-tooltip-bubble is-left">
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
                            ? `Drafting official report for ${selected.name}…`
                            : 'Polishing your official report…'
                        }
                        description={
                          aiBusy?.mode === 'generate'
                            ? 'Synthesizing task metrics, self-review, and peer evaluations.'
                            : 'Refining clarity and structure while keeping your original points.'
                        }
                      />
                    </div>
                  ) : editorMode === 'write' ? (
                    <textarea
                      className="report-textarea"
                      value={currentMarkdown}
                      onKeyDown={handleEditorKeyDown}
                      onChange={(e) => {
                        clearTargetGuardrail(selected.id);
                        updateDraftWithHistory(selected.id, e.target.value, currentMarkdown);
                      }}
                      placeholder="Write official manager performance evaluation..."
                    />
                  ) : editorMode === 'preview' ? (
                    <MarkdownPreview text={currentMarkdown} />
                  ) : (
                    <div className="editor-split-grid">
                      <textarea
                        className="report-textarea"
                        value={currentMarkdown}
                        onKeyDown={handleEditorKeyDown}
                        onChange={(e) => {
                          clearTargetGuardrail(selected.id);
                          updateDraftWithHistory(selected.id, e.target.value, currentMarkdown);
                        }}
                        placeholder="Write official manager performance evaluation..."
                      />
                      <MarkdownPreview text={currentMarkdown} />
                    </div>
                  )}
                </div>
              )}

              <div className="pr-card-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span className="ws-section-label">Official Rating:</span>
                  {isEditorLocked ? (
                    <Tag tone="green">
                      {currentRating} · {RATING_LABELS[currentRating]}
                    </Tag>
                  ) : (
                    [1, 2, 3, 4, 5].map((num) => (
                      <button
                        key={num}
                        type="button"
                        className={`weight-pill ${currentRating === num ? 'selected' : ''}`}
                        onClick={() => setRatings((prev) => ({ ...prev, [selected.id]: num }))}
                      >
                        {num} · {RATING_LABELS[num]}
                      </button>
                    ))
                  )}
                </div>
                {!isCompleted && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                    {selected.isCalibrated && !isEditingFinalized ? (
                      <Button
                        variant="ghost"
                        size="md"
                        icon="edit"
                        className="ws-commit-btn"
                        onClick={() =>
                          setEditingFinalized((prev) => ({ ...prev, [selected.id]: true }))
                        }
                      >
                        Edit Review
                      </Button>
                    ) : (
                      <>
                        {onSaveDraft && isManagerReviewing && !selected.isCalibrated && (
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
                        {isReportTooShort && (
                          <span className="ws-autosave-status" role="status">
                            {nonWhitespaceCount}/{MIN_REVIEW_NON_WHITESPACE_CHARS} non-space chars minimum
                          </span>
                        )}
                        {selected.isCalibrated && isEditingFinalized && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setDrafts((prev) => ({
                                ...prev,
                                [selected.id]: selected.managerReportMarkdown,
                              }));
                              setRatings((prev) => ({
                                ...prev,
                                [selected.id]: selected.finalRating ?? 4,
                              }));
                              setEditingFinalized((prev) => ({
                                ...prev,
                                [selected.id]: false,
                              }));
                            }}
                          >
                            Cancel
                          </Button>
                        )}
                        {missing > 0 && <span>Weights left to review: {missing}</span>}
                        <Button
                          variant="primary"
                          size="md"
                          icon="shieldCheck"
                          iconSize={16}
                          className="ws-commit-btn"
                          disabled={isReportTooShort || isFinalizing || missing > 0}
                          onClick={() => setConfirmFinalizeOpen(true)}
                        >
                          {selected.isCalibrated
                            ? `Update review for ${selected.name}`
                            : `Finalize review for ${selected.name}`}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {confirmFinalizeOpen && (
          <Dialog
            open
            onOpenChange={(next) => !next && !isFinalizing && setConfirmFinalizeOpen(false)}
          >
            <DialogContent className="pr-clay-dialog" style={{ maxWidth: 460 }}>
              <div className="pr-scope">
                <DialogHeader>
                  <DialogTitle style={{ fontSize: '1.08rem', fontWeight: 700 }}>
                    {selected.isCalibrated
                      ? `Update Review for ${selected.name}?`
                      : `Finalize Review for ${selected.name}?`}
                  </DialogTitle>
                  <DialogDescription
                    style={{
                      fontSize: '0.84rem',
                      color: 'var(--cd-text-body)',
                      marginTop: '0.35rem',
                    }}
                  >
                    Official rating:{' '}
                    <strong>
                      {currentRating} · {RATING_LABELS[currentRating]}
                    </strong>
                    .
                  </DialogDescription>
                </DialogHeader>
                <div className="calib-confirm-warning-box" role="alert">
                  <Icon name="alertTriangle" size={16} />
                  <span>
                    This will finalize and save the official performance review for{' '}
                    <strong>{selected.name}</strong>.
                  </span>
                </div>
                <DialogFooter className="pr-clay-dialog-footer">
                  <Button
                    variant="ghost"
                    disabled={isFinalizing}
                    onClick={() => setConfirmFinalizeOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    icon="shieldCheck"
                    iconSize={15}
                    className="ws-commit-btn"
                    disabled={isFinalizing || missing > 0}
                    onClick={async () => {
                      setIsFinalizing(true);
                      clearAutoSaveTimer();
                      try {
                        await onPublishReview(selected.id, currentRating, currentMarkdown);
                        setEditingFinalized((prev) => ({ ...prev, [selected.id]: false }));
                        setConfirmFinalizeOpen(false);
                      } finally {
                        setIsFinalizing(false);
                      }
                    }}
                  >
                    {isFinalizing ? 'Finalizing...' : 'Confirm'}
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        )}

        {confirmCompleteCycleOpen && (
          <Dialog
            open
            onOpenChange={(next) =>
              !next && !isCompletingCycle && setConfirmCompleteCycleOpen(false)
            }
          >
            <DialogContent className="pr-clay-dialog" style={{ maxWidth: 480 }}>
              <div className="pr-scope">
                <DialogHeader>
                  <DialogTitle style={{ fontSize: '1.08rem', fontWeight: 700 }}>
                    Finalize Review Cycle?
                  </DialogTitle>
                  <DialogDescription
                    style={{
                      fontSize: '0.84rem',
                      color: 'var(--cd-text-body)',
                      marginTop: '0.35rem',
                    }}
                  >
                    All <strong>{activeMembers.length}</strong> team reviewees have been reviewed
                    and rated.
                  </DialogDescription>
                </DialogHeader>
                <div className="calib-complete-summary-list">
                  {activeMembers.map((m) => {
                    const rating = m.finalRating ?? 4;
                    return (
                      <div key={m.id} className="calib-complete-summary-row">
                        <span className="calib-complete-summary-name">{m.name}</span>
                        <Tag tone="green">
                          {rating} · {RATING_LABELS[rating]}
                        </Tag>
                      </div>
                    );
                  })}
                </div>
                <div className="calib-confirm-warning-box" role="alert">
                  <Icon name="alertTriangle" size={16} />
                  <span>
                    Once finalized, <strong>{cycle.name}</strong> will be marked{' '}
                    <strong>Completed</strong>. All ratings and official reports will be
                    permanently locked and published.
                  </span>
                </div>
                <DialogFooter className="pr-clay-dialog-footer">
                  <Button
                    variant="ghost"
                    disabled={isCompletingCycle}
                    onClick={() => setConfirmCompleteCycleOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="green"
                    icon="shieldCheck"
                    iconSize={15}
                    className="ws-commit-btn"
                    disabled={isCompletingCycle}
                    onClick={async () => {
                      if (!onCompleteCycle) return;
                      await onCompleteCycle();
                      setConfirmCompleteCycleOpen(false);
                    }}
                  >
                    {isCompletingCycle ? 'Finalizing...' : 'Confirm'}
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        )}

        {confirmFinishOpen && (
          <Dialog open onOpenChange={(next) => !next && !isFinishingPeerReview && setConfirmFinishOpen(false)}>
            <DialogContent className="pr-clay-dialog" style={{ maxWidth: 480 }}>
              <div className="pr-scope">
                <DialogHeader>
                  <DialogTitle style={{ fontSize: '1.08rem', fontWeight: 700 }}>
                    Finish Peer Review Phase Early?
                  </DialogTitle>
                  <DialogDescription style={{ fontSize: '0.84rem', color: 'var(--cd-text-body)', marginTop: '0.35rem' }}>
                    The submission deadline (<strong>{formatCycleDeadline(cycle.deadline)}</strong>)
                    {' '}hasn&apos;t passed yet.
                  </DialogDescription>
                </DialogHeader>
                <div className="calib-confirm-warning-box" role="alert">
                  <Icon name="alertTriangle" size={16} />
                  <span>
                    Once moved to <strong>Manager Reviewing</strong>, members will no longer be able
                    to submit or edit their self or peer reviews.
                  </span>
                </div>
                <DialogFooter className="pr-clay-dialog-footer">
                  <Button
                    variant="ghost"
                    disabled={isFinishingPeerReview}
                    onClick={() => setConfirmFinishOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    icon="unlock"
                    iconSize={15}
                    className="ws-commit-btn"
                    disabled={isFinishingPeerReview}
                    onClick={async () => {
                      if (!onFinishPeerReview) return;
                      await onFinishPeerReview();
                      setConfirmFinishOpen(false);
                    }}
                  >
                    {isFinishingPeerReview ? 'Confirming...' : 'Confirm'}
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        )}

        {expandedReviewOpen && activeSlide && activeSlide.submitted && (
          <Dialog open onOpenChange={(next) => !next && setExpandedReviewOpen(false)}>
            <DialogContent className="pr-clay-dialog" style={{ maxWidth: 740 }}>
              <div className="pr-scope">
                <DialogHeader>
                  <DialogTitle style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', fontSize: '1.06rem', fontWeight: 700 }}>
                    <Avatar
                      member={resolveAvatarMember({
                        id: activeSlide.reviewerId,
                        name: activeSlide.reviewerName,
                      })}
                      size="sm"
                    />
                    <span>{activeSlide.reviewerName}</span>
                    <Tag tone={activeSlide.reviewType === 'self' ? 'klein' : 'ghost'}>
                      {activeSlide.typeLabel}
                    </Tag>
                  </DialogTitle>
                  <DialogDescription style={{ fontSize: '0.82rem', color: 'var(--cd-text-muted)', marginTop: '0.3rem' }}>
                    {activeSlide.submittedAt ? `Submitted ${formatCycleDeadline(activeSlide.submittedAt)} · ` : ''}
                    For {selected.name}
                  </DialogDescription>
                </DialogHeader>
                <div className="calib-expanded-review-body">
                  <MarkdownPreview text={activeSlide.markdown} />
                </div>
                <DialogFooter className="pr-clay-dialog-footer">
                  <Button variant="ghost" onClick={() => setExpandedReviewOpen(false)}>
                    Close
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import type { CycleTrackingSnapshot, FinalReportExportFormat, Member } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import {
  RATING_LABELS,
  RATING_TONES,
  calculateTaskPoints,
  formatCycleDeadline,
  formatCycleTimeSpan,
  sortFinalReports,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';
import { RevieweeMetricsHeader } from './RevieweeMetricsHeader';
import { TaskWeightReview } from './TaskWeightReview';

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

  useEffect(() => {
    if (!isManager) {
      setSelectedId(currentUserId);
      return;
    }
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedId)) {
      setSelectedId(activeMembers[0].id);
    }
  }, [isManager, currentUserId, activeMembers, selectedId]);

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
  const publishedPct =
    activeMembers.length > 0 ? Math.round((publishedCount / activeMembers.length) * 100) : 0;
  const ratingNum = targetMember.finalRating ?? 4;
  const ratingLabel = RATING_LABELS[ratingNum] ?? 'Exceeds Expectations';
  const ratingTone = RATING_TONES[ratingNum] ?? 'green';
  const calibratedPoints =
    targetMember.tasks.length > 0
      ? calculateTaskPoints(targetMember.tasks, 'managerWeight')
      : targetMember.defaultPoints;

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
              <div className="ws-meta-pill">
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
                <div className="ws-cycle-tracking-summary">
                  <span>
                    Published{' '}
                    <strong>
                      {publishedCount}/{activeMembers.length}
                    </strong>
                  </span>
                  <div
                    className="ws-cycle-progress-track"
                    title={`${publishedPct}% of team final reports published`}
                  >
                    <div
                      className="ws-cycle-progress-fill"
                      style={{ width: `${publishedPct}%` }}
                    />
                  </div>
                  <span className="ws-cycle-progress-pct">{publishedPct}%</span>
                </div>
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
                      <div className="calib-card-identity">
                        <Avatar member={resolveAvatarMember(member)} size="sm" />
                        <span className="ws-reviewee-card-name" title={member.name}>
                          {member.name}
                        </span>
                      </div>
                      <div className="calib-card-progress-line">
                        <span
                          className={`calib-card-meta-item ${member.isCalibrated ? 'is-done' : 'is-pending'}`}
                        >
                          {rate}/5
                        </span>
                        <span className="calib-card-meta-sep" aria-hidden="true">
                          ·
                        </span>
                        <span className="calib-card-meta-item">{pts} pts</span>
                        {!member.isCalibrated && (
                          <>
                            <span className="calib-card-meta-sep" aria-hidden="true">
                              ·
                            </span>
                            <span className="calib-card-meta-item is-pending">Draft</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="ws-band-context" aria-label="Final Evaluation Rating and Metrics">
          <RevieweeMetricsHeader
            member={resolveAvatarMember(targetMember)}
            completion={targetMember.stats.completion}
            onTime={targetMember.stats.onTime}
            points={calibratedPoints}
            pointsLabel="Calibrated Points"
          />

          <TaskWeightReview
            key={targetMember.id}
            tasks={targetMember.tasks}
            role="final"
            historical
            compareSelf={targetMember.role !== 'manager'}
          />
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

import { useEffect, useState } from 'react';
import { Button, Icon, Tag } from '@/components/ui';
import type { CycleTrackingSnapshot, FinalReportExportFormat } from '@/types';
import {
  RATING_LABELS,
  RATING_TONES,
  calculateTaskPoints,
  formatCycleDeadline,
  formatCycleTimeSpan,
  getInitials,
  sortFinalReports,
} from './logic';
import { MarkdownPreview } from './MarkdownPreview';

interface FinalReportProps {
  isManager: boolean;
  currentUserId: string;
  snapshot: CycleTrackingSnapshot;
  onReturn: () => void;
  onExport: (userId: string, format: FinalReportExportFormat) => Promise<void>;
}

export function FinalReport({
  isManager,
  currentUserId,
  snapshot,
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

  const targetMember = isManager
    ? (activeMembers.find((m) => m.id === selectedId) ?? activeMembers[0])
    : (reviewees.find((m) => m.id === currentUserId) ?? activeMembers[0]);

  if (!targetMember) {
    return (
      <div className="pr-scope">
        <div className="pr-page-header">
          <h1 className="pr-page-title">Final Performance Report</h1>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturn}>
            {isManager ? 'Return to tracking & calibration' : 'Return to cycle overview'}
          </Button>
        </div>
        <div className="pr-card">No finalized report data available for this cycle yet.</div>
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

  return (
    <div className="pr-scope">
      <div className="pr-page-header">
        <h1 className="pr-page-title">Final Performance Report</h1>
        <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onReturn}>
          {isManager ? 'Return to tracking & calibration' : 'Return to cycle overview'}
        </Button>
      </div>

      <div className="ws-sheet">
        <section className="ws-band-top" aria-label="Final Report Cycle Context">
          <div className="pr-card-header">
            <div>
              <h3 className="pr-card-title">{cycle.name}</h3>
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
            </div>
            <div className="ws-export-actions">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onExport(targetMember.id, 'pdf')}
              >
                Export PDF
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onExport(targetMember.id, 'docx')}
              >
                Export DOCX
              </Button>
              <Button
                variant="ghost"
                size="sm"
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
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div className="ws-avatar-dot">{getInitials(member.name)}</div>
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
              <div className="ws-avatar-dot lg">{getInitials(targetMember.name)}</div>
              <div>
                <h3 className="pr-card-title">{targetMember.name}</h3>
                <div className="ws-cycle-meta">
                  <span>Evaluated on {cycle.name}</span>
                </div>
              </div>
            </div>

            <div className="ws-rating-pill-box">
              <span className="ws-section-label">Official Final Rating</span>
              <div className="ws-rating-score">
                {ratingNum} <span style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>/ 5</span>
              </div>
              <Tag tone={ratingTone}>{ratingLabel}</Tag>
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
        </section>

        <section className="ws-band-editor" aria-label="Official Evaluation Report">
          <div className="pr-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <h3 className="pr-card-title">Official Performance Evaluation</h3>
              <Tag tone={targetMember.isCalibrated ? 'green' : 'ghost'}>
                {targetMember.isCalibrated ? 'Published' : 'Draft Preview'}
              </Tag>
            </div>
            <span className="pr-card-subtitle" style={{ marginTop: 0 }}>
              Manager&apos;s finalized cycle evaluation & qualitative feedback
            </span>
          </div>

          <div className="ws-report-card">
            <MarkdownPreview text={targetMember.managerReportMarkdown} framed={false} />
          </div>

          <div className="ws-signoff-row">
            <div>
              Evaluation cycle: <strong>{cycle.name}</strong>
            </div>
            <div>
              Cycle Period: <strong>{cycle.timeSpan}</strong>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

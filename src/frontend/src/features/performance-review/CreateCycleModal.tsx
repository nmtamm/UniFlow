import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DateTimePicker,
} from '@/components/ui';
import type { CreateCycleInput, CycleMetricKey, Member } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import { buildDefaultCycleDates, serializeCycleDeadline, validateCycleDeadline } from './logic';

interface CreateCycleModalProps {
  onClose: () => void;
  members: Member[];
  managerId?: string | number;
  isSubmitting: boolean;
  onLaunch: (input: CreateCycleInput) => Promise<void>;
}

const DEFAULT_CYCLE_NAME = 'Performance Review Cycle';

const METRIC_OPTIONS: Array<{ key: CycleMetricKey; label: string }> = [
  { key: 'completion_rate', label: 'Task Completion Rate' },
  { key: 'on_time_rate', label: 'On-Time Delivery Rate' },
  { key: 'calibrated_points', label: 'Calibrated Task Points' },
];

export function CreateCycleModal({
  onClose,
  members,
  managerId,
  isSubmitting,
  onLaunch,
}: CreateCycleModalProps) {
  const [name, setName] = useState(DEFAULT_CYCLE_NAME);
  const [dates, setDates] = useState(buildDefaultCycleDates);
  const deadline = serializeCycleDeadline(dates.deadline);
  const [metrics, setMetrics] = useState<CycleMetricKey[]>([
    'completion_rate',
    'on_time_rate',
    'calibrated_points',
  ]);
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [peerMap, setPeerMap] = useState<Record<string, string[]>>({});
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [deadlineError, setDeadlineError] = useState<string | null>(null);
  const [isDeadlineShaking, setIsDeadlineShaking] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const triggerDeadlineShake = (message: string) => {
    setDeadlineError(message);
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setIsDeadlineShaking(true);
    shakeTimerRef.current = window.setTimeout(() => {
      setIsDeadlineShaking(false);
      shakeTimerRef.current = null;
    }, 550);
  };

  const handleDeadlineChange = (nextDeadline: string) => {
    const err = validateCycleDeadline(nextDeadline, dates.endDate);
    if (err) {
      setDates((prev) => ({ ...prev, deadline: '' }));
      triggerDeadlineShake(err);
      return;
    }
    setDeadlineError(null);
    setIsDeadlineShaking(false);
    setDates((prev) => ({ ...prev, deadline: nextDeadline }));
  };

  const blockingDeadlineError = validateCycleDeadline(dates.deadline, dates.endDate);
  const activeDeadlineError = deadlineError ?? blockingDeadlineError;

  const toggleMetric = (key: CycleMetricKey) => {
    setMetrics((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const togglePeer = (revieweeId: string, peerId: string) => {
    setPeerMap((prev) => {
      const current = prev[revieweeId] ?? [];
      const next = current.includes(peerId)
        ? current.filter((id) => id !== peerId)
        : [...current, peerId];
      return { ...prev, [revieweeId]: next };
    });
  };

  const toggleSelectAllPeers = (revieweeId: string, availablePeers: Member[]) => {
    setPeerMap((prev) => {
      const current = prev[revieweeId] ?? [];
      const allSelected =
        availablePeers.length > 0 &&
        availablePeers.every((p) => current.includes(String(p.id)));
      return {
        ...prev,
        [revieweeId]: allSelected ? [] : availablePeers.map((p) => String(p.id)),
      };
    });
  };

  const includedCount = members.filter((m) => !excludedIds[String(m.id)]).length;
  const hasAssignees = includedCount > 0;

  const handleSubmit = async () => {
    if (!hasAssignees || blockingDeadlineError) return;
    await onLaunch({
      name: name.trim() || DEFAULT_CYCLE_NAME,
      ...dates,
      deadline,
      metrics,
      assignments: members.map((m) => ({
        revieweeId: String(m.id),
        peerIds: (peerMap[String(m.id)] ?? []).filter(
          (pid) => managerId === undefined || pid !== String(managerId),
        ),
        excluded: Boolean(excludedIds[String(m.id)]),
      })),
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        style={{ maxWidth: 780, maxHeight: '92vh', overflowY: 'auto' }}
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-dtp-open]')) e.preventDefault();
        }}
      >
        <div className="pr-scope create-cycle-modal" onClick={() => setOpenDropdownId(null)}>
          <DialogHeader style={{ paddingBottom: '0.75rem', borderBottom: '1px solid var(--border)' }}>
            <DialogTitle style={{ fontSize: '1.15rem', fontWeight: 700 }}>Create Review Cycle</DialogTitle>
            <DialogDescription style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '0.2rem' }}>
              Define evaluation period, performance metrics, and peer reviewer assignments.
            </DialogDescription>
          </DialogHeader>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '1rem' }}>
            {/* Cycle Name */}
            <div className="form-group">
              <label className="form-label" htmlFor="cycle-name-input">
                Cycle Name
              </label>
              <input
                id="cycle-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.88rem',
                  color: 'var(--ink)',
                  background: 'var(--clay-card, #ffffff)',
                }}
              />
            </div>

            {/* 1. Time Span */}
            <div className="form-group">
              <label className="form-label">1. Time Span</label>
              <div className="input-row" style={{ marginTop: '0.4rem' }}>
                <div>
                  <label
                    htmlFor="cycle-start-date"
                    style={{ fontSize: '0.75rem', color: 'var(--muted)' }}
                  >
                    Start Date
                  </label>
                  <DateTimePicker id="cycle-start-date" mode="date" value={dates.startDate} onChange={(startDate) => setDates({ ...dates, startDate })} />
                </div>
                <div>
                  <label
                    htmlFor="cycle-end-date"
                    style={{ fontSize: '0.75rem', color: 'var(--muted)' }}
                  >
                    End Date
                  </label>
                  <DateTimePicker
                    id="cycle-end-date"
                    mode="date"
                    value={dates.endDate}
                    onChange={(endDate) => {
                      setDates((prev) => ({ ...prev, endDate }));
                      if (!validateCycleDeadline(dates.deadline, endDate)) {
                        setDeadlineError(null);
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Submission Deadline */}
            <div className="form-group">
              <label className="form-label" htmlFor="cycle-deadline">
                2. Submission Deadline
              </label>
              <DateTimePicker
                id="cycle-deadline"
                mode="datetime"
                value={dates.deadline}
                placeholder="-- --, ----, --:--"
                shaking={isDeadlineShaking}
                onChange={handleDeadlineChange}
              />
              {activeDeadlineError && (
                <p className="cycle-deadline-error" role="alert">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v4" />
                    <path d="M12 16h.01" />
                  </svg>
                  <span>{activeDeadlineError}</span>
                </p>
              )}
            </div>

            {/* 3. METRICS */}
            <div className="form-group">
              <label className="form-label">3. METRICS</label>
              <div className="metric-toggle-group">
                {METRIC_OPTIONS.map((opt) => {
                  const active = metrics.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      className={`metric-toggle-btn ${active ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMetric(opt.key);
                      }}
                    >
                      <span className="metric-check-icon">{active ? '✓' : ''}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. REVIEWEES & REVIEWERS */}
            <div className="form-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <label className="form-label">4. REVIEWEES & REVIEWERS</label>
                {members.length > 0 && (
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: hasAssignees ? 'var(--muted)' : 'var(--red)' }}>
                    {includedCount} / {members.length} included
                  </span>
                )}
              </div>
              {members.length === 0 ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--muted)', margin: 0 }}>
                  Project members will appear here once loaded from the backend.
                </p>
              ) : (
                <div
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    overflow: 'visible',
                  }}
                >
                  <table className="pr-table" style={{ fontSize: '0.82rem', overflow: 'visible' }}>
                    <thead>
                      <tr>
                        <th style={{ width: 220 }}>REVIEWEES</th>
                        <th>REVIEWERS</th>
                        <th style={{ width: 90, textAlign: 'center' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((m) => {
                        const mid = String(m.id);
                        const isExcluded = Boolean(excludedIds[mid]);
                        const availablePeers = members.filter(
                          (p) =>
                            p.id !== m.id &&
                            (managerId === undefined || String(p.id) !== String(managerId)),
                        );
                        const selectedPeers = peerMap[mid] ?? [];
                        const isOpen = openDropdownId === mid;
                        const isAllPeersSelected =
                          availablePeers.length > 0 &&
                          availablePeers.every((p) => selectedPeers.includes(String(p.id)));

                        let peerSummary =
                          availablePeers.length === 0
                            ? 'No peer reviewers available'
                            : 'Select reviewers...';
                        if (selectedPeers.length > 0) {
                          const names = availablePeers
                            .filter((p) => selectedPeers.includes(String(p.id)))
                            .map((p) => p.name.split(' ').slice(-1)[0]);
                          peerSummary = `${selectedPeers.length} selected: ${names.join(', ')}`;
                        }

                        const color = avatarColorFor(m.name);
                        const initials = initialsFor(m.name);

                        // Low tasks notice for demonstration if member has very few tasks
                        const hasLowTasks = (m as any).tasksCount !== undefined && (m as any).tasksCount <= 2;

                        return (
                          <tr key={mid} className={isExcluded ? 'row-excluded' : ''}>
                            <td>
                              <div className="member-avatar-chip">
                                <span className="avatar-circle" style={{ background: color }}>
                                  {initials}
                                </span>
                                <span
                                  style={{
                                    fontWeight: 600,
                                    fontSize: '0.85rem',
                                    textDecoration: isExcluded ? 'line-through' : 'none',
                                    color: isExcluded ? 'var(--muted)' : 'var(--ink)',
                                  }}
                                >
                                  {m.name}
                                </span>
                                {hasLowTasks && (
                                  <span
                                    className="info-tooltip-trigger amber"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    i
                                    <span className="info-tooltip-content">
                                      Notice: Member has minimal task count in this period. Performance synthesis will be qualitative-only.
                                    </span>
                                  </span>
                                )}
                                {isExcluded && (
                                  <span
                                    style={{
                                      fontSize: '0.65rem',
                                      padding: '0.1rem 0.35rem',
                                      background: 'var(--border)',
                                      borderRadius: 'var(--radius-sm)',
                                      color: 'var(--muted)',
                                      marginLeft: '0.25rem',
                                    }}
                                  >
                                    Excluded
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="reviewer-select-wrap">
                                <button
                                  type="button"
                                  disabled={isExcluded || availablePeers.length === 0}
                                  className="reviewer-select-trigger"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenDropdownId(isOpen ? null : mid);
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {peerSummary}
                                  </span>
                                  <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.5"
                                  >
                                    <path d="m6 9 6 6 6-6" />
                                  </svg>
                                </button>
                                {isOpen && !isExcluded && (
                                  <div className="reviewer-popover" onClick={(e) => e.stopPropagation()}>
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        paddingBottom: '0.35rem',
                                        marginBottom: '0.35rem',
                                        borderBottom: '1px solid var(--border)',
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          color: 'var(--muted)',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.03em',
                                        }}
                                      >
                                        Assign Peers ({availablePeers.length} available)
                                      </span>
                                      <label
                                        className="reviewer-option-label"
                                        style={{
                                          padding: 0,
                                          margin: 0,
                                          fontSize: '0.75rem',
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.35rem',
                                        }}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={isAllPeersSelected}
                                          onChange={() => toggleSelectAllPeers(mid, availablePeers)}
                                        />
                                        <span>Select all</span>
                                      </label>
                                    </div>
                                    <div
                                      style={{
                                        maxHeight: '180px',
                                        overflowY: 'auto',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.2rem',
                                      }}
                                    >
                                      {availablePeers.map((p) => {
                                        const pid = String(p.id);
                                        const checked = selectedPeers.includes(pid);
                                        return (
                                          <label key={pid} className="reviewer-option-label">
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() => togglePeer(mid, pid)}
                                            />
                                            <span>{p.name}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenDropdownId(null);
                                  setExcludedIds((prev) => ({ ...prev, [mid]: !prev[mid] }));
                                }}
                              >
                                {isExcluded ? 'Include' : 'Exclude'}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!hasAssignees && (
                <div className="cycle-empty-alert" role="alert">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v4" />
                    <path d="M12 16h.01" />
                  </svg>
                  <span>A cycle cannot be empty. Include at least one reviewee to launch.</span>
                </div>
              )}
            </div>
          </div>

          <DialogFooter style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="launch-cycle-btn"
              disabled={isSubmitting || !deadline || !hasAssignees || Boolean(blockingDeadlineError)}
              onClick={() => void handleSubmit()}
            >
              Launch Review Cycle
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

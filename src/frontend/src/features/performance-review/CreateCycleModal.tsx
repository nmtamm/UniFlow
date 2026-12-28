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
  DateTimePicker,
  Icon,
} from '@/components/ui';
import type { CreateCycleInput, CycleMetricKey, Member, Task } from '@/types';
import {
  LOW_TASK_COUNT_THRESHOLD,
  buildDefaultCycleDates,
  countMemberTasksInPeriod,
  serializeCycleDeadline,
  validateCycleDeadline,
  validateCreateCycle,
} from './logic';

interface CreateCycleModalProps {
  onClose: () => void;
  members: Member[];
  tasks?: Task[];
  managerId?: string | number;
  isSubmitting: boolean;
  onLaunch: (input: CreateCycleInput) => Promise<void>;
}

const METRIC_OPTIONS: Array<{ key: CycleMetricKey; label: string }> = [
  { key: 'completion_rate', label: 'Task Completion Rate' },
  { key: 'on_time_rate', label: 'On-Time Delivery Rate' },
  { key: 'calibrated_points', label: 'Calibrated Task Points' },
];

export function CreateCycleModal({
  onClose,
  members,
  tasks,
  managerId,
  isSubmitting,
  onLaunch,
}: CreateCycleModalProps) {
  const [name, setName] = useState('');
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
  const [dropdownPlacement, setDropdownPlacement] = useState<{
    placement: 'bottom' | 'top';
    maxListHeight: number;
  }>({ placement: 'bottom', maxListHeight: 180 });
  const bodyRef = useRef<HTMLDivElement | null>(null);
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

  const isProjectManager = (member: Member) =>
    member.role?.trim().toLowerCase() === 'manager' ||
    (managerId !== undefined && String(member.id) === String(managerId));

  const managerMemberIds = new Set(
    members.filter(isProjectManager).map((m) => String(m.id)),
  );
  if (managerId !== undefined) managerMemberIds.add(String(managerId));

  const includedCount = members.filter((m) => !excludedIds[String(m.id)]).length;
  const hasAssignees = includedCount > 0;
  const memberTaskCounts = new Map<string, number | undefined>();
  const lowTaskMembers: Member[] = [];
  for (const m of members) {
    const count =
      m.tasksCount !== undefined
        ? m.tasksCount
        : tasks !== undefined
          ? countMemberTasksInPeriod(tasks, m.id, dates.startDate, dates.endDate)
          : undefined;
    memberTaskCounts.set(String(m.id), count);
    if (count !== undefined && count <= LOW_TASK_COUNT_THRESHOLD) {
      lowTaskMembers.push(m);
    }
  }
  const showGroupedLowTaskNote = lowTaskMembers.length > 1;
  const trimmedName = name.trim();
  const validationError = validateCreateCycle({ name, ...dates, metrics, includedCount });
  const canLaunch = !isSubmitting && !validationError;

  const handleSubmit = async () => {
    if (!canLaunch || validateCreateCycle({ name, ...dates, metrics, includedCount })) return;
    await onLaunch({
      name: trimmedName,
      ...dates,
      deadline,
      metrics,
      assignments: members.map((m) => ({
        revieweeId: String(m.id),
        peerIds: (peerMap[String(m.id)] ?? []).filter((pid) => !managerMemberIds.has(pid)),
        excluded: Boolean(excludedIds[String(m.id)]),
      })),
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="pr-clay-dialog create-cycle-dialog"
        style={{ maxWidth: 780, maxHeight: '92vh', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-dtp-open]')) e.preventDefault();
        }}
      >
        <div className="pr-scope create-cycle-modal" onClick={() => setOpenDropdownId(null)}>
          <DialogHeader className="create-cycle-header">
            <DialogTitle style={{ fontSize: '1.15rem', fontWeight: 700 }}>Create Review Cycle</DialogTitle>
            <DialogDescription style={{ fontSize: '0.8rem', color: 'var(--cd-text-body)', marginTop: '0.2rem' }}>
              Define evaluation period, performance metrics, and peer reviewer assignments.
            </DialogDescription>
          </DialogHeader>

          <div className="create-cycle-body" ref={bodyRef}>
            {/* Cycle Name */}
            <div className="form-group">
              <label className="form-label" htmlFor="cycle-name-input">
                Cycle Name <span className="cycle-required" aria-hidden="true" />
              </label>
              <input
                id="cycle-name-input"
                type="text"
                required
                maxLength={255}
                className="pr-clay-input"
                placeholder="e.g. Q4 2026 Performance Review"
                value={name}
                onChange={(e) => setName(e.target.value)}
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
                    Start Date <span className="cycle-required" aria-hidden="true" />
                  </label>
                  <DateTimePicker boundaryRef={bodyRef} id="cycle-start-date" mode="date" value={dates.startDate} onChange={(startDate) => setDates({ ...dates, startDate })} />
                </div>
                <div>
                  <label
                    htmlFor="cycle-end-date"
                    style={{ fontSize: '0.75rem', color: 'var(--muted)' }}
                  >
                    End Date <span className="cycle-required" aria-hidden="true" />
                  </label>
                  <DateTimePicker
                    boundaryRef={bodyRef}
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
                2. Submission Deadline <span className="cycle-required" aria-hidden="true" />
              </label>
              <DateTimePicker
                boundaryRef={bodyRef}
                id="cycle-deadline"
                mode="datetime"
                value={dates.deadline}
                placeholder="-- --, ----, --:--"
                shaking={isDeadlineShaking}
                onChange={handleDeadlineChange}
              />
              {activeDeadlineError && (
                <p className="cycle-deadline-error" role="alert">
                  <Icon name="alert" size={14} />
                  <span>{activeDeadlineError}</span>
                </p>
              )}
            </div>

            {/* 3. Metrics */}
            <div className="form-group">
              <label className="form-label">3. Metrics <span className="cycle-required" aria-hidden="true" /></label>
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
                      <span className="metric-check-icon">
                        {active ? <Icon name="check" size={11} strokeWidth={2.75} /> : null}
                      </span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Reviewees & Reviewers */}
            <div className="form-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <label className="form-label">4. Reviewees &amp; Reviewers <span className="cycle-required" aria-hidden="true" /></label>
                {members.length > 0 && (
                  <span style={{ fontSize: '0.75rem', fontWeight: 600, color: hasAssignees ? 'var(--cd-text-body)' : 'var(--cd-danger-ink)' }}>
                    {includedCount} / {members.length} included
                  </span>
                )}
              </div>
              {showGroupedLowTaskNote && (
                <div className="cycle-low-task-note" role="note">
                  <Icon name="info" size={14} />
                  <span>
                    {lowTaskMembers.length === members.length
                      ? `All ${lowTaskMembers.length} members have minimal task count in this period. Performance synthesis will be qualitative-only.`
                      : `${lowTaskMembers.length} of ${members.length} members (${lowTaskMembers.map((m) => m.name).join(', ')}) have minimal task count in this period. Their synthesis will be qualitative-only.`}
                  </span>
                </div>
              )}
              {members.length === 0 ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--cd-text-muted)', margin: 0 }}>
                  Project members will appear here once loaded from the backend.
                </p>
              ) : (
                <div className="create-cycle-table-tray">
                  <table className="create-cycle-table" style={{ fontSize: '0.82rem', overflow: 'visible' }}>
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
                          (p) => p.id !== m.id && !isProjectManager(p),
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

                        const memberTasksCount = memberTaskCounts.get(mid);
                        const hasLowTasks =
                          memberTasksCount !== undefined && memberTasksCount <= LOW_TASK_COUNT_THRESHOLD;

                        return (
                          <tr key={mid} className={isExcluded ? 'row-excluded' : ''}>
                            <td>
                              <div className="member-avatar-chip">
                                <Avatar member={m} size="md" />
                                <span
                                  style={{
                                    fontWeight: 600,
                                    fontSize: '0.85rem',
                                    textDecoration: isExcluded ? 'line-through' : 'none',
                                    color: isExcluded ? 'var(--cd-text-muted)' : 'var(--cd-text-main)',
                                  }}
                                >
                                  {m.name}
                                </span>
                                {isExcluded && (
                                  <span className="cycle-excluded-pill">
                                    Excluded
                                  </span>
                                )}
                                {!showGroupedLowTaskNote && hasLowTasks && (
                                  <span
                                    className="info-tooltip-trigger amber"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <Icon name="info" size={12} />
                                    <span className="info-tooltip-content">
                                      Notice: Member has minimal task count ({memberTasksCount}{' '}
                                      {memberTasksCount === 1 ? 'task' : 'tasks'}) in this period. Performance synthesis will be qualitative-only.
                                    </span>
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
                                    if (isOpen) {
                                      setOpenDropdownId(null);
                                      return;
                                    }
                                    const triggerRect = e.currentTarget.getBoundingClientRect();
                                    const containerRect = bodyRef.current?.getBoundingClientRect();
                                    const spaceBelow =
                                      (containerRect ? containerRect.bottom : window.innerHeight) -
                                      triggerRect.bottom -
                                      12;
                                    const spaceAbove =
                                      triggerRect.top - (containerRect ? containerRect.top : 0) - 12;
                                    const estimatedHeight =
                                      58 + Math.min(availablePeers.length, 5) * 34;
                                    const openUp =
                                      spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
                                    const availableSpace = openUp ? spaceAbove : spaceBelow;
                                    setDropdownPlacement({
                                      placement: openUp ? 'top' : 'bottom',
                                      maxListHeight: Math.max(
                                        96,
                                        Math.min(180, availableSpace - 58),
                                      ),
                                    });
                                    setOpenDropdownId(mid);
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {peerSummary}
                                  </span>
                                  <Icon name="chevronDown" size={14} />
                                </button>
                                {isOpen && !isExcluded && (
                                  <div
                                    className={`reviewer-popover${dropdownPlacement.placement === 'top' ? ' is-top' : ''}`}
                                    data-placement={dropdownPlacement.placement}
                                    onClick={(e) => e.stopPropagation()}
                                  >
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
                                          className="pr-clay-checkbox"
                                          checked={isAllPeersSelected}
                                          onChange={() => toggleSelectAllPeers(mid, availablePeers)}
                                        />
                                        <span>Select all</span>
                                      </label>
                                    </div>
                                    <div
                                      style={{
                                        maxHeight: `${dropdownPlacement.maxListHeight}px`,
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
                                              className="pr-clay-checkbox"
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
                                disabled={isProjectManager(m)}
                                className={isExcluded ? 'cycle-include-btn' : 'cycle-exclude-btn'}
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

          <DialogFooter className="create-cycle-footer">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <span className="cycle-launch-wrap" tabIndex={validationError && !isSubmitting ? 0 : undefined} role={validationError && !isSubmitting ? 'group' : undefined} aria-label={validationError && !isSubmitting ? 'Launch Review Cycle' : undefined} aria-describedby={validationError && !isSubmitting ? 'cycle-launch-error' : undefined} onPointerDown={(event) => { if (validationError && !isSubmitting) { event.preventDefault(); event.currentTarget.focus(); } }}>
              <Button variant="primary" className="launch-cycle-btn ws-commit-btn" disabled={!canLaunch} onClick={() => void handleSubmit()}>
                {isSubmitting ? 'Launching…' : 'Launch Review Cycle'}
              </Button>
              {validationError && !isSubmitting && <span id="cycle-launch-error" role="tooltip" className="cycle-launch-hint">{validationError}</span>}
            </span>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

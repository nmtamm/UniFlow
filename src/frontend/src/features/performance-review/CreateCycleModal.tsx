import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import type {
  CreateCycleInput,
  CycleMetricKey,
  Member,
  ReviewCyclePreset,
} from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import { buildCyclePresetDates, computeDeadlineFromEndDate } from './logic';

interface CreateCycleModalProps {
  open: boolean;
  onClose: () => void;
  members: Member[];
  isSubmitting: boolean;
  onLaunch: (input: CreateCycleInput) => Promise<void>;
}

const PRESET_OPTIONS: Array<{ key: ReviewCyclePreset; label: string }> = [
  { key: 'custom', label: 'Custom Range' },
  { key: 'q1', label: 'Q1' },
  { key: 'q2', label: 'Q2' },
  { key: 'q3', label: 'Q3' },
  { key: 'q4', label: 'Q4' },
  { key: 'h1', label: 'H1' },
  { key: 'h2', label: 'H2' },
  { key: 'year', label: 'Full Year' },
];

const METRIC_OPTIONS: Array<{ key: CycleMetricKey; label: string }> = [
  { key: 'completion_rate', label: 'Task Completion Rate' },
  { key: 'on_time_rate', label: 'On-Time Delivery Rate' },
  { key: 'calibrated_points', label: 'Calibrated Task Points' },
];

export function CreateCycleModal({
  open,
  onClose,
  members,
  isSubmitting,
  onLaunch,
}: CreateCycleModalProps) {
  const initial = buildCyclePresetDates('q3', '2026-07-01', '2026-09-30', 2026);
  const [name, setName] = useState('Q3 2026 Performance Review');
  const [preset, setPreset] = useState<ReviewCyclePreset>('q3');
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [deadline, setDeadline] = useState(initial.deadline);
  const [metrics, setMetrics] = useState<CycleMetricKey[]>([
    'completion_rate',
    'on_time_rate',
    'calibrated_points',
  ]);
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [peerMap, setPeerMap] = useState<Record<string, string[]>>({});
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);

  const applyPreset = (next: ReviewCyclePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const dates = buildCyclePresetDates(next, startDate, endDate);
      setStartDate(dates.startDate);
      setEndDate(dates.endDate);
      setDeadline(dates.deadline);
    }
  };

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

  const handleSubmit = async () => {
    await onLaunch({
      name: name.trim() || 'Performance Review Cycle',
      preset,
      startDate,
      endDate,
      deadline,
      metrics,
      assignments: members.map((m) => ({
        revieweeId: String(m.id),
        peerIds: peerMap[String(m.id)] ?? [],
        excluded: Boolean(excludedIds[String(m.id)]),
      })),
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent style={{ maxWidth: 780, maxHeight: '92vh', overflowY: 'auto' }}>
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
              <div className="segmented-control">
                {PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`seg-btn ${preset === opt.key ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      applyPreset(opt.key);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="input-row" style={{ marginTop: '0.4rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Start Date:</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setDeadline(computeDeadlineFromEndDate(endDate));
                    }}
                    style={{
                      width: '100%',
                      marginTop: '0.25rem',
                      padding: '0.45rem 0.65rem',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.82rem',
                      color: 'var(--ink)',
                      background: 'var(--clay-card, #ffffff)',
                    }}
                  />
                </div>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>End Date:</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setDeadline(computeDeadlineFromEndDate(e.target.value));
                    }}
                    style={{
                      width: '100%',
                      marginTop: '0.25rem',
                      padding: '0.45rem 0.65rem',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.82rem',
                      color: 'var(--ink)',
                      background: 'var(--clay-card, #ffffff)',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Submission Deadline */}
            <div className="form-group">
              <label className="form-label">2. Submission Deadline</label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.45rem 0.65rem',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.82rem',
                  color: 'var(--ink)',
                  background: 'var(--clay-card, #ffffff)',
                }}
              />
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
              <label className="form-label">4. REVIEWEES & REVIEWERS</label>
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
                        const availablePeers = members.filter((p) => p.id !== m.id);
                        const selectedPeers = peerMap[mid] ?? [];
                        const isOpen = openDropdownId === mid;
                        const isAllPeersSelected =
                          availablePeers.length > 0 &&
                          availablePeers.every((p) => selectedPeers.includes(String(p.id)));

                        let peerSummary = 'Select reviewers...';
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
                                  disabled={isExcluded}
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
            </div>
          </div>

          <DialogFooter style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={isSubmitting} onClick={() => void handleSubmit()}>
              Launch Review Cycle
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

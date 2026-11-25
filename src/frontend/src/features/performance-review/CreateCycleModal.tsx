import { useState } from 'react';
import {
  Button,
  DateInput,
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
import { buildCyclePresetDates, computeDeadlineFromEndDate } from './logic';

interface CreateCycleModalProps {
  open: boolean;
  onClose: () => void;
  members: Member[];
  isSubmitting: boolean;
  onLaunch: (input: CreateCycleInput) => Promise<void>;
}

const PRESET_OPTIONS: Array<{ key: ReviewCyclePreset; label: string }> = [
  { key: 'custom', label: 'Custom' },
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

  const applyPreset = (next: ReviewCyclePreset) => {
    setPreset(next);
    const dates = buildCyclePresetDates(next, startDate, endDate);
    setStartDate(dates.startDate);
    setEndDate(dates.endDate);
    setDeadline(dates.deadline);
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
      <DialogContent style={{ maxWidth: 680 }}>
        <DialogHeader>
          <DialogTitle>Create Review Cycle</DialogTitle>
          <DialogDescription>
            Define evaluation period, performance metrics, and peer reviewer assignments.
          </DialogDescription>
        </DialogHeader>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem' }}>
          <div>
            <label className="ws-section-label" htmlFor="cycle-name-input">
              Cycle Name
            </label>
            <input
              id="cycle-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: '100%',
                marginTop: '0.35rem',
                padding: '0.5rem 0.75rem',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
              }}
            />
          </div>

          <div>
            <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
              1. Time Span
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`weight-pill ${preset === opt.key ? 'selected' : ''}`}
                  onClick={() => applyPreset(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Start Date</span>
                <DateInput label="Start Date" value={startDate} onChange={setStartDate} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>End Date</span>
                <DateInput
                  label="End Date"
                  value={endDate}
                  onChange={(val) => {
                    setEndDate(val);
                    setDeadline(computeDeadlineFromEndDate(val));
                  }}
                />
              </div>
            </div>
          </div>

          <div>
            <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
              2. Submission Deadline
            </div>
            <DateInput label="Submission Deadline" value={deadline} onChange={setDeadline} />
          </div>

          <div>
            <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
              3. Metrics
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {METRIC_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`weight-pill ${metrics.includes(opt.key) ? 'selected' : ''}`}
                  onClick={() => toggleMetric(opt.key)}
                >
                  {metrics.includes(opt.key) ? '✓ ' : ''}
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="ws-section-label" style={{ marginBottom: '0.35rem' }}>
              4. Reviewees & Reviewers
            </div>
            {members.length === 0 ? (
              <p style={{ fontSize: '0.82rem', color: 'var(--muted)', margin: 0 }}>
                Project members will appear here once loaded from the backend.
              </p>
            ) : (
              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                <table className="pr-table">
                  <thead>
                    <tr>
                      <th>Reviewee</th>
                      <th>Peers</th>
                      <th style={{ textAlign: 'center' }}>Include</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => {
                      const mid = String(m.id);
                      const isExcluded = Boolean(excludedIds[mid]);
                      const availablePeers = members.filter((p) => p.id !== m.id);
                      const selectedPeers = peerMap[mid] ?? [];
                      return (
                        <tr key={mid} style={{ opacity: isExcluded ? 0.55 : 1 }}>
                          <td>
                            <strong>{m.name}</strong>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                              {availablePeers.map((p) => {
                                const pid = String(p.id);
                                return (
                                  <button
                                    key={pid}
                                    type="button"
                                    disabled={isExcluded}
                                    className={`weight-pill ${selectedPeers.includes(pid) ? 'selected' : ''}`}
                                    onClick={() => togglePeer(mid, pid)}
                                  >
                                    {p.name}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setExcludedIds((prev) => ({ ...prev, [mid]: !prev[mid] }))
                              }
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

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={isSubmitting} onClick={() => void handleSubmit()}>
            Launch Cycle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

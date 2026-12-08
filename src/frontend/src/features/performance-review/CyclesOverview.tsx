import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Icon,
  Tag,
} from '@/components/ui';
import type { ReviewCycle } from '@/types';
import {
  cycleStageFor,
  formatCycleDeadline,
  formatCycleTimeSpan,
  groupCyclesByStage,
  stageSummaries,
  type CycleStageKey,
} from './logic';

interface CyclesOverviewProps {
  isManager: boolean;
  cycles: ReviewCycle[];
  isLoading: boolean;
  errorMessage: string | null;
  onCreateCycle: () => void;
  onOpenWorkspace: (cycleId: string) => void;
  onOpenTracking: (cycleId: string) => void;
  onOpenFinalReport: (cycleId: string) => void;
  onOpenResolveDeadline: (cycleId: string) => void;
  onDeleteCycle?: (cycleId: string) => Promise<unknown> | void;
  isDeletingCycle?: boolean;
}

const STAGE_NOTE: Record<CycleStageKey, { manager?: string; member?: string }> = {
  needs_action: { member: 'Your reviews are pending' },
  peer_in_progress: { manager: 'Waiting on reviewers' },
  ready_for_manager: { manager: 'All reviews submitted' },
  waiting_others: { member: 'All your reviews are submitted' },
  manager_reviewing: { manager: 'Calibration in progress', member: 'Locked for calibration' },
  completed: { manager: 'Final reports published', member: 'Final report available' },
};

export function CyclesOverview({
  isManager,
  cycles,
  isLoading,
  errorMessage,
  onOpenWorkspace,
  onOpenTracking,
  onOpenFinalReport,
  onOpenResolveDeadline,
  onDeleteCycle,
  isDeletingCycle = false,
}: CyclesOverviewProps) {
  const [stageFilter, setStageFilter] = useState<CycleStageKey | 'all'>('all');
  const [pendingDelete, setPendingDelete] = useState<ReviewCycle | null>(null);
  const allGroups = groupCyclesByStage(cycles, isManager);
  const summaries = stageSummaries(cycles, isManager);
  const activeFilter = summaries.some((item) => item.key === stageFilter) ? stageFilter : 'all';
  const groups =
    activeFilter === 'all' ? allGroups : allGroups.filter((group) => group.key === activeFilter);
  const activeSummary = summaries.find((item) => item.key === activeFilter);

  const renderActions = (cycle: ReviewCycle) => {
    const stage = cycleStageFor(cycle, isManager);
    if (isManager) {
      if (stage === 'peer_in_progress' || stage === 'ready_for_manager') {
        return (
          <Button variant="primary" size="sm" onClick={() => onOpenTracking(cycle.id)}>
            Track
          </Button>
        );
      }
      if (stage === 'manager_reviewing') {
        return (
          <>
            <Button variant="primary" size="sm" onClick={() => onOpenTracking(cycle.id)}>
              Review
            </Button>
            {cycle.hasPending && (
              <Button variant="ghost" size="sm" onClick={() => onOpenResolveDeadline(cycle.id)}>
                Resolve deadline
              </Button>
            )}
          </>
        );
      }
      return (
        <Button variant="ghost" size="sm" onClick={() => onOpenFinalReport(cycle.id)}>
          View final report
        </Button>
      );
    }
    if (stage === 'needs_action') {
      return (
        <Button variant="primary" size="sm" onClick={() => onOpenWorkspace(cycle.id)}>
          Review
        </Button>
      );
    }
    if (stage === 'waiting_others' || stage === 'manager_reviewing') {
      return (
        <Button variant="ghost" size="sm" onClick={() => onOpenWorkspace(cycle.id)}>
          View my reviews
        </Button>
      );
    }
    return (
      <Button variant="ghost" size="sm" onClick={() => onOpenFinalReport(cycle.id)}>
        View report
      </Button>
    );
  };

  return (
    <div className={`cycles-overview ${isManager ? 'is-manager' : ''}`}>
      {errorMessage && (
        <div className="pr-card" style={{ marginBottom: '1rem', borderColor: 'var(--amber)' }}>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--amber-ink)' }}>
            Waiting for backend endpoint: {errorMessage}
          </p>
        </div>
      )}

      {isLoading ? (
        <div className="pr-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)' }}>
          Loading performance review cycles...
        </div>
      ) : cycles.length === 0 ? (
        <div className="pr-card" style={{ padding: 0, overflow: 'hidden' }}>
          <EmptyState title="No review cycles yet">
            <p>
              {isManager
                ? 'Launch a review cycle to assign peer reviewers and track team evaluations.'
                : 'No active performance review cycles are available in this project yet.'}
            </p>
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="cycle-stage-strip" role="group" aria-label="Filter cycles by stage">
            <button
              type="button"
              aria-pressed={activeFilter === 'all'}
              className={`cycle-stage-chip tone-all ${activeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setStageFilter('all')}
            >
              <span className="cycle-stage-count">{cycles.length}</span>
              <span className="cycle-stage-label">All cycles</span>
            </button>
            {summaries.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={activeFilter === item.key}
                className={`cycle-stage-chip tone-${item.tone} ${item.count === 0 ? 'is-empty' : ''} ${activeFilter === item.key ? 'is-active' : ''}`}
                onClick={() => setStageFilter(activeFilter === item.key ? 'all' : item.key)}
              >
                <span className="cycle-stage-count">{item.count}</span>
                <span className="cycle-stage-label">{item.title}</span>
              </button>
            ))}
          </div>

          {activeFilter !== 'all' && (
            <div className="cycle-filter-bar">
              <span>
                Showing <strong>{activeSummary?.title}</strong> ({activeSummary?.count})
              </span>
              <Button variant="ghost" size="sm" onClick={() => setStageFilter('all')}>
                Show all cycles
              </Button>
            </div>
          )}

          {groups.length === 0 && (
            <div className="pr-card cycle-filter-empty">
              No cycles in “{activeSummary?.title}” right now.
            </div>
          )}

          {groups.map((group) => (
            <section
              key={group.key}
              id={`cycle-stage-${group.key}`}
              className={`cycle-stage-section tone-${group.tone}`}
              aria-label={group.title}
            >
              <header className="cycle-stage-header">
                <div className="cycle-stage-title-row">
                  <h2 className="cycle-stage-title">{group.title}</h2>
                  <span className="cycle-stage-badge">{group.cycles.length}</span>
                </div>
                <p className="cycle-stage-hint">{group.hint}</p>
              </header>

              <div className="cycle-card-list">
                {group.cycles.map((cycle) => {
                  const memberOverdue =
                    !isManager && cycle.status === 'manager_reviewing' && !cycle.memberSubmitted;
                  const note = STAGE_NOTE[group.key][isManager ? 'manager' : 'member'];
                  return (
                    <article key={cycle.id} className="cycle-card">
                      <div className="cycle-card-main">
                        <div className="cycle-card-name-row">
                          <strong className="cycle-card-name">{cycle.name}</strong>
                          {memberOverdue && <Tag tone="red">Overdue</Tag>}
                        </div>
                        {note && <span className="cycle-card-note">{note}</span>}
                      </div>
                      <div className="cycle-card-meta">
                        <span className="cycle-card-meta-item">
                          <Icon name="calendarRange" size={13} className="cycle-card-meta-icon" />
                          <span className="cycle-card-meta-label">Span</span>
                          <span className="cycle-card-meta-value">
                            {formatCycleTimeSpan(cycle.timeSpan)}
                          </span>
                        </span>
                        <span className="cycle-card-meta-item is-deadline">
                          <Icon name="clock" size={13} className="cycle-card-meta-icon" />
                          <span className="cycle-card-meta-label">Due</span>
                          <span className="cycle-card-meta-value">
                            {formatCycleDeadline(cycle.deadline)}
                          </span>
                        </span>
                      </div>
                      <div className="cycle-card-actions">
                        {renderActions(cycle)}
                        {isManager && onDeleteCycle && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon="trash"
                            className="cycle-delete-btn"
                            aria-label={`Delete ${cycle.name}`}
                            title={`Delete ${cycle.name}`}
                            onClick={() => setPendingDelete(cycle)}
                          />
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}

      {pendingDelete && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !isDeletingCycle) setPendingDelete(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete review cycle</DialogTitle>
              <DialogDescription>
                Are you sure you want to permanently delete <strong>{pendingDelete.name}</strong>?
                All self/peer review drafts, submissions, and calibration ratings in this cycle will
                be removed and cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="ghost"
                size="sm"
                disabled={isDeletingCycle}
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </Button>
              <Button
                variant="red"
                size="sm"
                disabled={isDeletingCycle}
                onClick={async () => {
                  if (!onDeleteCycle) return;
                  try {
                    await onDeleteCycle(pendingDelete.id);
                    setPendingDelete(null);
                  } catch {
                    // Error toast is handled by the mutation; keep dialog open.
                  }
                }}
              >
                {isDeletingCycle ? 'Deleting...' : 'Delete cycle'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

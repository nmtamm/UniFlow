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
  LoadingState,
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
  onRetry?: () => void;
  isRetrying?: boolean;
  onCreateCycle: () => void;
  onOpenWorkspace: (cycleId: string) => void;
  onOpenTracking: (cycleId: string) => void;
  onOpenFinalReport: (cycleId: string) => void;
  onOpenResolveDeadline: (cycleId: string) => void;
  onDeleteCycle?: (cycleId: string) => Promise<unknown> | void;
  isDeletingCycle?: boolean;
}

const STAGE_CLAY_TONE: Record<CycleStageKey, 'cream' | 'sky' | 'lavender' | 'mint'> = {
  needs_action: 'cream',
  peer_in_progress: 'sky',
  ready_for_manager: 'mint',
  waiting_others: 'sky',
  manager_reviewing: 'lavender',
  completed: 'mint',
};

function isDeadlinePast(deadline: string): boolean {
  const ts = new Date(deadline).getTime();
  return !Number.isNaN(ts) && ts < Date.now();
}

function emptyFilterMascot(filter: CycleStageKey | 'all') {
  if (filter === 'needs_action' || filter === 'completed' || filter === 'ready_for_manager') {
    return 'leo' as const;
  }
  if (
    filter === 'waiting_others' ||
    filter === 'manager_reviewing' ||
    filter === 'peer_in_progress'
  ) {
    return 'tori' as const;
  }
  return 'elli' as const;
}

export function CyclesOverview({
  isManager,
  cycles,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying = false,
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
          <Button
            variant="primary"
            size="sm"
            className="cycle-primary-action"
            onClick={() => onOpenTracking(cycle.id)}
          >
            Track
          </Button>
        );
      }
      if (stage === 'manager_reviewing') {
        return (
          <>
            {cycle.hasPending && (
              <Button
                variant="ghost"
                size="sm"
                className="cycle-secondary-action"
                onClick={() => onOpenResolveDeadline(cycle.id)}
              >
                Resolve deadline
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              className="cycle-primary-action"
              onClick={() => onOpenTracking(cycle.id)}
            >
              Review
            </Button>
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
        <Button
          variant="primary"
          size="sm"
          className="cycle-primary-action"
          onClick={() => onOpenWorkspace(cycle.id)}
        >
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
        <div
          className="pr-card"
          style={{
            marginBottom: '1rem',
            borderColor: 'var(--amber)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--amber-ink)' }}>
            Waiting for backend endpoint: {errorMessage}
          </p>
          {onRetry && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRetry}
              disabled={isRetrying}
            >
              {isRetrying ? 'Retrying...' : 'Retry'}
            </Button>
          )}
        </div>
      )}

      {isLoading ? (
        <LoadingState
          title="Loading performance review cycles..."
          description="Fetching active cycles and team progress."
        />
      ) : cycles.length === 0 ? (
        <EmptyState
          mascot="elli"
          size="lg"
          title="No review cycles yet"
          description={
            isManager
              ? 'Launch a review cycle to assign peer reviewers and track team evaluations.'
              : 'No active performance review cycles are available in this project yet.'
          }
        />
      ) : (
        <>
          <div className="cycle-stage-strip" role="group" aria-label="Filter cycles by stage">
            <button
              type="button"
              aria-pressed={activeFilter === 'all'}
              className={`cycle-stage-chip ${activeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setStageFilter('all')}
            >
              <span className="cycle-stage-label">All cycles</span>
              <span className="cycle-stage-count">{cycles.length}</span>
            </button>
            {summaries.map((item) => {
              const isSelected = activeFilter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={isSelected}
                  className={`cycle-stage-chip ${item.count === 0 ? 'is-empty' : ''} ${isSelected ? 'is-active' : ''}`}
                  onClick={() => setStageFilter(isSelected ? 'all' : item.key)}
                >
                  <span className="cycle-stage-label">{item.title}</span>
                  <span className="cycle-stage-count">{item.count}</span>
                </button>
              );
            })}
          </div>

          {groups.length === 0 && (
            <EmptyState
              mascot={emptyFilterMascot(activeFilter)}
              size="md"
              title={`No cycles in “${activeSummary?.title}” right now.`}
              className="cycle-filter-empty"
            >
              <Button variant="ghost" size="sm" onClick={() => setStageFilter('all')}>
                Show all cycles
              </Button>
            </EmptyState>
          )}

          {groups.map((group) => {
            const clayTone = STAGE_CLAY_TONE[group.key];
            return (
              <section
                key={group.key}
                id={`cycle-stage-${group.key}`}
                data-stage={group.key}
                className={`cycle-stage-section clay-tone-${clayTone}`}
                aria-label={group.title}
              >
                <header className="cycle-stage-header">
                  <div className="cycle-stage-header-text">
                    <div className="cycle-stage-title-row">
                      <h2 className="cycle-stage-title">{group.title}</h2>
                      <span className="cycle-stage-badge">{group.cycles.length}</span>
                    </div>
                    <p className="cycle-stage-hint">{group.hint.replace(/\.$/, '')}</p>
                  </div>
                </header>

                <div className="cycle-card-list">
                  {group.cycles.map((cycle) => {
                    const memberOverdue =
                      !isManager && cycle.status === 'manager_reviewing' && !cycle.memberSubmitted;
                    const managerPending =
                      isManager && cycle.status === 'manager_reviewing' && Boolean(cycle.hasPending);
                    const dueOverdue =
                      cycle.status !== 'completed' &&
                      (memberOverdue || managerPending || isDeadlinePast(cycle.deadline));
                    return (
                      <article key={cycle.id} className="cycle-card">
                        <div className="cycle-card-main">
                          <div className="cycle-card-main-copy">
                            <div className="cycle-card-name-row">
                              <strong className="cycle-card-name">{cycle.name}</strong>
                              {memberOverdue && <Tag tone="red">Overdue</Tag>}
                              {managerPending && <Tag tone="amber">Pending submissions</Tag>}
                            </div>
                          </div>
                        </div>
                        <div className="cycle-card-meta">
                          <span className="cycle-card-span">
                            {formatCycleTimeSpan(cycle.timeSpan)}
                          </span>
                          <span className={`cycle-card-due ${dueOverdue ? 'is-overdue' : ''}`}>
                            Due <span>{formatCycleDeadline(cycle.deadline)}</span>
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
            );
          })}
        </>
      )}

      {pendingDelete && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !isDeletingCycle) setPendingDelete(null);
          }}
        >
          <DialogContent className="pr-clay-dialog">
            <DialogHeader>
              <DialogTitle>Delete review cycle</DialogTitle>
              <DialogDescription>
                Are you sure you want to permanently delete <strong>{pendingDelete.name}</strong>?
                All self/peer review drafts, submissions, and calibration ratings in this cycle will
                be removed and cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="pr-clay-dialog-footer">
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

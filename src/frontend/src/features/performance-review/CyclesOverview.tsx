import { Button, EmptyState, Tag } from '@/components/ui';
import type { ReviewCycle } from '@/types';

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
}

export function CyclesOverview({
  isManager,
  cycles,
  isLoading,
  errorMessage,
  onCreateCycle,
  onOpenWorkspace,
  onOpenTracking,
  onOpenFinalReport,
  onOpenResolveDeadline,
}: CyclesOverviewProps) {
  return (
    <div>
      <div className="pr-page-header">
        <div>
          <h1 className="pr-page-title">Performance Review Cycles</h1>
          <p className="pr-card-subtitle">
            Manage review cycles, peer assignments, weight calibration, and final evaluations.
          </p>
        </div>
        {isManager && (
          <Button variant="primary" icon="plus" onClick={onCreateCycle}>
            Create Review Cycle
          </Button>
        )}
      </div>

      {errorMessage && (
        <div className="pr-card" style={{ marginBottom: '1rem', borderColor: 'var(--amber)' }}>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--amber-ink)' }}>
            Waiting for backend endpoint: {errorMessage}
          </p>
        </div>
      )}

      <div className="pr-card" style={{ padding: 0, overflow: 'hidden' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)' }}>
            Loading performance review cycles...
          </div>
        ) : cycles.length === 0 ? (
          <EmptyState title="No review cycles yet">
            <p>
              {isManager
                ? 'Launch a review cycle to assign peer reviewers and track team evaluations.'
                : 'No active performance review cycles are available in this project yet.'}
            </p>
          </EmptyState>
        ) : (
          <table className="pr-table">
            <thead>
              <tr>
                <th>Cycle Name</th>
                <th style={{ textAlign: 'center' }}>Time Span</th>
                <th style={{ textAlign: 'center' }}>Deadline</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center', width: 240 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {cycles.map((cycle) => {
                const memberOverdue =
                  !isManager && cycle.status === 'manager_reviewing' && !cycle.memberSubmitted;
                const statusBadge =
                  cycle.status === 'peer_reviewing' ? (
                    <Tag tone="klein">Peer Reviewing</Tag>
                  ) : cycle.status === 'manager_reviewing' ? (
                    <Tag tone="amber">Manager Reviewing</Tag>
                  ) : cycle.status === 'deadline_extended' ? (
                    <Tag tone="amber">Deadline Extended</Tag>
                  ) : (
                    <Tag tone="green">Completed</Tag>
                  );

                return (
                  <tr key={cycle.id}>
                    <td>
                      <strong>{cycle.name}</strong>
                    </td>
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{cycle.timeSpan}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span>{cycle.deadline}</span>
                      {memberOverdue && (
                        <span style={{ marginLeft: '0.45rem' }}>
                          <Tag tone="red">Overdue</Tag>
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>{statusBadge}</td>
                    <td style={{ textAlign: 'center' }}>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '0.45rem' }}>
                        {isManager ? (
                          cycle.status === 'peer_reviewing' ||
                          cycle.status === 'deadline_extended' ? (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => onOpenTracking(cycle.id)}
                            >
                              Track & Calibrate
                            </Button>
                          ) : cycle.status === 'manager_reviewing' ? (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => onOpenTracking(cycle.id)}
                              >
                                Review & Calibrate
                              </Button>
                              {cycle.hasPending && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => onOpenResolveDeadline(cycle.id)}
                                >
                                  Resolve deadline
                                </Button>
                              )}
                            </>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onOpenFinalReport(cycle.id)}
                            >
                              View final report
                            </Button>
                          )
                        ) : cycle.status === 'peer_reviewing' ||
                          cycle.status === 'deadline_extended' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onOpenWorkspace(cycle.id)}
                          >
                            Review
                          </Button>
                        ) : cycle.status === 'manager_reviewing' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenWorkspace(cycle.id)}
                          >
                            View my review
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenFinalReport(cycle.id)}
                          >
                            View report
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

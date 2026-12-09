import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Topbar } from '@/components/layout';
import {
  CreateCycleModal,
  CyclesOverview,
  FinalReport,
  ManagerCalibration,
  MemberWorkspace,
  ResolveDeadlineModal,
  useCycleTracking,
  usePerformanceCycles,
  usePerformanceReviewMutations,
  useProjectMembersForCycle,
  useProjectTasksForCycle,
} from '@/features/performance-review';
import { Button, EmptyState } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { queryKeys } from '@/services/api';

type ActiveScreen = 1 | 3 | 4 | 5;

export function PerformanceReviewPage() {
  const queryClient = useQueryClient();
  const { isManager, member } = useRole();
  const { scope, isAll } = useProjectScope(member.id);
  const projectId = isAll ? 0 : Number(scope);

  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(1);
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [resolveProjectId, setResolveProjectId] = useState<number | null>(null);
  const resolveOpen = isManager && resolveProjectId === projectId && Boolean(selectedCycleId);

  // Enforce role boundaries when switching projects or roles
  useEffect(() => {
    if (isManager && activeScreen === 3) setActiveScreen(1);
    if (!isManager && activeScreen === 4) setActiveScreen(3);
    if (!isManager) {
      setCreateOpen(false);
      setResolveProjectId(null);
    }
  }, [isManager, activeScreen]);

  const cyclesQuery = usePerformanceCycles(projectId, !isAll);
  const trackingQuery = useCycleTracking(
    projectId,
    selectedCycleId,
    !isAll && (activeScreen !== 1 || resolveOpen),
  );
  const membersQuery = useProjectMembersForCycle(
    member.id,
    projectId,
    !isAll && (activeScreen === 3 || activeScreen === 4 || (isManager && createOpen)),
  );
  const tasksQuery = useProjectTasksForCycle(
    member.id,
    projectId,
    !isAll && isManager && createOpen,
  );
  const mutations = usePerformanceReviewMutations(projectId, selectedCycleId);

  if (isAll) {
    return (
      <div className="page pr-page">
        <Topbar title="Performance review" />
        <div className="page-body">
          <div className="pr-scope">
            <div className="pr-card">
              <EmptyState title="Select a project">
                <p>
                  Performance review cycles are scoped per project. Choose a specific project from the
                  sidebar switcher.
                </p>
              </EmptyState>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const cycles = cyclesQuery.data ?? [];
  const snapshot = trackingQuery.data;
  const resolveSnapshot =
    trackingQuery.isSuccess && !trackingQuery.isFetching ? snapshot : undefined;

  const openScreen = (screen: ActiveScreen, cycleId: string) => {
    setSelectedCycleId(cycleId);
    if (isManager && screen === 3) {
      setActiveScreen(1);
      return;
    }
    if (!isManager && screen === 4) {
      setActiveScreen(3);
      return;
    }
    setActiveScreen(screen);
  };

  return (
    <div className="page pr-page">
      <Topbar
        title="Performance review"
        actions={
          isManager && activeScreen === 1 ? (
            <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
              Create Review Cycle
            </Button>
          ) : undefined
        }
      />
      <div className="page-body">
        <div className="pr-scope">
          {activeScreen === 1 && (
            <CyclesOverview
              isManager={isManager}
              cycles={cycles}
              isLoading={cyclesQuery.isLoading}
              errorMessage={cyclesQuery.isError ? (cyclesQuery.error as Error).message : null}
              onCreateCycle={() => setCreateOpen(true)}
              onOpenWorkspace={(cycleId) => openScreen(3, cycleId)}
              onOpenTracking={(cycleId) => openScreen(4, cycleId)}
              onOpenFinalReport={(cycleId) => openScreen(5, cycleId)}
              onOpenResolveDeadline={(cycleId) => {
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.performanceTracking(projectId, cycleId),
                  exact: true,
                  refetchType: 'none',
                });
                setSelectedCycleId(cycleId);
                setResolveProjectId(projectId);
              }}
              onDeleteCycle={async (cycleId) => {
                await mutations.deleteCycle.mutateAsync(cycleId);
                if (selectedCycleId === cycleId) {
                  setSelectedCycleId(null);
                  setResolveProjectId(null);
                }
              }}
              isDeletingCycle={mutations.deleteCycle.isPending}
            />
          )}

          {activeScreen !== 1 && trackingQuery.isLoading && (
            <div className="pr-card" style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)' }}>
              Loading cycle tracking details...
            </div>
          )}

          {activeScreen !== 1 && trackingQuery.isError && (
            <div className="pr-card" style={{ borderColor: 'var(--amber)' }}>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--amber-ink)' }}>
                Waiting for backend tracking endpoint: {(trackingQuery.error as Error).message}
              </p>
            </div>
          )}

          {!isManager && activeScreen === 3 && snapshot && (
            <MemberWorkspace
              snapshot={snapshot}
              members={membersQuery.data ?? []}
              onReturnOverview={() => setActiveScreen(1)}
              onUpdateSelfWeight={async (userId, taskId, weight) => {
                await mutations.updateWeight.mutateAsync({
                  userId,
                  input: { taskId, role: 'self', weight },
                });
              }}
              onSaveReport={async (input) => {
                await mutations.upsertReport.mutateAsync(input);
              }}
              onGenerateAiReport={async (args) => {
                const res = await mutations.generateAiReport.mutateAsync(args);
                return res.markdown;
              }}
            />
          )}

          {isManager && activeScreen === 4 && snapshot && (
            <ManagerCalibration
              projectId={projectId}
              snapshot={snapshot}
              members={membersQuery.data ?? []}
              currentUserId={String(member.id)}
              onReturnOverview={() => setActiveScreen(1)}
              onSendReminder={async (payload) => {
                await mutations.sendReminder.mutateAsync(payload);
              }}
              onUpdateManagerWeight={async (userId, taskId, weight) => {
                await mutations.updateWeight.mutateAsync({
                  userId,
                  input: { taskId, role: 'manager', weight },
                });
              }}
              onGenerateAiReport={async (args) => {
                const res = await mutations.generateAiReport.mutateAsync(args);
                return res.markdown;
              }}
              onPublishReview={async (userId, rating, markdown) => {
                await mutations.publishFinal.mutateAsync({
                  userId,
                  input: { rating, markdown },
                });
                setActiveScreen(5);
              }}
            />
          )}

          {activeScreen === 5 && snapshot && (
            <FinalReport
              isManager={isManager}
              currentUserId={String(member.id)}
              snapshot={snapshot}
              onReturn={() => setActiveScreen(isManager ? 4 : 1)}
              onExport={async (userId, format) => {
                await mutations.exportReport.mutateAsync({ userId, format });
              }}
            />
          )}

          {isManager && createOpen && (
            <CreateCycleModal
              onClose={() => setCreateOpen(false)}
              members={membersQuery.data ?? []}
              tasks={tasksQuery.isSuccess ? tasksQuery.data : undefined}
              managerId={member.id}
              isSubmitting={mutations.createCycle.isPending}
              onLaunch={async (input) => {
                const created = await mutations.createCycle.mutateAsync(input);
                setSelectedCycleId(created.id);
                setActiveScreen(4);
              }}
            />
          )}

          {resolveOpen && selectedCycleId && (
            <ResolveDeadlineModal
              key={`${projectId}:${selectedCycleId}`}
              onClose={() => setResolveProjectId(null)}
              snapshot={resolveSnapshot}
              errorMessage={
                trackingQuery.isError && !trackingQuery.isFetching ? trackingQuery.error.message : null
              }
              isSubmitting={mutations.resolveDeadline.isPending || mutations.skipPending.isPending}
              onRetry={() => void trackingQuery.refetch()}
              onSaveDeadline={(extendedDeadline, skippedReviewerIds) => {
                if (!resolveSnapshot) return;
                mutations.resolveDeadline.mutate(
                  { targetCycleId: selectedCycleId, input: { extendedDeadline, skippedReviewerIds } },
                  { onSuccess: () => setResolveProjectId(null) },
                );
              }}
              onSkipAll={(reviewerIds) => {
                if (!resolveSnapshot || reviewerIds.length === 0) return;
                mutations.skipPending.mutate(
                  { targetCycleId: selectedCycleId, reviewerIds },
                  {
                    onSuccess: () => {
                      setResolveProjectId(null);
                      setActiveScreen(4);
                    },
                  },
                );
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

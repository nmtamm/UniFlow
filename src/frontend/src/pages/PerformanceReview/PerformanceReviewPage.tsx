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
import { Button, EmptyState, LoadingState } from '@/components/ui';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { queryKeys } from '@/services/api';

type ActiveScreen = 1 | 3 | 4 | 5;

export function PerformanceReviewPage() {
  const queryClient = useQueryClient();
  const { isManager, member, isLoading: roleLoading } = useRole();
  const { scope, isAll, isLoading: projectsLoading } = useProjectScope(member.id);
  const projectId = isAll ? 0 : Number(scope);

  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(1);
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [resolveProjectId, setResolveProjectId] = useState<number | null>(null);
  const resolveOpen = isManager && resolveProjectId === projectId && Boolean(selectedCycleId);

  // Enforce role boundaries when switching projects or roles
  useEffect(() => {
    if (roleLoading) return;
    if (isManager && activeScreen === 3) setActiveScreen(1);
    if (!isManager && activeScreen === 4) setActiveScreen(3);
    if (!isManager) {
      setCreateOpen(false);
      setResolveProjectId(null);
    }
  }, [isManager, activeScreen, roleLoading]);

  const cyclesQuery = usePerformanceCycles(member.id, projectId, !isAll);
  const trackingQuery = useCycleTracking(
    member.id,
    projectId,
    selectedCycleId,
    !isAll && !roleLoading && (activeScreen !== 1 || resolveOpen),
  );
  const membersQuery = useProjectMembersForCycle(
    member.id,
    projectId,
    !isAll && (activeScreen === 3 || activeScreen === 4 || activeScreen === 5 || (isManager && createOpen)),
  );
  const tasksQuery = useProjectTasksForCycle(
    member.id,
    projectId,
    !isAll && isManager && createOpen,
  );
  const mutations = usePerformanceReviewMutations(member.id, projectId, selectedCycleId);

  if (isAll && projectsLoading) {
    return (
      <div className="page pr-page">
        <Topbar title="Performance review" />
        <div className="page-body">
          <div className="pr-scope">
            <LoadingState
              size="lg"
              title="Loading workspace..."
              description="Restoring your project scope and performance reviews."
            />
          </div>
        </div>
      </div>
    );
  }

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
              isLoading={roleLoading || cyclesQuery.isLoading}
              errorMessage={cyclesQuery.isError ? (cyclesQuery.error as Error).message : null}
              onRetry={() => void cyclesQuery.refetch()}
              isRetrying={cyclesQuery.isFetching}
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

          {activeScreen !== 1 && (roleLoading || trackingQuery.isLoading) && (
            <LoadingState
              size="lg"
              title="Loading cycle tracking details..."
              description="Gathering assigned tasks, weights, and review drafts."
            />
          )}

          {activeScreen !== 1 && trackingQuery.isError && (
            <div
              className="pr-card"
              style={{
                borderColor: 'var(--amber)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
              }}
            >
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--amber-ink)' }}>
                Waiting for backend tracking endpoint: {(trackingQuery.error as Error).message}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void trackingQuery.refetch()}
                disabled={trackingQuery.isFetching}
              >
                {trackingQuery.isFetching ? 'Retrying...' : 'Retry'}
              </Button>
            </div>
          )}

          {!roleLoading && !isManager && activeScreen === 3 && snapshot && (
            <MemberWorkspace
              key={selectedCycleId ?? snapshot.cycle.id}
              snapshot={snapshot}
              members={membersQuery.data ?? []}
              onReturnOverview={() => setActiveScreen(1)}
              onUpdateSelfWeight={async (revieweeId, taskId, weight) => {
                await mutations.updateWeight.mutateAsync({
                  revieweeId,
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

          {!roleLoading && isManager && activeScreen === 4 && snapshot && (
            <ManagerCalibration
              key={selectedCycleId ?? snapshot.cycle.id}
              projectId={projectId}
              snapshot={snapshot}
              members={membersQuery.data ?? []}
              currentUserId={String(member.id)}
              onReturnOverview={() => setActiveScreen(1)}
              onExtendDeadline={() => {
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.performanceTracking(projectId, snapshot.cycle.id),
                  exact: true,
                  refetchType: 'none',
                });
                setResolveProjectId(projectId);
              }}
              onFinishPeerReview={async () => {
                await mutations.skipPending.mutateAsync({
                  targetCycleId: snapshot.cycle.id,
                  reviewerIds: [],
                });
              }}
              isFinishingPeerReview={mutations.skipPending.isPending}
              onSendReminder={async (payload) => {
                await mutations.sendReminder.mutateAsync(payload);
              }}
              onUpdateManagerWeight={async (revieweeId, taskId, weight) => {
                await mutations.updateWeight.mutateAsync({
                  revieweeId,
                  input: { taskId, role: 'manager', weight },
                });
              }}
              onGenerateAiReport={async (args) => {
                const res = await mutations.generateAiReport.mutateAsync(args);
                return res.markdown;
              }}
              onSaveDraft={async (revieweeId, markdown, rating) => {
                await mutations.saveManagerDraft.mutateAsync({
                  revieweeId,
                  input: { markdown, rating },
                });
              }}
              onPublishReview={async (revieweeId, rating, markdown) => {
                await mutations.publishFinal.mutateAsync({
                  revieweeId,
                  input: { rating, markdown },
                });
              }}
              onCompleteCycle={async () => {
                await mutations.completeCycle.mutateAsync(snapshot.cycle.id);
                setActiveScreen(5);
              }}
              isCompletingCycle={mutations.completeCycle.isPending}
            />
          )}

          {!roleLoading && activeScreen === 5 && snapshot && (
            <FinalReport
              key={selectedCycleId ?? snapshot.cycle.id}
              isManager={isManager}
              currentUserId={String(member.id)}
              snapshot={snapshot}
              members={membersQuery.data ?? []}
              onReturn={() => setActiveScreen(1)}
              onExport={async (revieweeId, format) => {
                await mutations.exportReport.mutateAsync({ revieweeId, format });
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
            />
          )}
        </div>
      </div>
    </div>
  );
}

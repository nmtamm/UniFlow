import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, queryKeys } from '@/services/api';
import { ApiError } from '@/services/api/client';
import type { CycleTrackingSnapshot } from '@/types';
import {
  useCycleTracking,
  usePerformanceCycles,
  usePerformanceReviewMutations,
  useProjectMembersForCycle,
  useProjectTasksForCycle,
} from './usePerformanceReview';

const mockShowToast = vi.fn();
vi.mock('@/hooks/useToast', () => ({ useToast: () => mockShowToast }));

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

const sampleSnapshot: CycleTrackingSnapshot = {
  cycle: {
    id: 'c1',
    projectId: 1,
    name: 'Q4',
    startDate: '2026-10-01',
    endDate: '2026-12-31',
    timeSpan: '2026-10-01 – 2026-12-31',
    deadline: '2027-01-10T00:00:00Z',
    status: 'peer_reviewing',
    targetCount: 1,
    memberSubmitted: false,
    hasPending: true,
  },
  pendingReviewers: [],
  reviewees: [
    {
      id: '10',
      name: 'Alice',
      role: 'member',
      excluded: false,
      status: 'normal',
      tasksCount: 1,
      hasSubmittedSelf: false,
      peers: [],
      peersSubmittedCount: 0,
      defaultPoints: 2,
      selfCalibratedPoints: 2,
      isCalibrated: false,
      finalRating: null,
      stats: { completion: '100%', onTime: '100%' },
      tasks: [
        {
          id: 101,
          title: 'Task',
          status: 'On-Time',
          selfWeight: 'normal',
          managerWeight: 'normal',
          deadline: '2026-11-01',
          completionTime: '2026-11-01',
          managerReview: '',
        },
      ],
      selfReportMarkdown: '',
      peerReports: [],
      managerReportMarkdown: '',
    },
  ],
  memberAssignments: [
    {
      id: '10',
      name: 'Alice',
      isSelf: true,
      submitted: false,
      skipped: false,
      stats: { completion: '100%', onTime: '100%' },
      tasks: [
        {
          id: 101,
          title: 'Task',
          status: 'On-Time',
          selfWeight: 'normal',
          managerWeight: 'normal',
          deadline: '2026-11-01',
          completionTime: '2026-11-01',
          managerReview: '',
        },
      ],
      draftMarkdown: '',
    },
  ],
};

beforeEach(() => {
  mockShowToast.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('usePerformanceReview hooks & mutations', () => {
  it('queries cycles, tracking, members, and tasks', async () => {
    const { wrapper } = makeWrapper();
    vi.spyOn(api.performanceReview, 'listPerformanceCycles').mockResolvedValue([]);
    vi.spyOn(api.performanceReview, 'getPerformanceCycleTracking').mockResolvedValue(sampleSnapshot);
    vi.spyOn(api.projects, 'listMembers').mockResolvedValue([]);
    vi.spyOn(api.tasks, 'listTasks').mockResolvedValue([]);

    const cycles = renderHook(() => usePerformanceCycles(7, 1), { wrapper });
    const tracking = renderHook(() => useCycleTracking(7, 1, 'c1'), { wrapper });
    const members = renderHook(() => useProjectMembersForCycle(7, 1), { wrapper });
    const tasks = renderHook(() => useProjectTasksForCycle(7, 1), { wrapper });

    await waitFor(() => expect(cycles.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(tracking.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(members.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(tasks.result.current.isSuccess).toBe(true));
  });

  it('handles lifecycle mutations, reminders, drafts, publish, complete, and AI report', async () => {
    const { client, wrapper } = makeWrapper();
    vi.spyOn(api.performanceReview, 'deletePerformanceCycle').mockResolvedValue({
      deleted: true,
      cycleId: 'c1',
    });
    vi.spyOn(api.performanceReview, 'skipPendingPerformanceReviewers').mockResolvedValue(
      sampleSnapshot.cycle,
    );
    vi.spyOn(api.performanceReview, 'sendPerformanceReviewReminder').mockResolvedValue({
      sentCount: 1,
      cycleId: 'c1',
    });
    vi.spyOn(api.performanceReview, 'saveManagerReviewDraft').mockResolvedValue({
      saved: true,
      updatedAt: '2026-12-19T00:00:00Z',
    });
    vi.spyOn(api.performanceReview, 'publishFinalPerformanceReview').mockResolvedValue({
      published: true,
      rating: 4,
    });
    vi.spyOn(api.performanceReview, 'completePerformanceCycle').mockResolvedValue({
      ...sampleSnapshot.cycle,
      status: 'completed',
    });
    vi.spyOn(api.performanceReview, 'generateAiPerformanceReport').mockRejectedValue(
      new ApiError('409', 409),
    );
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

    const { result } = renderHook(() => usePerformanceReviewMutations(7, 1, 'c1'), { wrapper });

    await act(async () => {
      await result.current.deleteCycle.mutateAsync('c1');
      await result.current.skipPending.mutateAsync({ targetCycleId: 'c1', reviewerIds: ['1'] });
      await result.current.sendReminder.mutateAsync({
        projectId: 1,
        cycleId: 'c1',
        scope: 'reviewer',
        targets: [{ revieweeId: '10', reviewerId: '1', reviewType: 'peer' }],
      });
      await result.current.saveManagerDraft.mutateAsync({
        revieweeId: '10',
        input: { rating: 4, markdown: 'Draft' },
      });
      await result.current.publishFinal.mutateAsync({
        revieweeId: '10',
        input: { rating: 4, markdown: 'Published'.repeat(10) },
      });
      await result.current.completeCycle.mutateAsync('c1');
      await expect(
        result.current.generateAiReport.mutateAsync({
          kind: 'self',
          targetUserId: '10',
          mode: 'generate',
          draftText: '',
        }),
      ).rejects.toThrow('409');
    });

    expect(mockShowToast).toHaveBeenCalledWith('Review cycle deleted.', 'info');
    expect(mockShowToast).toHaveBeenCalledWith(
      'Pending reviewers skipped. Proceeding to Manager calibration.',
      'info',
    );
    expect(mockShowToast).toHaveBeenCalledWith('Reminder sent to 1 pending reviewer.', 'info');
    expect(mockShowToast).toHaveBeenCalledWith('Member review finalized!', 'success');
    expect(mockShowToast).toHaveBeenCalledWith('Review cycle finalized and completed!', 'success');
    expect(mockShowToast).toHaveBeenCalledWith('409', 'warn');
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it('records explicit Normal without confirming the other role', async () => {
    const { client, wrapper } = makeWrapper();
    const key = queryKeys.performanceTracking(1, 'c1');
    client.setQueryData(key, sampleSnapshot);
    vi.spyOn(api.performanceReview, 'updateReviewTaskWeight').mockResolvedValue({ calibratedPoints: 2 });
    const { result } = renderHook(() => usePerformanceReviewMutations(7, 1, 'c1'), { wrapper });
    await act(async () => {
      await result.current.updateWeight.mutateAsync({
        revieweeId: '10', input: { taskId: 101, role: 'self', weight: 'normal' },
      });
    });
    const snapshot = client.getQueryData<CycleTrackingSnapshot>(key)!;
    expect(snapshot.memberAssignments[0].tasks[0].selfWeightReviewed).toBe(true);
    expect(snapshot.reviewees[0].tasks[0].managerWeightReviewed).toBeFalsy();
  });

  it('keeps previous weight on error', async () => {
    const { client, wrapper } = makeWrapper();
    client.setQueryData(queryKeys.performanceTracking(1, 'c1'), sampleSnapshot);
    vi.spyOn(api.performanceReview, 'updateReviewTaskWeight').mockRejectedValueOnce(
      new Error('Weight locked'),
    );

    const { result } = renderHook(() => usePerformanceReviewMutations(7, 1, 'c1'), { wrapper });

    await act(async () => {
      await expect(
        result.current.updateWeight.mutateAsync({
          revieweeId: '10',
          input: { taskId: 101, role: 'self', weight: 'heavy' },
        }),
      ).rejects.toThrow('Weight locked');
    });

    const rolledBack = client.getQueryData<CycleTrackingSnapshot>(
      queryKeys.performanceTracking(1, 'c1'),
    );
    expect(rolledBack?.reviewees[0].tasks[0].selfWeight).toBe('normal');
    expect(mockShowToast).toHaveBeenCalledWith('Weight locked', 'warn');
  });

  it('handles exportReport for pdf and markdown downloads from backend', async () => {
    const { wrapper } = makeWrapper();
    const createUrlSpy = vi.fn(() => 'blob:mock');
    const revokeUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createUrlSpy, writable: true, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeUrlSpy, writable: true, configurable: true });
    const exportSpy = vi
      .spyOn(api.performanceReview, 'exportFinalPerformanceReport')
      .mockResolvedValue(new Blob(['# Report'], { type: 'text/markdown' }));

    const { result } = renderHook(() => usePerformanceReviewMutations(7, 1, 'c1'), { wrapper });

    await act(async () => {
      await result.current.exportReport.mutateAsync({ revieweeId: '10', format: 'pdf' });
      await result.current.exportReport.mutateAsync({ revieweeId: '10', format: 'markdown' });
    });

    expect(exportSpy).toHaveBeenNthCalledWith(1, 7, 1, 'c1', '10', 'pdf');
    expect(exportSpy).toHaveBeenNthCalledWith(2, 7, 1, 'c1', '10', 'markdown');
    expect(createUrlSpy).toHaveBeenCalledTimes(2);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock');
  });
});

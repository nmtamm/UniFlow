import { afterEach, expect, it, vi } from 'vitest';
import * as api from './performanceReview';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('always calls the real backend API endpoints, including exports', async () => {
  const fetch = vi.fn().mockImplementation(async () => new Response('[]', { status: 200 }));
  vi.stubGlobal('fetch', fetch);

  expect(await api.listPerformanceCycles(1, 42)).toEqual([]);
  expect(fetch.mock.calls[0][0]).toContain('/api/1/projects/42/performance-cycles');

  await api.createPerformanceCycle(1, 42, {
    name: 'Live',
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    deadline: '2026-12-10T00:00:00Z',
    metrics: ['completion_rate'],
    assignments: [],
  });
  await api.deletePerformanceCycle(1, 42, 'cycle-live');
  await api.resolvePerformanceCycleDeadline(1, 42, 'cycle-live', {
    extendedDeadline: '2026-12-15T00:00:00Z',
    skippedReviewerIds: [],
  });
  await api.skipPendingPerformanceReviewers(1, 42, 'cycle-live', ['self-1']);
  await api.getPerformanceCycleTracking(1, 42, 'cycle-live');
  await api.sendPerformanceReviewReminder(1, {
    projectId: 42,
    cycleId: 'cycle-live',
    scope: 'reviewer',
    targets: [{ revieweeId: '1', reviewerId: '1', reviewType: 'self' }],
  });
  await api.updateReviewTaskWeight(1, 42, 'cycle-live', '7', {
    taskId: 10,
    role: 'self',
    weight: 'heavy',
  });
  await api.upsertPerformanceReviewReport(1, 42, 'cycle-live', {
    kind: 'self',
    targetUserId: '1',
    markdown: 'Draft',
    submit: false,
  });
  await api.saveManagerReviewDraft(1, 42, 'cycle-live', '7', {
    rating: 4,
    markdown: 'Manager draft',
  });
  await api.publishFinalPerformanceReview(1, 42, 'cycle-live', '7', {
    rating: 5,
    markdown: 'Published final evaluation report with more than fifty non-whitespace characters.',
  });
  await api.completePerformanceCycle(1, 42, 'cycle-live');
  await api.generateAiPerformanceReport(1, 42, 'cycle-live', {
    kind: 'manager',
    targetUserId: '7',
    mode: 'generate',
    draftText: '',
  });

  await api.exportFinalPerformanceReport(1, 42, 'cycle-live', '7', 'pdf');
  expect(fetch.mock.calls.at(-1)?.[0]).toContain('/cycle-live/reviewees/7/export?format=pdf');

  fetch.mockResolvedValueOnce(new Response('fail', { status: 500 }));
  await expect(api.exportFinalPerformanceReport(1, 42, 'cycle-live', '7', 'docx')).rejects.toThrow(
    'Export failed with HTTP 500',
  );
});

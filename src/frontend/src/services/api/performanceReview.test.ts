import { afterEach, expect, it, vi } from 'vitest';
import * as api from './performanceReview';
import {
  resetPerformanceReviewPreview,
  seedPerformanceReviewPreview,
} from './performanceReview.mock';

afterEach(() => {
  resetPerformanceReviewPreview();
  vi.unstubAllGlobals();
});

it('defaults to feature preview and preserves minutes, project isolation and review state without network calls', async () => {
  vi.stubEnv('VITE_PERFORMANCE_REVIEW', '');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect(api.performanceReviewApiEnabled()).toBe(false);
  expect(await api.listPerformanceReviewMembers(7, 42)).toHaveLength(3);
  const cycle = await api.createPerformanceCycle(1, 42, {
    name: 'Minute test',
    startDate: '2026-11-06',
    endDate: '2026-12-06',
    deadline: '2026-12-20T14:35:00+07:00',
    metrics: ['completion_rate'],
    assignments: [{ revieweeId: '-1', peerIds: ['7'], excluded: false }],
  });
  expect(cycle.deadline).toBe('2026-12-20T07:35:00.000Z');
  expect(await api.listPerformanceCycles(1, 43)).toEqual([]);
  expect(await api.listPerformanceCycles(1, 42)).toEqual([cycle]);
  await expect(api.getPerformanceCycleTracking(1, 43, cycle.id)).rejects.toThrow('not found');
  await expect(
    api.upsertPerformanceReviewReport(1, 42, cycle.id, {
      kind: 'peer',
      targetUserId: '-1',
      markdown: 'Too short',
      submit: true,
    }),
  ).rejects.toThrow('at least 50 non-whitespace characters');
  const validPeerReport =
    'Saved peer report covering sprint deliverables, code reviews, and team collaboration.';
  await api.upsertPerformanceReviewReport(1, 42, cycle.id, {
    kind: 'peer',
    targetUserId: '-1',
    markdown: validPeerReport,
    submit: true,
  });
  const tracking = await api.getPerformanceCycleTracking(1, 42, cycle.id);
  expect(tracking.reviewees[0].peerReports[0].markdown).toBe(validPeerReport);
  expect(tracking.reviewees[0].peersSubmittedCount).toBe(1);
  const extended = await api.resolvePerformanceCycleDeadline(1, 42, cycle.id, {
    extendedDeadline: '2026-12-21T00:15:00+07:00',
    skippedReviewerIds: ['self--1'],
  });
  expect(extended.deadline).toBe('2026-12-20T17:15:00.000Z');
  expect((await api.getPerformanceCycleTracking(1, 42, cycle.id)).pendingReviewers[0].skipped).toBe(
    true,
  );
  const validFinalReport =
    '# Final Performance Report — Strong delivery and reliable cross-team collaboration.';
  await api.publishFinalPerformanceReview(1, 42, cycle.id, '-1', { rating: 4, markdown: validFinalReport });
  expect((await api.getPerformanceCycleTracking(1, 42, cycle.id)).cycle.status).toBe('peer_reviewing');
  await api.skipPendingPerformanceReviewers(1, 42, cycle.id, []);
  expect((await api.completePerformanceCycle(1, 42, cycle.id)).status).toBe('completed');
  expect((await api.getPerformanceCycleTracking(1, 42, cycle.id)).cycle.status).toBe('completed');
  const blob = await api.exportFinalPerformanceReport(1, 42, cycle.id, '-1', 'markdown');
  const exported = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(blob);
  });
  expect(exported).toBe(validFinalReport);
  expect(fetch).not.toHaveBeenCalled();
});

it('uses the real API when explicitly enabled, including exports', async () => {
  vi.stubEnv('VITE_PERFORMANCE_REVIEW', 'true');
  const fetch = vi.fn().mockImplementation(async () => new Response('[]', { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  expect(api.performanceReviewApiEnabled()).toBe(true);
  expect(await api.listPerformanceCycles(1, 42)).toEqual([]);
  expect(fetch.mock.calls[0][0]).toContain('/api/projects/42/performance-cycles');
  await api.exportFinalPerformanceReport(1, 42, 'cycle-live', '7', 'pdf');
  expect(fetch.mock.calls[1][0]).toContain('/cycle-live/reviewees/7/export?format=pdf');
});

it('seeds sample cycles covering completed, active, and overdue calibration flows', async () => {
  vi.stubEnv('VITE_PERFORMANCE_REVIEW', 'false');
  seedPerformanceReviewPreview(42);
  const cycles = await api.listPerformanceCycles(1, 42);
  expect(cycles.map((c) => c.status)).toEqual([
    'completed',
    'peer_reviewing',
    'manager_reviewing',
    'peer_reviewing',
    'completed',
  ]);
  expect(cycles.find((c) => c.id === 'preview-ready-42')?.hasPending).toBe(false);
  const active = await api.getPerformanceCycleTracking(1, 42, 'preview-active-42');
  expect(active.reviewees.some((r) => r.status === 'low_tasks')).toBe(true);
  expect(active.pendingReviewers.length).toBeGreaterThan(0);
  const overdue = await api.getPerformanceCycleTracking(1, 42, 'preview-overdue-42');
  expect(overdue.reviewees.some((r) => r.status === 'no_tasks')).toBe(true);
  expect(overdue.reviewees.some((r) => r.isCalibrated)).toBe(true);
});

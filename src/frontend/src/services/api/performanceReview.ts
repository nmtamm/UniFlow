import type {
  AiPerformanceReportInput,
  CreateCycleInput,
  CycleTrackingSnapshot,
  FinalReportExportFormat,
  PublishFinalReviewInput,
  ResolveDeadlineInput,
  ReviewCycle,
  SaveManagerDraftInput,
  SendCycleReminderPayload,
  UpdateTaskWeightInput,
  UpsertReviewReportInput,
} from '@/types';
import { apiRoot, request, sessionConfig } from './client';
import { performanceReviewPreview, previewMembers, previewProjectTasks } from './performanceReview.mock';
import { listMembers } from './projects';
import { listTasks } from './tasks';

export function performanceReviewApiEnabled(): boolean {
  return import.meta.env.VITE_PERFORMANCE_REVIEW === 'true';
}

export async function listPerformanceReviewMembers(revieweeId: number, projectId: number) {
  return performanceReviewApiEnabled() ? listMembers(revieweeId, projectId) : structuredClone(previewMembers());
}

export async function listPerformanceReviewTasks(revieweeId: number, projectId: number) {
  return performanceReviewApiEnabled() ? listTasks(revieweeId, projectId) : structuredClone(previewProjectTasks(projectId));
}

function cycleBase(userId: number, projectId: number): string {
  return `/api/${userId}/projects/${projectId}/performance-cycles`;
}

export async function listPerformanceCycles(userId: number, projectId: number): Promise<ReviewCycle[]> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.listPerformanceCycles(projectId);
  return request<ReviewCycle[]>(cycleBase(userId, projectId));
}

export async function createPerformanceCycle(
  userId: number,
  projectId: number,
  input: CreateCycleInput,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.createPerformanceCycle(projectId, input);
  return request<ReviewCycle>(cycleBase(userId, projectId), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deletePerformanceCycle(
  userId: number,
  projectId: number,
  cycleId: string,
): Promise<{ deleted: boolean; cycleId: string }> {
  if (!performanceReviewApiEnabled()) {
    return performanceReviewPreview.deletePerformanceCycle(projectId, cycleId);
  }
  return request<{ deleted: boolean; cycleId: string }>(`${cycleBase(userId, projectId)}/${cycleId}`, {
    method: 'DELETE',
  });
}

export async function resolvePerformanceCycleDeadline(
  userId: number,
  projectId: number,
  cycleId: string,
  input: ResolveDeadlineInput,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.resolvePerformanceCycleDeadline(projectId, cycleId, input);
  return request<ReviewCycle>(`${cycleBase(userId, projectId)}/${cycleId}/deadline`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function skipPendingPerformanceReviewers(
  userId: number,
  projectId: number,
  cycleId: string,
  reviewerIds: string[],
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.skipPendingPerformanceReviewers(projectId, cycleId, reviewerIds);
  return request<ReviewCycle>(`${cycleBase(userId, projectId)}/${cycleId}/skip-pending`, {
    method: 'POST',
    body: JSON.stringify({ reviewerIds }),
  });
}

export async function getPerformanceCycleTracking(
  userId: number,
  projectId: number,
  cycleId: string,
): Promise<CycleTrackingSnapshot> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.getPerformanceCycleTracking(projectId, cycleId);
  return request<CycleTrackingSnapshot>(`${cycleBase(userId, projectId)}/${cycleId}/tracking`);
}

/**
 * Sends reminder payload to the backend (`POST /projects/:projectId/performance-cycles/:cycleId/reminders`).
 * Decoupled from task-scoped `[Notification]` storage so the backend can persist/route cycle reminders independently.
 */
export async function sendPerformanceReviewReminder(
  userId: number,
  payload: SendCycleReminderPayload,
): Promise<{ sentCount: number; cycleId: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.sendPerformanceReviewReminder(payload);
  return request<{ sentCount: number; cycleId: string }>(
    `${cycleBase(userId, payload.projectId)}/${payload.cycleId}/reminders`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function updateReviewTaskWeight(
  userId: number,
  projectId: number,
  cycleId: string,
  revieweeId: string,
  input: UpdateTaskWeightInput,
): Promise<{ calibratedPoints: number }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.updateReviewTaskWeight(projectId, cycleId, revieweeId, input);
  return request<{ calibratedPoints: number }>(
    `${cycleBase(userId, projectId)}/${cycleId}/reviewees/${revieweeId}/weights`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export async function upsertPerformanceReviewReport(
  userId: number,
  projectId: number,
  cycleId: string,
  input: UpsertReviewReportInput,
): Promise<{ submitted: boolean; updatedAt: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.upsertPerformanceReviewReport(projectId, cycleId, input);
  return request<{ submitted: boolean; updatedAt: string }>(
    `${cycleBase(userId, projectId)}/${cycleId}/reviews/${input.kind}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function saveManagerReviewDraft(
  userId: number,
  projectId: number,
  cycleId: string,
  revieweeId: string,
  input: SaveManagerDraftInput,
): Promise<{ saved: boolean; updatedAt: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.saveManagerReviewDraft(projectId, cycleId, revieweeId, input);
  return request<{ saved: boolean; updatedAt: string }>(
    `${cycleBase(userId, projectId)}/${cycleId}/reviewees/${revieweeId}/draft`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function publishFinalPerformanceReview(
  userId: number,
  projectId: number,
  cycleId: string,
  revieweeId: string,
  input: PublishFinalReviewInput,
): Promise<{ published: boolean; rating: number }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.publishFinalPerformanceReview(projectId, cycleId, revieweeId, input);
  return request<{ published: boolean; rating: number }>(
    `${cycleBase(userId, projectId)}/${cycleId}/reviewees/${revieweeId}/publish`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function completePerformanceCycle(
  userId: number,
  projectId: number,
  cycleId: string,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.completePerformanceCycle(projectId, cycleId);
  return request<ReviewCycle>(`${cycleBase(userId, projectId)}/${cycleId}/complete`, {
    method: 'POST',
  });
}

export async function generateAiPerformanceReport(
  userId: number,
  projectId: number,
  cycleId: string,
  input: AiPerformanceReportInput,
): Promise<{ markdown: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.generateAiPerformanceReport(projectId, cycleId, input);
  return request<{ markdown: string }>(`${cycleBase(userId, projectId)}/${cycleId}/ai/report`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function exportFinalPerformanceReport(
  userId: number,
  projectId: number,
  cycleId: string,
  revieweeId: string,
  format: FinalReportExportFormat,
): Promise<Blob> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.exportFinalPerformanceReport(projectId, cycleId, revieweeId, format);
  const { headers } = sessionConfig();
  const endpoint = `${cycleBase(userId, projectId)}/${cycleId}/reviewees/${revieweeId}/export?format=${format}`;
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '';
  const url =
    endpoint.startsWith('/api/') && baseUrl
      ? `${apiRoot}${endpoint.slice(4)}`
      : endpoint;
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`Export failed with HTTP ${response.status}`);
  }
  return response.blob();
}

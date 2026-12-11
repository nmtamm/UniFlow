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

export async function listPerformanceReviewMembers(userId: number, projectId: number) {
  return performanceReviewApiEnabled() ? listMembers(userId, projectId) : structuredClone(previewMembers());
}

export async function listPerformanceReviewTasks(userId: number, projectId: number) {
  return performanceReviewApiEnabled() ? listTasks(userId, projectId) : structuredClone(previewProjectTasks(projectId));
}

function cycleBase(projectId: number): string {
  return `/api/projects/${projectId}/performance-cycles`;
}

export async function listPerformanceCycles(projectId: number): Promise<ReviewCycle[]> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.listPerformanceCycles(projectId);
  return request<ReviewCycle[]>(cycleBase(projectId));
}

export async function createPerformanceCycle(
  projectId: number,
  input: CreateCycleInput,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.createPerformanceCycle(projectId, input);
  return request<ReviewCycle>(cycleBase(projectId), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deletePerformanceCycle(
  projectId: number,
  cycleId: string,
): Promise<{ deleted: boolean; cycleId: string }> {
  if (!performanceReviewApiEnabled()) {
    return performanceReviewPreview.deletePerformanceCycle(projectId, cycleId);
  }
  return request<{ deleted: boolean; cycleId: string }>(`${cycleBase(projectId)}/${cycleId}`, {
    method: 'DELETE',
  });
}

export async function resolvePerformanceCycleDeadline(
  projectId: number,
  cycleId: string,
  input: ResolveDeadlineInput,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.resolvePerformanceCycleDeadline(projectId, cycleId, input);
  return request<ReviewCycle>(`${cycleBase(projectId)}/${cycleId}/deadline`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function skipPendingPerformanceReviewers(
  projectId: number,
  cycleId: string,
  reviewerIds: string[],
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.skipPendingPerformanceReviewers(projectId, cycleId, reviewerIds);
  return request<ReviewCycle>(`${cycleBase(projectId)}/${cycleId}/skip-pending`, {
    method: 'POST',
    body: JSON.stringify({ reviewerIds }),
  });
}

export async function getPerformanceCycleTracking(
  projectId: number,
  cycleId: string,
): Promise<CycleTrackingSnapshot> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.getPerformanceCycleTracking(projectId, cycleId);
  return request<CycleTrackingSnapshot>(`${cycleBase(projectId)}/${cycleId}/tracking`);
}

/**
 * Sends reminder payload to the backend (`POST /projects/:projectId/performance-cycles/:cycleId/reminders`).
 * Decoupled from task-scoped `[Notification]` storage so the backend can persist/route cycle reminders independently.
 */
export async function sendPerformanceReviewReminder(
  payload: SendCycleReminderPayload,
): Promise<{ sentCount: number; cycleId: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.sendPerformanceReviewReminder(payload);
  return request<{ sentCount: number; cycleId: string }>(
    `${cycleBase(payload.projectId)}/${payload.cycleId}/reminders`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function updateReviewTaskWeight(
  projectId: number,
  cycleId: string,
  userId: string,
  input: UpdateTaskWeightInput,
): Promise<{ calibratedPoints: number }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.updateReviewTaskWeight(projectId, cycleId, userId, input);
  return request<{ calibratedPoints: number }>(
    `${cycleBase(projectId)}/${cycleId}/reviewees/${userId}/weights`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export async function upsertPerformanceReviewReport(
  projectId: number,
  cycleId: string,
  input: UpsertReviewReportInput,
): Promise<{ submitted: boolean; updatedAt: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.upsertPerformanceReviewReport(projectId, cycleId, input);
  return request<{ submitted: boolean; updatedAt: string }>(
    `${cycleBase(projectId)}/${cycleId}/reviews/${input.kind}`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function saveManagerReviewDraft(
  projectId: number,
  cycleId: string,
  userId: string,
  input: SaveManagerDraftInput,
): Promise<{ saved: boolean; updatedAt: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.saveManagerReviewDraft(projectId, cycleId, userId, input);
  return request<{ saved: boolean; updatedAt: string }>(
    `${cycleBase(projectId)}/${cycleId}/reviewees/${userId}/draft`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}

export async function publishFinalPerformanceReview(
  projectId: number,
  cycleId: string,
  userId: string,
  input: PublishFinalReviewInput,
): Promise<{ published: boolean; rating: number }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.publishFinalPerformanceReview(projectId, cycleId, userId, input);
  return request<{ published: boolean; rating: number }>(
    `${cycleBase(projectId)}/${cycleId}/reviewees/${userId}/publish`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function completePerformanceCycle(
  projectId: number,
  cycleId: string,
): Promise<ReviewCycle> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.completePerformanceCycle(projectId, cycleId);
  return request<ReviewCycle>(`${cycleBase(projectId)}/${cycleId}/complete`, {
    method: 'POST',
  });
}

export async function generateAiPerformanceReport(
  projectId: number,
  cycleId: string,
  input: AiPerformanceReportInput,
): Promise<{ markdown: string }> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.generateAiPerformanceReport(projectId, cycleId, input);
  return request<{ markdown: string }>(`${cycleBase(projectId)}/${cycleId}/ai/report`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function exportFinalPerformanceReport(
  projectId: number,
  cycleId: string,
  userId: string,
  format: FinalReportExportFormat,
): Promise<Blob> {
  if (!performanceReviewApiEnabled()) return performanceReviewPreview.exportFinalPerformanceReport(projectId, cycleId, userId, format);
  const { headers } = sessionConfig();
  const endpoint = `${cycleBase(projectId)}/${cycleId}/reviewees/${userId}/export?format=${format}`;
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

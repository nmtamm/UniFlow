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
import { listMembers } from './projects';
import { listTasks } from './tasks';

export async function listPerformanceReviewMembers(revieweeId: number, projectId: number) {
  return listMembers(revieweeId, projectId);
}

export async function listPerformanceReviewTasks(revieweeId: number, projectId: number) {
  return listTasks(revieweeId, projectId);
}

function cycleBase(userId: number, projectId: number): string {
  return `/api/${userId}/projects/${projectId}/performance-cycles`;
}

export async function listPerformanceCycles(userId: number, projectId: number): Promise<ReviewCycle[]> {
  return request<ReviewCycle[]>(cycleBase(userId, projectId));
}

export async function createPerformanceCycle(
  userId: number,
  projectId: number,
  input: CreateCycleInput,
): Promise<ReviewCycle> {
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

import type {
  AiPerformanceReportInput,
  CreateCycleInput,
  CycleTrackingSnapshot,
  FinalReportExportFormat,
  PublishFinalReviewInput,
  ResolveDeadlineInput,
  ReviewCycle,
  SendCycleReminderPayload,
  UpdateTaskWeightInput,
  UpsertReviewReportInput,
} from '@/types';
import { apiRoot, request, sessionConfig } from './client';

function cycleBase(projectId: number): string {
  return `/api/projects/${projectId}/performance-cycles`;
}

export async function listPerformanceCycles(projectId: number): Promise<ReviewCycle[]> {
  return request<ReviewCycle[]>(cycleBase(projectId));
}

export async function createPerformanceCycle(
  projectId: number,
  input: CreateCycleInput,
): Promise<ReviewCycle> {
  return request<ReviewCycle>(cycleBase(projectId), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resolvePerformanceCycleDeadline(
  projectId: number,
  cycleId: string,
  input: ResolveDeadlineInput,
): Promise<ReviewCycle> {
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
  return request<ReviewCycle>(`${cycleBase(projectId)}/${cycleId}/skip-pending`, {
    method: 'POST',
    body: JSON.stringify({ reviewerIds }),
  });
}

export async function getPerformanceCycleTracking(
  projectId: number,
  cycleId: string,
): Promise<CycleTrackingSnapshot> {
  return request<CycleTrackingSnapshot>(`${cycleBase(projectId)}/${cycleId}/tracking`);
}

/**
 * Sends reminder payload to the backend (`POST /projects/:projectId/performance-cycles/:cycleId/reminders`).
 * Decoupled from task-scoped `[Notification]` storage so the backend can persist/route cycle reminders independently.
 */
export async function sendPerformanceReviewReminder(
  payload: SendCycleReminderPayload,
): Promise<{ sentCount: number; cycleId: string }> {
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
  return request<{ submitted: boolean; updatedAt: string }>(
    `${cycleBase(projectId)}/${cycleId}/reviews/${input.kind}`,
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
  return request<{ published: boolean; rating: number }>(
    `${cycleBase(projectId)}/${cycleId}/reviewees/${userId}/publish`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function generateAiPerformanceReport(
  projectId: number,
  cycleId: string,
  input: AiPerformanceReportInput,
): Promise<{ markdown: string }> {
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

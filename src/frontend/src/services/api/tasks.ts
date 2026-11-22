import axios, { type AxiosProgressEvent, type AxiosResponse } from 'axios';
import type { Purpose, Sprint, Task } from '@/types';

import { ApiError, apiRoot as API_URL, sessionConfig } from './client';
import type {
  CreatedTaskReceipt,
  CreateTaskInput,
  FileUploadResponse,
  PresignedUploadResponse,
  ProjectTaskScope,
  SprintProposal,
  SprintProposalDraft,
  TaskResource,
  TaskResponse,
} from './dto/task.dto';

export type * from './dto/task.dto';

function toTask(task: TaskResponse): Task {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? '',
    projectId: task.project_id,
    assigneeId: task.user_id,
    status: task.status,
    dueDate: task.due_date ?? '',
    purpose: null,
    sprint: null,
    isPersonal: task.personal === true,
    parentId: task.parent_task_id ?? null,
    childId: null,
    resources: task.attachments ?? [],
    sprint_id: task.sprint_id,
    purpose_id: task.purpose_id,
  };
}

/** Enable only on a backend that implements the new Task Board contract. */
export function taskBoardContractEnabled(): boolean {
  return import.meta.env.VITE_TASK_BOARD_API === 'contract';
}

export const taskReworkEnabled = () => import.meta.env.VITE_TASK_REWORK_API === 'true';
export const personalTaskEnabled = () => import.meta.env.VITE_TASK_PERSONAL_API === 'true';
export const sprintProposalEnabled = () => import.meta.env.VITE_TASK_SPRINT_API === 'true';

function confirmCreatedTask(
  { status, data }: AxiosResponse<CreatedTaskReceipt>,
  projectId: number,
  personal: boolean,
  assigneeId?: number,
) {
  if (
    status !== 201 ||
    !Number.isInteger(data?.id) ||
    data.id <= 0 ||
    data.project_id !== projectId ||
    (data.status && !['to-do', 'pending-accept'].includes(data.status)) ||
    (data.personal !== undefined && data.personal !== null && data.personal !== personal) ||
    (assigneeId !== undefined && data.user_id !== undefined && data.user_id !== assigneeId)
  ) {
    throw new ApiError(
      'The server did not confirm task creation. Check the board before retrying.',
    );
  }
}

/**
 * Unified API to create any task (Official or Personal).
 * Both use the same backend endpoint POST /projects/{projectId}/tasks with required project_id.
 */
export async function createTask(input: CreateTaskInput): Promise<Task> {
  const description = [input.title, input.description].filter(Boolean).join('\n\n');
  const response = await axios.post<TaskResponse>(
    `${API_URL}/projects/${input.projectId}/tasks`,
    {
      description,
      due_date: input.dueDate,
      user_id: input.assigneeId,
      personal: Boolean(input.personal),
      parent_task_id: input.parentId || null,
      sprint_id: input.sprintId || null,
      purpose_id: input.purposeId || null,
      resources: input.resources ?? [],
    },
    sessionConfig(),
  );
  confirmCreatedTask(response, input.projectId, Boolean(input.personal), input.assigneeId);
  return toTask(response.data);
}

export async function requestRework(
  taskId: number,
  input: { feedback: string; due_date: string | null },
): Promise<Task> {
  if (!taskReworkEnabled()) throw new ApiError('Requesting rework is currently unavailable.');
  const { data } = await axios.post<TaskResponse>(
    `${API_URL}/tasks/${taskId}/rework`,
    input,
    sessionConfig(),
  );
  return toTask(data);
}

export async function createSprintProposal(projectId: number): Promise<SprintProposal> {
  if (!sprintProposalEnabled())
    throw new ApiError('Automatic sprint assignment is currently unavailable.');
  const { data } = await axios.post<SprintProposal>(
    `${API_URL}/projects/${projectId}/sprint-proposals`,
    undefined,
    sessionConfig(),
  );
  return data;
}

export async function applySprintProposal(
  projectId: number,
  proposalId: string,
  draft: SprintProposalDraft,
): Promise<void> {
  if (!sprintProposalEnabled())
    throw new ApiError('Automatic sprint assignment is currently unavailable.');
  await axios.post(
    `${API_URL}/projects/${projectId}/sprint-proposals/${encodeURIComponent(proposalId)}/apply`,
    draft,
    sessionConfig(),
  );
}

function projectTaskPath({ userId, projectId }: ProjectTaskScope): string {
  return `/${userId}/projects/${projectId}/tasks`;
}

export async function listTasks(userId: number, projectId: number): Promise<Task[]> {
  const path = taskBoardContractEnabled()
    ? `/projects/${projectId}/tasks`
    : projectTaskPath({ userId, projectId });
  const { data } = await axios.get<TaskResponse[]>(`${API_URL}${path}`, sessionConfig());
  return data.map(toTask);
}

export async function getBoardTask(taskId: number, scope?: ProjectTaskScope): Promise<Task> {
  let path = `/tasks/${taskId}`;
  if (!taskBoardContractEnabled()) {
    if (!scope) throw new ApiError('Select the task’s project to load its details.');
    path = `${projectTaskPath(scope)}/${taskId}`;
  }
  const { data } = await axios.get<TaskResponse>(`${API_URL}${path}`, sessionConfig());
  return toTask(data);
}

export async function updateTaskStatus(
  task: Task,
  status: TaskStatus,
  userId: number,
): Promise<Task> {
  const config = sessionConfig();
  if (taskBoardContractEnabled()) {
    const { data } = await axios.patch<TaskResponse>(
      `${API_URL}/tasks/${task.id}/status`,
      { expected_status: task.status, status },
      config,
    );
    return toTask(data);
  }

  const url = `${API_URL}${projectTaskPath({ userId, projectId: task.projectId })}/${task.id}`;
  const readTask = async () => {
    const { data } = await axios.get<TaskResponse>(url, config);
    if (data?.id !== task.id || data.project_id !== task.projectId) {
      throw new ApiError('The server did not return the requested task.');
    }
    return data;
  };
  const current = await readTask();
  if (current.status === status) return toTask(current);
  if (
    current.status !== task.status ||
    current.user_id !== task.assigneeId ||
    (current.personal === true) !== task.isPersonal
  ) {
    throw new ApiError('This task changed. The board will reload its latest state.', 409);
  }

  // Send the raw server record so fields omitted or normalized by the board stay intact.
  const { data } = await axios.post<{ success: boolean; message?: string }>(
    url,
    { task: { ...current, status } },
    config,
  );
  if (data?.success !== true) {
    throw new ApiError(data?.message || 'The server did not acknowledge the task update.');
  }

  // The edit endpoint returns an acknowledgement even when persistence can fail.
  const saved = await readTask();
  if (saved.status !== status) {
    throw new ApiError('The server did not save the requested status. Try again.');
  }
  return toTask(saved);
}

export async function acceptBoardTask(taskId: number, scope?: ProjectTaskScope): Promise<Task> {
  const url = `${API_URL}/tasks/${taskId}/accept`;
  const config = sessionConfig();
  if (taskBoardContractEnabled()) {
    const { data } = await axios.post<TaskResponse>(url, undefined, config);
    return toTask(data);
  }
  if (!scope) throw new ApiError('Select the task’s project before accepting it.');
  const { data } = await axios.post<{ task_id: number; status: string }>(url, undefined, {
    ...config,
    params: { user_id: scope.userId },
  });
  if (data.task_id !== taskId || data.status !== 'to-do') {
    throw new ApiError('The server did not confirm task acceptance.');
  }
  return getBoardTask(taskId, scope);
}

export async function listPurposes(userId: number, projectId: number): Promise<Purpose[]> {
  const { data } = await axios.get<Purpose[]>(
    `${API_URL}/${userId}/projects/${projectId}/purposes`,
  );
  return data;
}

export async function listSprints(userId: number, projectId: number): Promise<Sprint[]> {
  const { data } = await axios.get<Sprint[]>(`${API_URL}/${userId}/projects/${projectId}/sprints`);
  return data;
}

export function taskApiError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const detail = error.response?.data?.detail;
    return typeof detail === 'string' ? detail : fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

export function isTaskConflict(error: unknown): boolean {
  return error instanceof ApiError
    ? error.status === 409
    : axios.isAxiosError(error) && error.response?.status === 409;
}

/**
 * Attach a resource link to an existing task.
 * Corresponds to backend POST /api/tasks/{task_id}/resources
 */
export async function addTaskResource(taskId: number, link: string): Promise<TaskResource> {
  const { data } = await axios.post<TaskResource>(
    `${API_URL}/tasks/${taskId}/resources`,
    { link },
    sessionConfig(),
  );
  return data;
}

/**
 * Remove an attached resource from a task.
 * Corresponds to backend DELETE /api/tasks/{task_id}/resources/{resource_id}
 */
export async function removeTaskResource(taskId: number, resourceId: number): Promise<void> {
  await axios.delete(`${API_URL}/tasks/${taskId}/resources/${resourceId}`, sessionConfig());
}

/**
 * Upload a binary attachment file for a task to Backblaze B2 via backend service.
 * Corresponds to backend POST /api/tasks/{task_id}/attachments (multipart/form-data)
 */
export async function uploadTaskAttachment(
  taskId: number,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<FileUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('task_id', String(taskId));

  const config = sessionConfig();
  const { data } = await axios.post<FileUploadResponse>(
    `${API_URL}/tasks/${taskId}/attachments`,
    formData,
    {
      ...config,
      headers: {
        ...(config.headers || {}),
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent: AxiosProgressEvent) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    },
  );
  return data;
}

/**
 * Pre-upload a file to Backblaze B2 before task creation or independently.
 * Corresponds to backend POST /api/resources/upload (multipart/form-data)
 */
export async function uploadResourceFile(
  file: File,
  projectId?: number,
  onProgress?: (percent: number) => void,
): Promise<FileUploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  if (projectId) formData.append('project_id', String(projectId));

  const config = sessionConfig();
  const { data } = await axios.post<FileUploadResponse>(
    `${API_URL}/resources/upload`,
    formData,
    {
      ...config,
      headers: {
        ...(config.headers || {}),
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent: AxiosProgressEvent) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    },
  );
  return data;
}

/**
 * Request a presigned URL to view/download a file stored in Backblaze B2.
 * Corresponds to backend GET /api/resources/download-url
 */
export async function getBackblazeDownloadUrl(storageKey: string): Promise<string> {
  const { data } = await axios.get<{ url: string }>(
    `${API_URL}/resources/download-url`,
    {
      ...sessionConfig(),
      params: { key: storageKey },
    },
  );
  return data.url;
}

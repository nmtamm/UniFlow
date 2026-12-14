import axios, { type AxiosResponse } from 'axios';
import type { Purpose, Sprint, Task, TaskStatus } from '@/types';
import { useSessionStore } from '@/stores/sessionStore';

import { ApiError, apiRoot as API_URL, sessionConfig } from './client';
import type {
  CreatedTaskReceipt,
  CreateTaskInput,
  UpdateTaskMetadataInput,
  ProjectTaskScope,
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
    assignedDate: task.assigned_time ?? null,
    status: task.status,
    dueDate: task.due_date ?? '',
    purpose: null,
    sprint: null,
    isPersonal: task.personal === true,
    parentId: task.parent_task_id ?? null,
    childId: null,
    resources: task.attachments ?? task.resources?.map(({ link }) => link) ?? [],
    review: task.review ?? null,
    sprint_id: task.sprint_id,
    purpose_id: task.purpose_id,
  };
}

export const taskReworkEnabled = () => true;
export const personalTaskEnabled = () => true;
export const sprintManagementEnabled = () => true;
export const purposeAssignmentEnabled = () => true;
/** Editing an existing task's sprint, purpose and links (manual-task-api-contract.md). */
export const taskEditEnabled = () => true;

function requireTaskEdit() {
  if (!taskEditEnabled()) throw new ApiError('Editing a saved task is unavailable.');
}

function requireSprintManagement() {
  if (!sprintManagementEnabled()) throw new ApiError('Manual sprint management is unavailable.');
}

function confirmCreatedProjectItem(
  response: AxiosResponse<{ id: number; project_id: number }>,
  projectId: number,
) {
  if (
    response.status !== 201 ||
    !Number.isInteger(response.data?.id) ||
    response.data.id <= 0 ||
    response.data.project_id !== projectId
  ) {
    throw new ApiError('The server did not confirm creation. Check the project before retrying.');
  }
  return response.data.id;
}

export async function createSprint(
  user_id: number,
  projectId: number,
  input: { name: string; description: string; start_date: string; end_date: string },
): Promise<number> {
  requireSprintManagement();
  const response = await axios.post<{ id: number; project_id: number }>(
    `${API_URL}/${user_id}/projects/${projectId}/sprints`,
    input,
    sessionConfig(),
  );
  return confirmCreatedProjectItem(response, projectId);
}

export async function createPurpose(user_id: number, projectId: number, input: { description: string }) {
  requireSprintManagement();
  const response = await axios.post<{ id: number; project_id: number }>(
    `${API_URL}/${user_id}/projects/${projectId}/purposes`,
    input,
    sessionConfig(),
  );
  return confirmCreatedProjectItem(response, projectId);
}

export async function assignTasksToSprint(
  user_id: number,
  projectId: number,
  input: { sprint_id: number; task_ids: number[] },
): Promise<void> {
  requireSprintManagement();
  const response = await axios.post(
    `${API_URL}/${user_id}/projects/${projectId}/sprint-assignments`,
    input,
    sessionConfig(),
  );
  if (response.status !== 204) {
    throw new ApiError(
      'The server did not confirm the assignments. Check the board before retrying.',
    );
  }
}

export async function assignTasksToPurpose(
  user_id: number,
  projectId: number,
  input: { purpose_id: number; task_ids: number[] },
): Promise<void> {
  if (!purposeAssignmentEnabled()) throw new ApiError('Purpose assignment is unavailable.');
  const response = await axios.post(
    `${API_URL}/${user_id}/projects/${projectId}/purpose-assignments`,
    input,
    sessionConfig(),
  );
  if (response.status !== 204) {
    throw new ApiError(
      'The server did not confirm the purpose assignments. Check the board before retrying.',
    );
  }
}

function confirmCreatedTask(
  { data }: AxiosResponse<CreatedTaskReceipt>,
  projectId: number,
  personal: boolean,
  assigneeId?: number,
) {
  if (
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
export async function createTask(input: CreateTaskInput, userId: number): Promise<Task> {
  const config = sessionConfig();

  const formData = new FormData();

  const task = {
    title: input.title,
    description: input.description?.trim() || (input.isRework ? '' : input.title),
    due_date: input.dueDate,
    personal: Boolean(input.personal),
    user_id: input.assigneeId,
    sprint_id: input.sprintId || null,
    purpose_id: input.purposeId || null,
    resources: input.resources ?? [],
    parent_task_id: input.parentId || null,
    is_rework: Boolean(input.isRework),
  };

  // Append task data as JSON
  formData.append('task', JSON.stringify(task));

  // Append binary files
  (input.files ?? []).forEach((file) => {
    formData.append('files', file);
  });

  const response = await axios.post<TaskResponse>(
    `${API_URL}/${userId}/projects/${input.projectId}/tasks`,
    formData,
    {
      ...config,
      headers: {
        ...config.headers,
        // Let Axios/browser generate the multipart boundary.
        'Content-Type': undefined,
      },
    },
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

function projectTaskPath({ userId, projectId }: ProjectTaskScope): string {
  return `/${userId}/projects/${projectId}/tasks`;
}

export async function listTasks(userId: number, projectId: number): Promise<Task[]> {
  const path = projectTaskPath({ userId, projectId });
  const { data } = await axios.get<TaskResponse[]>(`${API_URL}${path}`, sessionConfig());
  return data.map(toTask);
}

export async function getBoardTask(taskId: number, scope?: ProjectTaskScope): Promise<Task> {
  if (!scope) throw new ApiError('Select the task’s project to load its details.');
  const path = `${projectTaskPath(scope)}/${taskId}`;
  const { data } = await axios.get<TaskResponse>(`${API_URL}${path}`, sessionConfig());
  return toTask(data);
}

export async function updateTaskStatus(
  task: Task,
  status: TaskStatus,
  userId: number,
  review?: string,
): Promise<Task> {
  const trimmedReview = review?.trim();
  const { data } = await axios.patch<TaskResponse>(
    `${API_URL}${projectTaskPath({ userId, projectId: task.projectId })}/${task.id}/status`,
    {
      expected_status: task.status,
      status,
      ...(trimmedReview ? { review: trimmedReview } : {}),
    },
    sessionConfig(),
  );
  if (data?.id !== task.id || data.project_id !== task.projectId || data.status !== status) {
    throw new ApiError('The server did not save the requested status. Try again.');
  }
  return toTask(data);
}

export async function acceptBoardTask(taskId: number, scope?: ProjectTaskScope): Promise<Task> {
  const session = useSessionStore.getState().session;
  const userId = scope?.userId ?? session?.member.id;
  const projectId = scope?.projectId;

  if (!userId || !projectId) {
    throw new ApiError('Select the task’s project before accepting it.');
  }

  const url = `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/accept`;
  const { data } = await axios.post<TaskResponse>(url, undefined, sessionConfig());
  if (data?.id !== taskId || data.project_id !== projectId || data.status !== 'to-do') {
    throw new ApiError('The server did not confirm task acceptance.');
  }
  return toTask(data);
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
 * Change a saved task's sprint or purpose. Managers only, and the backend refuses once the
 * task is in review or done (manual-task-api-contract.md).
 * Corresponds to backend PATCH /api/tasks/{task_id}
 */
export async function updateTaskMetadata(
  taskId: number,
  patch: UpdateTaskMetadataInput,
  userId: number,
  projectId: number,
): Promise<Task> {
  requireTaskEdit();
  const { data } = await axios.patch<TaskResponse>(
    `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}`,
    patch,
    { ...sessionConfig() },
  );
  return toTask(data);
}

/**
 * A task's resource links, each with the id that removing one requires. The board's task
 * endpoints only return the URLs, so an edit view has to read this.
 * Corresponds to backend GET /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources
 */
export async function listTaskResources(
  taskId: number,
  userId: number,
  projectId: number,
): Promise<TaskResource[]> {
  requireTaskEdit();
  const { data } = await axios.get<TaskResource[]>(
    `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/resources`,
    {
      ...sessionConfig(),
    },
  );
  return data ?? [];
}

/**
 * Attach a resource link to an existing task.
 * Corresponds to backend POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources
 */
export async function addTaskResource(
  taskId: number,
  link: string,
  userId: number,
  projectId: number,
): Promise<TaskResource> {
  requireTaskEdit();
  const { data } = await axios.post<TaskResource>(
    `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/resources`,
    { link },
    { ...sessionConfig() },
  );
  return data;
}

/**
 * Attach files to an existing task: one multipart request, the server uploads each one to
 * Backblaze B2 and stores its object key as a resource link.
 *
 * Shaped like manual task creation rather than like `addTaskResource`: the browser never
 * knows a stored key, so a file cannot be turned into a link here and posted as one. The
 * same route takes both — a JSON body for a pasted link, `multipart/form-data` with `files`
 * parts for uploads (manual-task-api-contract.md).
 * Corresponds to backend POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources
 */
export async function uploadTaskResourceFiles(
  taskId: number,
  files: File[],
  userId: number,
  projectId: number,
): Promise<TaskResource[]> {
  requireTaskEdit();
  const config = sessionConfig();
  const form = new FormData();
  files.forEach((file) => form.append('files', file));
  const { data } = await axios.post<TaskResource[] | TaskResource>(
    `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/resources`,
    form,
    {
      ...config,
      headers: {
        ...config.headers,
        // Let Axios/browser generate the multipart boundary.
        'Content-Type': undefined,
      },
    },
  );
  return Array.isArray(data) ? data : data ? [data] : [];
}

/**
 * Remove an attached resource from a task.
 * Corresponds to backend DELETE /api/{user_id}/projects/{project_id}/tasks/{task_id}/resources/{resource_id}
 */
export async function removeTaskResource(
  taskId: number,
  resourceId: number,
  userId: number,
  projectId: number,
): Promise<void> {
  requireTaskEdit();
  await axios.delete(
    `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/resources/${resourceId}`,
    {
      ...sessionConfig(),
    },
  );
}

/**
 * Delete a personal task (any status, owner only) or an unaccepted official task
 * (pending-accept, Manager only).
 */
export async function deleteBoardTask(
  task: Pick<Task, 'id' | 'projectId' | 'isPersonal'>,
  userId: number,
): Promise<void> {
  await axios.delete(
    `${API_URL}/${userId}/projects/${task.projectId}/tasks/${task.id}`,
    sessionConfig(),
  );
}

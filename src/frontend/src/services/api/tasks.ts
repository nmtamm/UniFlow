import axios, { type AxiosResponse } from 'axios';
import type { Purpose, Sprint, Task, TaskStatus } from '@/types';
import { useSessionStore } from '@/stores/sessionStore';

import { ApiError, apiRoot as API_URL, sessionConfig } from './client';
import type {
  CreatedTaskReceipt,
  CreateTaskInput,
  UpdateTaskMetadataInput,
  ProjectTaskScope,
  PurposeProposal,
  PurposeProposalDraft,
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
    review: task.review ?? null,
    sprint_id: task.sprint_id,
    purpose_id: task.purpose_id,
  };
}

/** Enable only on a backend that implements the new Task Board contract. */
export function taskBoardContractEnabled(): boolean {
  return import.meta.env.VITE_TASK_BOARD_API === 'contract';
}

export const taskReworkEnabled = () => true;
export const personalTaskEnabled = () => true;
export const sprintProposalEnabled = () => true;
export const sprintManagementEnabled = () => true;
export const purposeAssignmentEnabled = () => true;
export const purposeProposalEnabled = () => true;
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
  projectId: number,
  input: { name: string; description: string; start_date: string; end_date: string },
): Promise<number> {
  requireSprintManagement();
  const response = await axios.post<{ id: number; project_id: number }>(
    `${API_URL}/projects/${projectId}/sprints`,
    input,
    sessionConfig(),
  );
  return confirmCreatedProjectItem(response, projectId);
}

export async function createPurpose(projectId: number, input: { description: string }) {
  requireSprintManagement();
  const response = await axios.post<{ id: number; project_id: number }>(
    `${API_URL}/projects/${projectId}/purposes`,
    input,
    sessionConfig(),
  );
  return confirmCreatedProjectItem(response, projectId);
}

export async function assignTasksToSprint(
  projectId: number,
  input: { sprint_id: number; task_ids: number[] },
): Promise<void> {
  requireSprintManagement();
  const response = await axios.post(
    `${API_URL}/projects/${projectId}/sprint-assignments`,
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
  projectId: number,
  input: { purpose_id: number; task_ids: number[] },
): Promise<void> {
  if (!purposeAssignmentEnabled()) throw new ApiError('Purpose assignment is unavailable.');
  const response = await axios.post(
    `${API_URL}/projects/${projectId}/purpose-assignments`,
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
  const config = sessionConfig();
  const hasFiles = Boolean(input.files && input.files.length > 0);

  let body: unknown;
  let headers = config.headers || {};

  if (hasFiles) {
    const formData = new FormData();
    formData.append('title', input.title);
    if (input.description) formData.append('description', input.description);
    formData.append('due_date', input.dueDate);
    formData.append('user_id', String(input.assigneeId));
    formData.append('personal', String(Boolean(input.personal)));
    if (input.parentId) formData.append('parent_task_id', String(input.parentId));
    if (input.isRework) formData.append('is_rework', 'true');
    if (input.sprintId) formData.append('sprint_id', String(input.sprintId));
    if (input.purposeId) formData.append('purpose_id', String(input.purposeId));

    (input.resources ?? []).forEach((link) => formData.append('resources', link));
    (input.files ?? []).forEach((file) => formData.append('files', file));

    body = formData;
    headers = { ...headers, 'Content-Type': 'multipart/form-data' };
  } else {
    // The title travels in its own field, so repeating it in the description would duplicate it
    // on every card. The server only falls back to the title when the description is empty.
    body = {
      title: input.title,
      description: input.description?.trim() || input.title,
      due_date: input.dueDate,
      user_id: input.assigneeId,
      personal: Boolean(input.personal),
      parent_task_id: input.parentId || null,
      sprint_id: input.sprintId || null,
      purpose_id: input.purposeId || null,
      resources: input.resources ?? [],
      ...(input.isRework ? { is_rework: true } : {}),
    };
  }

  const response = await axios.post<TaskResponse>(
    `${API_URL}/projects/${input.projectId}/tasks`,
    body,
    { ...config, headers },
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
  if (
    typeof data?.proposal_id !== 'string' ||
    !data.proposal_id ||
    !Array.isArray(data.sprints) ||
    !Array.isArray(data.assignments)
  ) {
    throw new ApiError('The server did not return a sprint proposal.');
  }
  return data;
}

export async function applySprintProposal(
  projectId: number,
  proposalId: string,
  draft: SprintProposalDraft,
): Promise<void> {
  if (!sprintProposalEnabled())
    throw new ApiError('Automatic sprint assignment is currently unavailable.');
  const response = await axios.post(
    `${API_URL}/projects/${projectId}/sprint-proposals/${encodeURIComponent(proposalId)}/apply`,
    draft,
    sessionConfig(),
  );
  if (response.status !== 204) {
    throw new ApiError(
      'The server did not confirm the assignments. Check the board before retrying.',
    );
  }
}

export async function createPurposeProposal(projectId: number): Promise<PurposeProposal> {
  if (!purposeProposalEnabled()) throw new ApiError('Automatic purpose assignment is unavailable.');
  const { data, status } = await axios.post<PurposeProposal>(
    `${API_URL}/projects/${projectId}/purpose-proposals`,
    undefined,
    sessionConfig(),
  );
  const keys = new Set<string>();
  if (
    status !== 200 ||
    typeof data?.proposal_id !== 'string' ||
    !data.proposal_id.trim() ||
    !Array.isArray(data.purposes) ||
    !data.purposes.every(
      (item) =>
        item &&
        typeof item.purpose_key === 'string' &&
        Boolean(item.purpose_key.trim()) &&
        typeof item.description === 'string' &&
        (item.purpose_id === null || (Number.isInteger(item.purpose_id) && item.purpose_id > 0)),
    ) ||
    !Array.isArray(data.assignments) ||
    !data.assignments.every(
      (item) =>
        item &&
        Number.isInteger(item.task_id) &&
        item.task_id > 0 &&
        (item.purpose_key === null || typeof item.purpose_key === 'string'),
    ) ||
    new Set(data.assignments.map(({ task_id }) => task_id)).size !== data.assignments.length
  ) {
    throw new ApiError('The server did not return a valid purpose proposal.');
  }
  for (const { purpose_key } of data.purposes) keys.add(purpose_key);
  if (
    keys.size !== data.purposes.length ||
    data.assignments.some(({ purpose_key }) => purpose_key !== null && !keys.has(purpose_key))
  ) {
    throw new ApiError('The server did not return a valid purpose proposal.');
  }
  return data;
}

export async function applyPurposeProposal(
  projectId: number,
  proposalId: string,
  draft: PurposeProposalDraft,
): Promise<void> {
  if (!purposeProposalEnabled()) throw new ApiError('Automatic purpose assignment is unavailable.');
  const { status } = await axios.post(
    `${API_URL}/projects/${projectId}/purpose-proposals/${encodeURIComponent(proposalId)}/apply`,
    draft,
    sessionConfig(),
  );
  if (status !== 204) {
    throw new ApiError(
      'The server did not confirm the purpose assignments. Check the board before retrying.',
      409,
    );
  }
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
  review?: string,
): Promise<Task> {
  const config = sessionConfig();
  const trimmedReview = review?.trim();
  if (taskBoardContractEnabled()) {
    const { data } = await axios.patch<TaskResponse>(
      `${API_URL}/${userId}/projects/${task.projectId}/tasks/${task.id}/status`,
      {
        expected_status: task.status,
        status,
        ...(trimmedReview ? { review: trimmedReview } : {}),
      },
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
    {
      task: {
        ...current,
        status,
        ...(trimmedReview ? { review: trimmedReview } : {}),
      },
    },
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
  const session = useSessionStore.getState().session;
  const userId = scope?.userId ?? session?.member.id;
  const projectId = scope?.projectId;

  if (!userId || !projectId) {
    throw new ApiError('Select the task’s project before accepting it.');
  }

  const url = `${API_URL}/${userId}/projects/${projectId}/tasks/${taskId}/accept`;
  const config = sessionConfig();
  if (taskBoardContractEnabled()) {
    const { data } = await axios.post<TaskResponse>(url, undefined, config);
    return toTask(data);
  }
  const { data } = await axios.post<{ task_id: number; status: string }>(url, undefined, {
    ...config,
    params: { user_id: userId },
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
 * Change a saved task's sprint or purpose. Managers only, and the backend refuses once the
 * task is in review or done (manual-task-api-contract.md).
 * Corresponds to backend PATCH /api/tasks/{task_id}
 */
export async function updateTaskMetadata(
  taskId: number,
  patch: UpdateTaskMetadataInput,
  userId: number,
): Promise<Task> {
  requireTaskEdit();
  const { data } = await axios.patch<TaskResponse>(
    `${API_URL}/tasks/${taskId}`,
    patch,
    { ...sessionConfig(), params: { user_id: userId } },
  );
  return toTask(data);
}

/**
 * A task's resource links, each with the id that removing one requires. The board's task
 * endpoints only return the URLs, so an edit view has to read this.
 * Corresponds to backend GET /api/tasks/{task_id}/resources
 */
export async function listTaskResources(
  taskId: number,
  userId: number,
): Promise<TaskResource[]> {
  requireTaskEdit();
  const { data } = await axios.get<TaskResource[]>(`${API_URL}/tasks/${taskId}/resources`, {
    ...sessionConfig(),
    params: { user_id: userId },
  });
  return data ?? [];
}

/**
 * Attach a resource link to an existing task.
 * Corresponds to backend POST /api/tasks/{task_id}/resources
 */
export async function addTaskResource(
  taskId: number,
  link: string,
  userId: number,
): Promise<TaskResource> {
  requireTaskEdit();
  const { data } = await axios.post<TaskResource>(
    `${API_URL}/tasks/${taskId}/resources`,
    { link },
    { ...sessionConfig(), params: { user_id: userId } },
  );
  return data;
}

/**
 * Remove an attached resource from a task.
 * Corresponds to backend DELETE /api/tasks/{task_id}/resources/{resource_id}
 */
export async function removeTaskResource(
  taskId: number,
  resourceId: number,
  userId: number,
): Promise<void> {
  requireTaskEdit();
  await axios.delete(`${API_URL}/tasks/${taskId}/resources/${resourceId}`, {
    ...sessionConfig(),
    params: { user_id: userId },
  });
}

/**
 * Delete a personal task (any status, owner only) or an unaccepted official task
 * (pending-accept, Manager only).
 */
export async function deleteBoardTask(
  task: Pick<Task, 'id' | 'projectId' | 'isPersonal'>,
  userId: number,
): Promise<void> {
  if (task.isPersonal) {
    await axios.delete(`${API_URL}/personal-tasks/${task.id}`, {
      ...sessionConfig(),
      params: { user_id: userId },
    });
    return;
  }
  await axios.delete(
    `${API_URL}/${userId}/projects/${task.projectId}/tasks/${task.id}`,
    sessionConfig(),
  );
}

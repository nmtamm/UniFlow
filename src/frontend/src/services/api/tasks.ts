import axios, { type AxiosResponse } from 'axios';
import type { Purpose, Sprint, Task, TaskStatus } from '@/types';

import { ApiError, apiRoot as API_URL, sessionConfig } from './client';

interface TaskResponse {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  user_id: number | null;
  status: TaskStatus;
  due_date: string | null;
  personal: boolean | null;
  assigned_time: string | null;
  sprint_id: number | null;
  purpose_id: number | null;
  parent_task_id?: number | null;
  attachments: string[];
}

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
export const sprintManagementEnabled = () =>
  import.meta.env.VITE_TASK_SPRINT_MANAGEMENT_API === 'true';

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
  confirmCreatedProjectItem(response, projectId);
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

type CreatedTaskReceipt = Pick<
  TaskResponse,
  'id' | 'project_id' | 'user_id' | 'status' | 'personal'
>;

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
    data.status !== 'to-do' ||
    data.personal !== personal ||
    (assigneeId !== undefined && data.user_id !== assigneeId)
  ) {
    throw new ApiError(
      'The server did not confirm task creation. Check the board before retrying.',
    );
  }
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

export async function createPersonalTask(
  projectId: number,
  input: { title: string; description: string; due_date: string | null },
): Promise<Task> {
  if (!personalTaskEnabled())
    throw new ApiError('Personal task creation is currently unavailable.');
  const response = await axios
    .post<TaskResponse>(`${API_URL}/projects/${projectId}/personal-tasks`, input, sessionConfig())
    .catch((error: unknown) => {
      if (
        axios.isAxiosError(error) &&
        error.response?.status === 404 &&
        error.response.data?.detail === 'Not Found'
      ) {
        throw new ApiError('Personal task creation is unavailable on this server.', 404);
      }
      throw error;
    });
  confirmCreatedTask(response, projectId, true);
  return toTask(response.data);
}

export interface SprintProposalDraft {
  sprints: Array<{
    sprint_key: string;
    sprint_id: number | null;
    name: string;
    start_date: string;
    end_date: string;
  }>;
  assignments: Array<{ task_id: number; sprint_key: string | null }>;
}

export interface SprintProposal extends SprintProposalDraft {
  proposal_id: string;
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

interface ProjectTaskScope {
  userId: number;
  projectId: number;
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

export interface CreateProjectTaskInput {
  projectId: number;
  title: string;
  description: string;
  assigneeId: number;
  dueDate: string;
  parentId: number | null;
  sprintId: number | null;
  purposeId: number | null;
  resources: string[];
}

export async function createProjectTask(input: CreateProjectTaskInput): Promise<void> {
  const description = [input.title, input.description].filter(Boolean).join('\n\n');
  const response = await axios.post<CreatedTaskReceipt>(
    `${API_URL}/projects/${input.projectId}/tasks`,
    {
      description,
      due_date: input.dueDate,
      user_id: input.assigneeId,
      parent_task_id: input.parentId,
      sprint_id: input.sprintId,
      purpose_id: input.purposeId,
      resources: input.resources,
    },
    sessionConfig(),
  );
  confirmCreatedTask(response, input.projectId, false, input.assigneeId);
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

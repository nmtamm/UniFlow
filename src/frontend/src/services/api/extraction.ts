import type {
  ExtractedTask,
  ExtractionStatusResponse,
} from '@/types';
import { apiRoot as API_URL, fail, sessionConfig } from './client';
import { deadlineWithOffset } from './inbox';
import axios from 'axios';

interface ExtractionRow {
  id: number;
  title: string;
  project_id?: number | null;
  description?: string | null;
  attachments?: string[] | null;
  parent_ref?: number | null;
  user_id?: number | null;
  due_date?: string | null;
  purpose_id?: number | null;
  sprint_id?: number | null;
}

export async function listExtractedTasks(
  user_id: number,
  project_id: number,
): Promise<ExtractedTask[]> {
  const response = await axios.get<ExtractionRow[]>(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks`,
    sessionConfig(),
  );
  const refined_response: ExtractedTask[] = response.data.map((task) => ({
    id: task.id,
    title: task.title,
    projectId: task.project_id ?? project_id,
    description: task.description ?? '',
    resources: task.attachments ?? [],
    parentRef: task.parent_ref ?? null,
    status: null,
    // `?? null` on every optional field: a row that leaves one out would otherwise arrive as
    // undefined, and a `=== null` check downstream reads that as "filled in".
    assigneeId: task.user_id ?? null,
    dueDate: task.due_date ?? null,
    confirmed: false,
    memberReady: false,
    purpose_id: task.purpose_id ?? null,
    sprint_id: task.sprint_id ?? null,
  }));
  return refined_response;
}

async function findTask(
  user_id: number,
  id: number,
  project_id: number,
): Promise<ExtractedTask | undefined> {
  const candidates = await listExtractedTasks(user_id, project_id);
  return candidates.find((task) => task.id === id);
}

export async function setExtractedConfirmed(
  userId: number,
  id: number,
  projectId: number,
): Promise<number | null> {
  console.log(`Promoting extracted task ${id} for user ${userId} in project ${projectId}`);
  const { data } = await axios.post<{ task_id?: number; success?: boolean; message?: string }>(
    `${API_URL}/${userId}/projects/${projectId}/extracted-tasks/${id}/promote`,
    undefined,
    sessionConfig(),
  );
  if (data.success === false) return fail(data.message ?? 'Could not approve this candidate.');
  if (typeof data.task_id !== 'number' || !Number.isInteger(data.task_id) || data.task_id < 1) {
    if (data.success === true) return null;
    return fail('The server did not return the approved task ID.');
  }
  return data.task_id;
}

export async function confirmAllExtracted(userId: number, projectId: number): Promise<number> {
  const candidates = await listExtractedTasks(userId, projectId);
  if (candidates.some((task) => task.assigneeId === null)) {
    return fail('Select an assignee for every candidate before approving all.');
  }
  for (const task of candidates) {
    await setExtractedConfirmed(userId, task.id, projectId);
  }
  return candidates.length;
}

export interface UpdateExtractedTaskInput {
  id: number;
  title?: string;
  description?: string;
  assigneeId?: number | null;
  purpose_id?: number | null;
  sprint_id?: number | null;
  dueDate?: string | null;
  /** The full list the candidate should end up with; the server replaces, not patches. */
  resources?: string[];
  /**
   * Files to upload with this save, as on manual task creation: the server streams each
   * one to Backblaze B2 and appends its stored key to the candidate's attachments.
   */
  files?: File[];
}

export async function updateExtractedTask(
  id: number,
  updates: Partial<
    Pick<
      ExtractedTask,
      'title' | 'description' | 'assigneeId' | 'dueDate' | 'purpose_id' | 'sprint_id' | 'resources'
    >
  > & { files?: File[] },
  project_id: number,
  user_id: number,
): Promise<void> {
  const task = await findTask(user_id, id, project_id);
  if (!task) return fail('Extracted task not found.');
  if (updates.title !== undefined) {
    const trimmed = updates.title.trim();
    if (!trimmed) return fail('Task title cannot be empty.');
    task.title = trimmed;
  }
  if (updates.description !== undefined) {
    task.description = updates.description.trim();
  }
  if (updates.assigneeId !== undefined) {
    task.assigneeId = updates.assigneeId;
  }
  if (updates.dueDate !== undefined) {
    task.dueDate = updates.dueDate;
  }
  if (updates.purpose_id !== undefined) task.purpose_id = updates.purpose_id;
  if (updates.sprint_id !== undefined) task.sprint_id = updates.sprint_id;
  if (updates.resources !== undefined) task.resources = updates.resources;
  await editExtractedTask(user_id, project_id, task, updates.files);
}

export async function discardExtractedTask(
  user_id: number,
  project_id: number,
  task_id: number,
): Promise<void> {
  const response = await axios.delete(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${task_id}`,
    sessionConfig(),
  );
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to discard extracted task.');
  }
}

export async function extractTaskRequest(
  user_id: number,
  server_id: number,
): Promise<ExtractionStatusResponse> {
  const response = await axios.post(
    `${API_URL}/${user_id}/projects/${server_id}/extracted-tasks`,
    undefined,
    sessionConfig(),
  );
  return response.data;
}

/**
 * Save a candidate, with any files attached in the same request.
 *
 * Links and files reach the candidate the way they reach a manual task: the candidate
 * itself travels as a JSON string in a `task` part and each file as a `files` part, so one
 * request carries both and the server uploads the files to Backblaze B2 before writing.
 * With no file to send the body stays plain JSON, which is what this route always took.
 */
export async function editExtractedTask(
  user_id: number,
  project_id: number,
  task: ExtractedTask,
  files?: File[],
): Promise<void> {
  const refined_task = {
    id: task.id,
    title: task.title,
    description: task.description,
    user_id: task.assigneeId,
    due_date: deadlineWithOffset(task.dueDate),
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
    // The server replaces the candidate's whole resource list with this field, so always
    // send the full list: leaving it out of a body that had links would clear them.
    // Files sent alongside are appended to it, not counted in it.
    attachments: task.resources ?? [],
  };
  const url = `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${task.id}`;
  const config = sessionConfig();

  let response;
  if (files && files.length > 0) {
    const form = new FormData();
    form.append('task', JSON.stringify(refined_task));
    files.forEach((file) => form.append('files', file));
    response = await axios.post(url, form, {
      ...config,
      headers: {
        ...config.headers,
        // Let Axios/browser generate the multipart boundary.
        'Content-Type': undefined,
      },
    });
  } else {
    response = await axios.post(url, refined_task, config);
  }

  if (!response.data.success) {
    return fail(response.data.message || 'Failed to edit extracted task.');
  }
}

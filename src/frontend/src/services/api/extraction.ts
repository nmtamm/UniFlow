import { db } from '@/services/mock';
import type {
  ConversationSummary,
  ExtractedTask,
  ProjectId,
  SummaryRequest,
  SummarySettings,
  ExtractionStatusResponse,
} from '@/types';
import { apiRoot as API_URL, fail, respond, sessionConfig } from './client';
import { deadlineWithOffset } from './inbox';
import axios from 'axios';

export async function listExtractedTasks(
  user_id: number,
  project_id: number,
): Promise<ExtractedTask[]> {
  const response = await axios.get(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks`,
    sessionConfig(),
  );
  const refined_response = response.data.map((task: any) => ({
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

export function listSummaries(): Promise<Record<ProjectId, ConversationSummary>> {
  return respond(db.summaries);
}

const DEFAULT_SUMMARY_SETTINGS: SummarySettings = { cooldownMinutes: 30, minNewMessages: 10 };

export function getSummarySettings(projectId: ProjectId): Promise<SummarySettings> {
  return respond(db.summarySettings[projectId] ?? DEFAULT_SUMMARY_SETTINGS);
}

/** Managers only; the backend will reject other roles. */
export function updateSummarySettings(
  projectId: ProjectId,
  settings: SummarySettings,
): Promise<SummarySettings> {
  if (settings.cooldownMinutes < 0 || settings.minNewMessages < 1) {
    return fail('Cooldown must be 0 or more minutes, and at least 1 new message is required.');
  }
  db.summarySettings[projectId] = settings;
  return respond(settings);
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
): Promise<any> {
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
): Promise<any> {
  const response = await axios.delete(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${task_id}`,
    sessionConfig(),
  );
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to discard extracted task.');
  }
}

export type Scenario6Key = 'flow_a' | 'alt_1' | 'alt_2';

export const SCENARIO_6_PRESETS: Record<Scenario6Key, ExtractedTask[]> = {
  flow_a: [],
  alt_1: [],
  alt_2: [],
};

export function setScenario6Preset(scenario: Scenario6Key): Promise<ExtractedTask[]> {
  db.extractedTasks = JSON.parse(JSON.stringify(SCENARIO_6_PRESETS[scenario]));
  return respond(db.extractedTasks);
}

export interface FetchResult {
  added: number;
  buffered: number;
  channels: string[];
}

/** Raw message sync: no LLM call, so it costs no tokens. */
export function fetchMessages(projectIds: ProjectId[]): Promise<FetchResult> {
  let buffered = 0;
  const channels: string[] = [];
  for (const id of projectIds) {
    const summary = db.summaries[id];
    if (!summary) continue;
    summary.bufferedMessages += 6;
    buffered += summary.bufferedMessages;
    channels.push(summary.channel);
  }
  return respond({ added: 6 * channels.length, buffered, channels }, 450);
}

const SCOPE_TOKENS: Record<SummaryRequest['scope'], number> = {
  buffer: 1240,
  '24h': 2920,
  custom: 1810,
};
const SCOPE_LABEL: Record<SummaryRequest['scope'], string> = {
  buffer: 'Recent buffer',
  '24h': 'Past 24h',
  custom: 'Custom window',
};

/** Runs the LLM summary for one project (consumes tokens). */
export function runSummary(
  projectId: ProjectId,
  request: SummaryRequest,
): Promise<ConversationSummary> {
  const summary = db.summaries[projectId];
  if (!summary) return fail('This project has no synced channel yet.');
  const base = SCOPE_TOKENS[request.scope];
  summary.model = request.model;
  summary.tokensUsed = request.model === 'Qwen2.5-7B' ? Math.round(base * 1.2) : base;
  summary.text = `Analyzed **${SCOPE_LABEL[request.scope]}** via **${request.model}**: extracted tasks for PA0 LaTeX compilation, Qwen2.5-7B benchmark validation, and prototype design audit. All actionable items are updated in the queue.`;
  return respond(summary, 600);
}

export function acceptFeedback(id: number): Promise<void> {
  const item = db.divisionFeedback.find((f) => f.id === id);
  if (item) item.status = 'adjustment_accepted';
  return respond(undefined);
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

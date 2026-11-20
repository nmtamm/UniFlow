import { db } from '@/services/mock';
import type {
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  ProjectId,
  SummaryRequest,
  SummarySettings,
} from '@/types';
import { fail, respond } from './client';
const API_URL = 'http://localhost:8000/api';
import axios from 'axios';
import type { ReplyDivisionFeedbackPayload } from '@/hooks/useWorkspace';

export async function listExtractedTasks(user_id: number, project_id: number): Promise<ExtractedTask[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/extracted-tasks`);
  const refined_response = response.data.map((task: any) => ({
    id: task.id,
    title: task.title,
    projectId: task.project_id,
    description: task.description,
    assigneeId: task.user_id,
    dueDate: task.due_date,
    confirmed: false,
    memberReady: false,
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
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
  const response = await axios.get(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks`,
  );

  const refined_response: ExtractedTask[] = response.data.map(
    (task: any): ExtractedTask => ({
      id: task.id,
      title: task.title,
      projectId: task.project_id,
      description: task.description,
      assigneeId: task.user_id,
      dueDate: task.due_date,
      confirmed: false,
      memberReady: false,
      purpose_id: task.purpose_id,
      sprint_id: task.sprint_id,
      status: task.status,
    }),
  );

  return refined_response.find((t) => t.id === id);
}

export async function setExtractedAssignee(
  id: number,
  assigneeId: number,
  project_id: number
): Promise<ExtractedTask> {
  const task = await findTask(assigneeId, id, project_id);
  if (!task) {
    return fail('Extracted task not found.');
  }

  task.assigneeId = assigneeId;
  return respond(task);
}

export async function setExtractedConfirmed(user_id: number, id: number, confirmed: boolean, project_id: number): Promise<void> {
  const task = await findTask(user_id, id, project_id);
  if (!task) return fail('Extracted task not found.');
  task.confirmed = confirmed;
  task.memberReady = confirmed;
  if (confirmed) {
    const response = await axios.post(`${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${id}/promote`);
    if (!response.data.success) {
      return fail(response.data.message || 'Failed to promote extracted task.');
    }
  }
}

export function confirmAllExtracted(projectIds: ProjectId[]): Promise<number> {
  const pending = db.extractedTasks.filter((t) => projectIds.includes(t.projectId) && !t.confirmed);
  pending.forEach((t) => {
    t.confirmed = true;
  });
  const readyAndConfirmed = db.extractedTasks.filter((t) => t.confirmed && t.memberReady);
  for (const rc of readyAndConfirmed) {
    const idx = db.extractedTasks.findIndex((t) => t.id === rc.id);
    if (idx !== -1) {
      db.extractedTasks.splice(idx, 1);
    }
  }
  return respond(pending.length);
}

export async function setMemberReady(user_id: number, id: number, ready: boolean, project_id: number): Promise<ExtractedTask> {
  const task = await findTask(user_id, id, project_id);
  if (!task) return fail('Extracted task not found.');
  task.memberReady = ready;
  if (task.confirmed && ready) {
    const idx = db.extractedTasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      db.extractedTasks.splice(idx, 1);
    }
  }
  return respond(task);
}

export async function setExtractedDueDate(user_id: number, id: number, dueDate: string | null, project_id: number): Promise<ExtractedTask> {
  const task = await findTask(user_id, id, project_id);
  if (!task) return fail('Extracted task not found.');
  task.dueDate = dueDate;
  return respond(task);
}

export interface UpdateExtractedTaskInput {
  id: number;
  title?: string;
  description?: string;
  assigneeId?: string | null;
  dueDate?: string | null;
}

export async function updateExtractedTask(
  id: number,
  updates: Partial<Pick<ExtractedTask, 'title' | 'description' | 'assigneeId' | 'dueDate' | 'purpose_id' | 'sprint_id'>>,
  project_id: number,
  user_id: number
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
  if (updates.purpose_id !== undefined) {
    task.purpose_id = updates.purpose_id;
  }
  if (updates.sprint_id !== undefined) {
    task.sprint_id = updates.sprint_id;
  }

  // Tam: No need to return fail here since in editExtractedTask, we already handle the failure case and return a proper error message.
  await editExtractedTask(user_id, project_id, task);
}

export async function discardExtractedTask(user_id: number, project_id: number, task_id: number): Promise<any> {
  const response = await axios.delete(`${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${task_id}`);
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

export async function listFeedback(user_id: number, project_id: number): Promise<DivisionFeedback[]> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/feedbacks`);
  const refined_response: DivisionFeedback[] = response.data.map((feedback: any) => ({
    id: feedback.id,
    memberId: feedback.requester_id,
    status: "",
    note: feedback.member_feedback,
    reply: feedback.manager_feedback,
    taskId: feedback.task_id,
  }));
  return refined_response;
}

export async function replyFeedback(user_id: number, project_id: number, assignment_feedback_id: number, payload: ReplyDivisionFeedbackPayload): Promise<void> {
  const response = await axios.post(`${API_URL}/${user_id}/projects/${project_id}/feedbacks/${assignment_feedback_id}/reply`, {
    manager_feedback: payload.reply,
    status: 'resent'
  });
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to reply to feedback.');
  }
}

export function acceptFeedback(id: number): Promise<void> {
  const item = db.divisionFeedback.find((f) => f.id === id);
  if (item) item.status = 'adjustment_accepted';
  return respond(undefined);
}

export async function extractTaskRequest(user_id: number, server_id: number): Promise<any> {
  const response = await axios.post(
    `${API_URL}/${user_id}/projects/${server_id}/extracted-tasks`,
  );
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to extract tasks from the project.');
  }
}

export async function editExtractedTask(user_id: number, project_id: number, task: ExtractedTask): Promise<any> {
  const refined_task = {
    id: task.id,
    title: task.title,
    description: task.description,
    user_id: task.assigneeId,
    due_date: task.dueDate,
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
  }
  const response = await axios.post(
    `${API_URL}/${user_id}/projects/${project_id}/extracted-tasks/${task.id}`,
    refined_task
  );
  if (!response.data.success) {
    return fail(response.data.message || 'Failed to edit extracted task.');
  }
}
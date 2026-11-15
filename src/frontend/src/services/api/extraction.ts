import { db } from '@/services/mock';
import type {
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  ProjectId,
  SummaryRequest,
  SummarySettings,
  Task,
} from '@/types';
import { fail, respond } from './client';
import { notifyTaskConfirmed, notifyTaskPromoted } from './inbox';
const API_URL = 'http://localhost:8000/api';
import axios from 'axios';

export async function listExtractedTasks(project_id: number): Promise<ExtractedTask[]> {
  const response = await axios.get(`${API_URL}/task/auto-extract/${project_id}`);
  console.log('listExtractedTasks response:', response.data);
  const refined_response = response.data.map((task: any) => ({
    id: task.id,
    projectId: task.project_id,
    description: task.description,
    assigneeId: task.user_id,
    dueDate: task.due_date,
    confirmed: false,
    memberReady: false,
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
  }));
  console.log('refined_response:', refined_response);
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

function findTask(id: number): ExtractedTask | undefined {
  return db.extractedTasks.find((task) => task.id === id);
}

function promoteToBoard(ext: ExtractedTask) {
  const newTask: Task = {
    id: `TASK-${Date.now().toString().slice(-4)}`,
    projectId: ext.projectId,
    description: ext.description,
    assigneeId: ext.assigneeId ?? 'u_tam',
    status: 'todo',
    dueDate: ext.dueDate ?? '2026-10-25',
    purpose: 'Extracted task',
    sprint: 'Sprint 2',
    isPersonal: false,
    parentId: null,
    childId: null,
  };
  db.tasks.unshift(newTask);
  notifyTaskPromoted(ext.id, newTask.id);
}

export function setExtractedAssignee(
  id: number,
  assigneeId: string | null,
): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.assigneeId = assigneeId;
  return respond(task);
}

export function setExtractedConfirmed(id: number, confirmed: boolean): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.confirmed = confirmed;
  if (confirmed) notifyTaskConfirmed(task);
  if (confirmed && task.memberReady) {
    const idx = db.extractedTasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      promoteToBoard(task);
      db.extractedTasks.splice(idx, 1);
    }
  }
  return respond(task);
}

export function confirmAllExtracted(projectIds: ProjectId[]): Promise<number> {
  const pending = db.extractedTasks.filter((t) => projectIds.includes(t.projectId) && !t.confirmed);
  pending.forEach((t) => {
    t.confirmed = true;
    notifyTaskConfirmed(t);
  });
  const readyAndConfirmed = db.extractedTasks.filter((t) => t.confirmed && t.memberReady);
  for (const rc of readyAndConfirmed) {
    const idx = db.extractedTasks.findIndex((t) => t.id === rc.id);
    if (idx !== -1) {
      promoteToBoard(rc);
      db.extractedTasks.splice(idx, 1);
    }
  }
  return respond(pending.length);
}

export function setMemberReady(id: number, ready: boolean): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.memberReady = ready;
  if (task.confirmed && ready) {
    const idx = db.extractedTasks.findIndex((t) => t.id === id);
    if (idx !== -1) {
      promoteToBoard(task);
      db.extractedTasks.splice(idx, 1);
    }
  }
  return respond(task);
}

export function setExtractedDueDate(id: number, dueDate: string | null): Promise<ExtractedTask> {
  const task = findTask(id);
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

export function updateExtractedTask(
  id: number,
  updates: Partial<Pick<ExtractedTask, 'description' | 'assigneeId' | 'dueDate'>>,
): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  if (updates.description !== undefined) {
    task.description = updates.description.trim();
  }
  if (updates.assigneeId !== undefined) {
    task.assigneeId = updates.assigneeId;
  }
  if (updates.dueDate !== undefined) {
    task.dueDate = updates.dueDate;
  }
  return respond(task);
}

export function discardExtractedTask(id: number): Promise<void> {
  const idx = db.extractedTasks.findIndex((t) => t.id === id);
  if (idx !== -1) {
    db.extractedTasks.splice(idx, 1);
  }
  return respond(undefined);
}

export type Scenario6Key = 'flow_a' | 'alt_1' | 'alt_2';

export const SCENARIO_6_PRESETS: Record<Scenario6Key, ExtractedTask[]> = {
  flow_a: [
    {
      id: 1,
      projectId: 'CS300_Project',
      description:
        'Summarize key findings from the 5 student interviews in Section 3.2 of the Overleaf report.',
      assigneeId: 'u_phat',
      dueDate: '2026-10-17',
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 2,
      projectId: 'CS300_Project',
      description:
        'Check layout responsiveness, navigation flow, and task board columns across desktop and tablet.',
      assigneeId: 'u_anh',
      dueDate: '2026-10-17',
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 3,
      projectId: 'CS300_Project',
      description:
        'Define strict JSON schema prompt for extracting task titles, descriptions, assignees, and deadlines.',
      assigneeId: 'u_anh',
      dueDate: '2026-10-18',
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 4,
      projectId: 'CS300_Project',
      description:
        'Configure the 4-stage workflow board and add the Discord and Telegram bot tokens to the repository secrets.',
      assigneeId: 'u_hau',
      dueDate: '2026-10-18',
      confirmed: true,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 5,
      projectId: 'CS300_Project',
      description:
        'Compare JSON validity and latency of local Qwen2.5-7B against Gemini 1.5 Flash.',
      assigneeId: 'u_tam',
      dueDate: '2026-10-20',
      confirmed: true,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 6,
      projectId: 'AI_Research_Lab',
      description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
      assigneeId: 'u_tam',
      dueDate: '2026-10-18',
      confirmed: true,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 7,
      projectId: 'AI_Research_Lab',
      description:
        'Profile response times and request queue drops across 50 concurrent JSON extractions.',
      assigneeId: 'u_tam',
      dueDate: '2026-10-22',
      confirmed: true,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
  ],
  alt_1: [
    {
      id: 8,
      projectId: 'CS300_Project',
      description:
        'Webhook parser throws intermittent JSON decoding error on multiline payload. Needs urgent patch.',
      assigneeId: null,
      dueDate: '2026-10-19',
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 9,
      projectId: 'CS300_Project',
      description:
        'Document OpenAPI schema endpoints and sample cURL requests for backend developers.',
      assigneeId: 'u_anh',
      dueDate: null,
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 10,
      projectId: 'CS300_Project',
      description:
        'Ensure local test runners can reach the private staging database without gateway timeout.',
      assigneeId: null,
      dueDate: null,
      confirmed: false,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
    {
      id: 11,
      projectId: 'AI_Research_Lab',
      description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
      assigneeId: 'u_tam',
      dueDate: '2026-10-18',
      confirmed: true,
      memberReady: false,
      purpose_id: null,
      sprint_id: null,
    },
  ],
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

export function listFeedback(): Promise<DivisionFeedback[]> {
  return respond(db.divisionFeedback);
}

export function acceptFeedback(id: number): Promise<void> {
  const item = db.divisionFeedback.find((f) => f.id === id);
  if (item) item.status = 'adjustment_accepted';
  return respond(undefined);
}

/** A member asks the manager to change the deadline or scope of their tasks (Mode 2). */
export function submitFeedback(memberId: string, note: string): Promise<DivisionFeedback> {
  const item: DivisionFeedback = {
    id: `fb-${db.divisionFeedback.length + 1}`,
    memberId,
    status: 'adjustment_requested',
    note,
  };
  db.divisionFeedback.push(item);
  return respond(item);
}

export async function extractTaskRequest(server_id: number): Promise<any> {
  const response = await axios.post(
    `${API_URL}/task/auto-extract/${server_id}`
  );

  console.log('extractTaskRequest response:', response.data);
  return response.data;
}
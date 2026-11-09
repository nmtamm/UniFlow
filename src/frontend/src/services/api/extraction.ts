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

export function listExtractedTasks(): Promise<ExtractedTask[]> {
  return respond(db.extractedTasks);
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

function findTask(id: string): ExtractedTask | undefined {
  return db.extractedTasks.find((t) => t.id === id);
}

function promoteToBoard(ext: ExtractedTask) {
  const newTask: Task = {
    id: `TASK-${Date.now().toString().slice(-4)}`,
    projectId: ext.projectId,
    title: ext.title,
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
  id: string,
  assigneeId: string | null,
): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.assigneeId = assigneeId;
  return respond(task);
}

export function setExtractedConfirmed(id: string, confirmed: boolean): Promise<ExtractedTask> {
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

/** Assigns every extracted task in scope to the member the AI ranked highest. */
export function autoAssignExtracted(projectIds: ProjectId[]): Promise<void> {
  for (const task of db.extractedTasks) {
    if (projectIds.includes(task.projectId)) task.assigneeId = task.recommendedAssigneeId;
  }
  return respond(undefined);
}

export function setMemberReady(id: string, ready: boolean): Promise<ExtractedTask> {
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

export function setExtractedDueDate(id: string, dueDate: string | null): Promise<ExtractedTask> {
  const task = findTask(id);
  if (!task) return fail('Extracted task not found.');
  task.dueDate = dueDate;
  return respond(task);
}

export interface UpdateExtractedTaskInput {
  id: string;
  title?: string;
  description?: string;
  assigneeId?: string | null;
  dueDate?: string | null;
}

export function updateExtractedTask(
  id: string,
  updates: Partial<Pick<ExtractedTask, 'title' | 'description' | 'assigneeId' | 'dueDate'>>,
): Promise<ExtractedTask> {
  const task = findTask(id);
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
  return respond(task);
}

export function discardExtractedTask(id: string): Promise<void> {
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
      id: 'ext-1',
      projectId: 'CS300_Project',
      title: 'Write User Interview section in PA0 report',
      description:
        'Summarize key findings from the 5 student interviews in Section 3.2 of the Overleaf report.',
      assigneeId: 'u_phat',
      recommendedAssigneeId: 'u_phat',
      fitScore: 98,
      dueDate: '2026-10-17',
      rationale: 'Highest qualitative research & interview synthesis score (98%).',
      candidates: [
        { memberId: 'u_phat', fit: 98 },
        { memberId: 'u_anh', fit: 82 },
        { memberId: 'u_tam', fit: 76 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-2',
      projectId: 'CS300_Project',
      title: 'Review interactive prototype HTML draft',
      description:
        'Check layout responsiveness, navigation flow, and task board columns across desktop and tablet.',
      assigneeId: 'u_anh',
      recommendedAssigneeId: 'u_anh',
      fitScore: 94,
      dueDate: '2026-10-17',
      rationale: 'Tuan Anh leads UI verification and accessibility checks (94%).',
      candidates: [
        { memberId: 'u_anh', fit: 94 },
        { memberId: 'u_chuong', fit: 88 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-3',
      projectId: 'CS300_Project',
      title: 'Design task extraction prompt for Gemini and Qwen',
      description:
        'Define strict JSON schema prompt for extracting task titles, descriptions, assignees, and deadlines.',
      assigneeId: 'u_anh',
      recommendedAssigneeId: 'u_anh',
      fitScore: 95,
      dueDate: '2026-10-18',
      rationale: 'Directly volunteered in #general and owns prompt schema testing.',
      candidates: [
        { memberId: 'u_anh', fit: 95 },
        { memberId: 'u_tam', fit: 91 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-4',
      projectId: 'CS300_Project',
      title: 'Set up PA1 sprint board & repository secrets',
      description:
        'Configure the 4-stage workflow board and add the Discord and Telegram bot tokens to the repository secrets.',
      assigneeId: 'u_hau',
      recommendedAssigneeId: 'u_hau',
      fitScore: 95,
      dueDate: '2026-10-18',
      rationale: 'Owns repository setup and DevOps secret handling.',
      candidates: [
        { memberId: 'u_hau', fit: 95 },
        { memberId: 'u_chuong', fit: 80 },
      ],
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'ext-5',
      projectId: 'CS300_Project',
      title: 'Benchmark Qwen2.5-7B on task extraction dataset',
      description:
        'Compare JSON validity and latency of local Qwen2.5-7B against Gemini 1.5 Flash.',
      assigneeId: 'u_tam',
      recommendedAssigneeId: 'u_tam',
      fitScore: 96,
      dueDate: '2026-10-20',
      rationale: 'Leads local LLM evaluation for the project.',
      candidates: [
        { memberId: 'u_tam', fit: 96 },
        { memberId: 'u_anh', fit: 85 },
      ],
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'ext-lab-1',
      projectId: 'AI_Research_Lab',
      title: 'Curate Vietnamese dialogue dataset for fine-tuning',
      description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
      assigneeId: 'u_tam',
      recommendedAssigneeId: 'u_tam',
      fitScore: 97,
      dueDate: '2026-10-18',
      rationale: 'Tam leads data curation and tokenization benchmarks in AI Research Lab.',
      candidates: [
        { memberId: 'u_tam', fit: 97 },
        { memberId: 'u_anh', fit: 84 },
      ],
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'ext-lab-2',
      projectId: 'AI_Research_Lab',
      title: 'Benchmark Colab ngrok tunnel latency for local Qwen inference',
      description:
        'Profile response times and request queue drops across 50 concurrent JSON extractions.',
      assigneeId: 'u_tam',
      recommendedAssigneeId: 'u_tam',
      fitScore: 94,
      dueDate: '2026-10-22',
      rationale: 'Experienced with local endpoint tunnel setup and latency testing.',
      candidates: [{ memberId: 'u_tam', fit: 94 }],
      confirmed: true,
      memberReady: false,
    },
  ],
  alt_1: [
    {
      id: 'ext-ambig-1',
      projectId: 'CS300_Project',
      title: 'Refactor Discord webhook parser for multiline payloads',
      description:
        'Webhook parser throws intermittent JSON decoding error on multiline payload. Needs urgent patch.',
      assigneeId: null,
      recommendedAssigneeId: 'u_hau',
      fitScore: 88,
      dueDate: '2026-10-19',
      rationale: 'Discussed in #general without explicit @mention. Candidate match 88%.',
      candidates: [
        { memberId: 'u_hau', fit: 88 },
        { memberId: 'u_anh', fit: 74 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-ambig-2',
      projectId: 'CS300_Project',
      title: 'Draft OpenAPI specification for task extraction endpoints',
      description:
        'Document OpenAPI schema endpoints and sample cURL requests for backend developers.',
      assigneeId: 'u_anh',
      recommendedAssigneeId: 'u_anh',
      fitScore: 92,
      dueDate: null,
      rationale: 'Tuan Anh agreed in chat, but no due date was specified in conversation.',
      candidates: [
        { memberId: 'u_anh', fit: 92 },
        { memberId: 'u_chuong', fit: 80 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-ambig-3',
      projectId: 'CS300_Project',
      title: 'Verify tailscale subnet route for SQL Server testbed',
      description:
        'Ensure local test runners can reach the private staging database without gateway timeout.',
      assigneeId: null,
      recommendedAssigneeId: 'u_hau',
      fitScore: 90,
      dueDate: null,
      rationale: 'Chore raised during architecture sync without assigned owner or deadline.',
      candidates: [
        { memberId: 'u_hau', fit: 90 },
        { memberId: 'u_tam', fit: 81 },
      ],
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ext-lab-1',
      projectId: 'AI_Research_Lab',
      title: 'Curate Vietnamese dialogue dataset for fine-tuning',
      description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
      assigneeId: 'u_tam',
      recommendedAssigneeId: 'u_tam',
      fitScore: 97,
      dueDate: '2026-10-18',
      rationale: 'Tam leads data curation and tokenization benchmarks in AI Research Lab.',
      candidates: [
        { memberId: 'u_tam', fit: 97 },
        { memberId: 'u_anh', fit: 84 },
      ],
      confirmed: true,
      memberReady: false,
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

export function acceptFeedback(id: string): Promise<void> {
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

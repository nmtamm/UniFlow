// Sample data ported from UI_prototype_v1.html. Used exclusively by tests.
// Google Calendar mentions were removed: that integration was dropped (Weekly Report 2).

import { avatarColorFor, initialsFor } from '@/utils/account';
import type {
  AppNotification,
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  Member,
  Project,
  ProjectId,
  Role,
  InboxItem,
  SummarySettings,
  Task,
  TaskFeedback,
} from '@/types';

/** Every sample account signs in with this password until it is changed. */
export const DEMO_PASSWORD = '123456';

export const PURPOSES = [
  'AI & LLM Pipeline',
  'UI/UX & Frontend',
  'Documentation & Report',
  'DevOps & Infrastructure',
];

export const members: (Member & Record<string, unknown>)[] = [
  {
    id: 7,
    name: 'Minh Tam',
    fullName: 'Nguyen Minh Tam',
    email: 'minhtam24125042@student.hcmus.edu.vn',
    handle: '@minhtam_lead',
    initials: initialsFor('Nguyen Minh Tam'),
    avatarColor: avatarColorFor('nmtam'),
    focus: 'Manager',
    skills: ['LLM Benchmark', 'LaTeX'],
    strongPurposes: [],
    velocity: 98,
    skillFit: 96,
    defaultRole: 'manager',
  },
  {
    id: 8,
    name: 'Tuan Anh',
    fullName: 'Doan Tuan Anh',
    email: 'tuananh24125002@student.hcmus.edu.vn',
    handle: '@tuananh_qa',
    initials: initialsFor('Doan Tuan Anh'),
    avatarColor: avatarColorFor('dtanh'),
    focus: 'QA',
    skills: ['Prompt Design', 'QA Audit'],
    strongPurposes: ['AI & LLM Pipeline'],
    velocity: 91,
    skillFit: 94,
    defaultRole: 'member',
  },
  {
    id: 9,
    name: 'Hung Phat',
    fullName: 'Hoang Duc Hung Phat',
    email: 'hungphat24125016@student.hcmus.edu.vn',
    handle: '@hungphat_hci',
    initials: initialsFor('Hoang Duc Hung Phat'),
    avatarColor: avatarColorFor('hdhphat'),
    focus: 'HCI',
    skills: ['User Interviews', 'Langfuse'],
    strongPurposes: ['Documentation & Report'],
    velocity: 95,
    skillFit: 98,
    defaultRole: 'member',
  },
  {
    id: 10,
    name: 'Chanh Chuong',
    fullName: 'Nguyen Chanh Chuong',
    email: 'chuong24125005@student.hcmus.edu.vn',
    handle: '@chuong_fe',
    initials: initialsFor('Nguyen Chanh Chuong'),
    avatarColor: avatarColorFor('ncchuong'),
    focus: 'UI',
    skills: ['HTML/CSS Clay', 'Prototyping'],
    strongPurposes: ['UI/UX & Frontend'],
    velocity: 94,
    skillFit: 97,
    defaultRole: 'member',
  },
  {
    id: 11,
    name: 'Trung Hau',
    fullName: 'Tran Trung Hau',
    email: 'trunghau24125055@student.hcmus.edu.vn',
    handle: '@trunghau_devops',
    initials: initialsFor('Tran Trung Hau'),
    avatarColor: avatarColorFor('tthau'),
    focus: 'DevOps',
    skills: ['CI/CD', 'Repo Secrets'],
    strongPurposes: ['DevOps & Infrastructure'],
    velocity: 93,
    skillFit: 95,
    defaultRole: 'member',
  },
];

export const projects: Project[] = [
  {
    id: 1,
    name: 'CS300_Project',
    shortName: 'CS300',
    platform: 'Discord',
    channel: '#general',
    description: 'Course milestones, PA0 documentation, and prototype development',
    purposes: PURPOSES,
    tone: 'klein',
  },
  {
    id: 2,
    name: 'AI_Research_Lab',
    shortName: 'AI',
    platform: 'Telegram',
    channel: 'AI Lab group',
    description: 'Vietnamese dialogue dataset curation and LoRA fine-tuning benchmarks',
    purposes: PURPOSES,
    tone: 'purple',
  },
];

/** Which members belong to which project. */
export const projectMembers: Record<ProjectId, number[]> = {
  1: [7, 8, 9, 10, 11],
  2: [7, 8],
};

/** Member roles per project. Tam is manager in CS300_Project and member in AI_Research_Lab. */
export const projectRoles: Record<ProjectId, Record<number, Role>> = {
  1: {
    7: 'manager',
    8: 'member',
    9: 'member',
    10: 'member',
    11: 'member',
  },
  2: {
    7: 'member',
    8: 'manager',
  },
};

function task(
  t: Omit<Task, 'sprint' | 'isPersonal' | 'parentId' | 'childId' | 'sprint_id' | 'purpose_id'> & Partial<Task>,
): Task {
  return { sprint: null, isPersonal: false, parentId: null, childId: null, sprint_id: null, purpose_id: null, ...t };
}

export const tasks: Task[] = [
  task({
    id: 101,
    projectId: 1,
    title: 'Write Discord bot integration spec',
    description:
      'Define event listeners, slash commands, and message crawl rate-limit handling for the Discord bot.',
    assigneeId: 8,
    status: 'on-going',
    dueDate: '2026-10-17',
    purpose: 'AI & LLM Pipeline',
    assignedDate: '2026-10-10',
  }),
  task({
    id: 102,
    projectId: 1,
    title: 'Write User Interview section in PA0 report',
    description:
      'Draft Section 3.2 covering interview methodology and qualitative synthesis in Overleaf.',
    assigneeId: 9,
    status: 'in-review',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
    childId: 1030,
    assignedDate: '2026-10-10',
  }),
  task({
    id: 1030,
    projectId: 1,
    title: '[Rework] Add quantitative pain-point frequency table to Interview section',
    description:
      'Rework requested by Manager on TASK-102: include breakdown table of N=19 survey respondents alongside quotes.',
    assigneeId: 9,
    status: 'on-going',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
    parentId: 102,
    assignedDate: '2026-10-17',
  }),
  task({
    id: 103,
    projectId: 1,
    title: 'Design task extraction prompt for Gemini & Qwen',
    description:
      'Craft system prompt to extract task descriptions, assignees, and dates without hallucinating deadlines.',
    assigneeId: 8,
    status: 'on-going',
    dueDate: '2026-10-18',
    purpose: 'AI & LLM Pipeline',
    assignedDate: '2026-10-11',
  }),
  task({
    id: 104,
    projectId: 1,
    title: 'Review interactive prototype HTML draft',
    description:
      'Verify responsive layout, 4-stage Kanban board, and role-based views in prototype-clay.html.',
    assigneeId: 8,
    status: 'to-do',
    dueDate: '2026-10-18',
    purpose: 'UI/UX & Frontend',
    assignedDate: '2026-10-11',
  }),
  task({
    id: 105,
    projectId: 1,
    title: 'Draft Tools Setup section for PA0',
    description:
      'Document Discord, Telegram, GitHub, and Overleaf workflow setup for PA0 submission.',
    assigneeId: 10,
    status: 'in-review',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
    assignedDate: '2026-10-10',
  }),
  task({
    id: 106,
    projectId: 1,
    title: 'LLM evaluation: Qwen2.5-7B on local inference',
    description: 'Benchmark token latency and JSON accuracy across 100 multi-turn chat logs.',
    assigneeId: 7,
    status: 'on-going',
    dueDate: '2026-10-20',
    purpose: 'AI & LLM Pipeline',
    assignedDate: '2026-10-11',
  }),
  task({
    id: 107,
    projectId: 1,
    title: 'Configure CI/CD pipeline & bot token secrets',
    description:
      'Store the Discord and Telegram bot tokens as repository secrets and set up automated build verification.',
    assigneeId: 11,
    status: 'to-do',
    dueDate: '2026-10-19',
    purpose: 'DevOps & Infrastructure',
    assignedDate: '2026-10-12',
  }),
  task({
    id: 108,
    projectId: 1,
    title: 'Build report export module (PDF + LaTeX + Markdown)',
    description: 'Allow one-click export of sprint velocity and parent-child rework metrics.',
    assigneeId: 10,
    status: 'to-do',
    dueDate: '2026-10-23',
    purpose: 'UI/UX & Frontend',
    assignedDate: '2026-10-12',
  }),
  task({
    id: 109,
    projectId: 1,
    title: 'Set up GitHub repository structure & branch rules',
    description: 'Initialize monorepo structure and branch protection for Group 3.',
    assigneeId: 11,
    status: 'done',
    dueDate: '2026-10-14',
    purpose: 'DevOps & Infrastructure',
    assignedDate: '2026-10-10',
  }),
  task({
    id: 110,
    projectId: 1,
    title: 'Conduct user survey (N=19 responses)',
    description: 'Collect student survey responses on group project coordination challenges.',
    assigneeId: 7,
    status: 'done',
    dueDate: '2026-10-12',
    purpose: 'Documentation & Report',
    assignedDate: '2026-10-10',
  }),
  task({
    id: 201,
    projectId: 2,
    title: 'Curate Vietnamese dialogue dataset for fine-tuning',
    description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
    assigneeId: 7,
    status: 'on-going',
    dueDate: '2026-10-18',
    purpose: 'AI & LLM Pipeline',
    assignedDate: '2026-10-11',
  }),
  task({
    id: 202,
    projectId: 2,
    title: 'Evaluate LoRA rank hyperparameters on Qwen2.5',
    description: 'Compare r=8 vs r=16 adapter convergence on Vietnamese action-item extraction.',
    assigneeId: 8,
    status: 'to-do',
    dueDate: '2026-10-21',
    purpose: 'AI & LLM Pipeline',
    assignedDate: '2026-10-12',
  }),
];

export const extractedTasks: ExtractedTask[] = [
  {
    id: 1,
    projectId: 1,
    title: 'Write User Interview section in PA0 report',
    description:
      'Summarize key findings from the 5 student interviews in Section 3.2 of the Overleaf report.',
    assigneeId: 9,
    dueDate: '2026-10-17',
    confirmed: false,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 2,
    projectId: 1,
    title: 'Review interactive prototype HTML draft',
    description:
      'Check layout responsiveness, navigation flow, and task board columns across desktop and tablet.',
    assigneeId: 8,
    dueDate: '2026-10-17',
    confirmed: false,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 3,
    projectId: 1,
    title: 'Design task extraction prompt for Gemini and Qwen',
    description:
      'Define strict JSON schema prompt for extracting task titles, descriptions, assignees, and deadlines.',
    assigneeId: 8,
    dueDate: '2026-10-18',
    confirmed: false,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 4,
    projectId: 1,
    title: 'Set up PA1 sprint board & repository secrets',
    description:
      'Configure the 4-stage workflow board and add the Discord and Telegram bot tokens to the repository secrets.',
    assigneeId: 11,
    dueDate: '2026-10-18',
    confirmed: true,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 5,
    projectId: 1,
    title: 'Benchmark Qwen2.5-7B on task extraction dataset',
    description: 'Compare JSON validity and latency of local Qwen2.5-7B against Gemini 1.5 Flash.',
    assigneeId: 7,
    dueDate: '2026-10-20',
    confirmed: true,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 6,
    projectId: 2,
    title: 'Curate Vietnamese dialogue dataset for fine-tuning',
    description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
    assigneeId: 7,
    dueDate: '2026-10-18',
    confirmed: true,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
  {
    id: 7,
    projectId: 2,
    title: 'Benchmark Colab ngrok tunnel latency for local Qwen inference',
    description:
      'Profile response times and request queue drops across 50 concurrent JSON extractions.',
    assigneeId: 7,
    dueDate: '2026-10-22',
    confirmed: true,
    status: null,
    purpose_id: null,
    sprint_id: null,
    memberReady: false,
  },
];

export const summarySettings: Record<ProjectId, SummarySettings> = {
  1: { cooldownMinutes: 30, minNewMessages: 10 },
  2: { cooldownMinutes: 60, minNewMessages: 5 },
};

export const summaries: Record<ProjectId, ConversationSummary> = {
  1: {
    model: 'Gemini 1.5 Flash',
    tokensUsed: 1860,
    text: 'Incremental synthesis from Discord **#general** (28 messages analyzed): The engineering team held an end-to-end technical review for **UniFlow**. **Tam** and **Phat** finalized the system architecture specification, formally adopting the updated **Development View 1** diagram for Section 3.2.1 to cleanly isolate FastAPI domain services from Discord and Telegram adapter layers. **Trung Hau** verified the Docker Compose local cluster and validated SQL Server relational schema migrations over the Tailscale VPN. **Chuong** demonstrated the React 18 Kanban board with Zustand-powered drag-and-drop state animations across all 4 column lifecycles. All 5 active contributors confirmed readiness for the Sprint 1 milestone submission.',
    bufferedMessages: 28,
    channel: '#general',
    latestSummarizationTime: '2026-10-21 14:30',
    keyDecisions: [
      "Adopted Tam's simplified Development View 1 diagram for Section 3.2.1 modular documentation.",
      'Configured Gemini 1.5 Flash as primary extraction engine with Qwen2.5-7B (Colab/ngrok) as resilient fallback.',
      'Standardized relational persistence on Microsoft SQL Server via ODBC Driver 18 with Cloudflare R2 object storage.',
      'Implemented Zustand-based state store for seamless Kanban drag-and-drop task progression.',
      'Established 2-hour gesture responsiveness tracking SLA with automatic manager check-in prompts.',
    ],
    unresolvedIssues: [
      'Monitor Discord Gateway crawl rate limits when processing historical backlogs exceeding 200 messages.',
      'Check GPU VRAM headroom and ngrok tunnel persistence for secondary local Qwen2.5-7B instance.',
      'Resolve duplicate BibTeX citation warnings in PA0 Overleaf draft before final PDF export.',
    ],
    isNew: false,
  },
  2: {
    model: 'Qwen2.5-7B',
    tokensUsed: 1420,
    text: 'Incremental synthesis from Telegram **AI Lab group** (18 messages analyzed): The research subgroup concluded data preparation for domain adaptation fine-tuning. **Tam** completed text sanitation and deduplication across 12,400 bilingual dialogue pairs, while **Tuan Anh** benchmarked LoRA hyperparameter grids (rank $r \\in \\{8, 16, 32\\}$) with bfloat16 mixed precision on an RTX 4090 host. The team selected $r=16$, $\\alpha=32$ with a target learning rate of $2 \\times 10^{-4}$ for the upcoming overnight training run.',
    bufferedMessages: 18,
    channel: 'AI Lab group',
    latestSummarizationTime: '2026-10-22 09:15',
    keyDecisions: [
      'Curated and deduplicated Telegram dialogue dataset (12.4k bilingual conversational turns).',
      'Selected LoRA rank r=16, alpha=32 with bfloat16 mixed precision for Qwen2.5-7B fine-tuning.',
      'Configured gradient accumulation steps to 4 to stay within 24GB VRAM ceiling.',
      'Scheduled checkpoint export to Cloudflare R2 bucket upon training completion.',
    ],
    unresolvedIssues: [
      'Verify host workstation thermal stability during continuous 12-hour training run.',
      'Prepare automated BLEU/ROUGE evaluation harness for fine-tuned checkpoints.',
    ],
    isNew: false,
  },
};

export const divisionFeedback: DivisionFeedback[] = [
  {
    id: 1,
    memberId: 7,
    status: 'confirmed',
    note: 'Confirmed 2 assigned tasks: Qwen2.5-7B benchmark & LaTeX compile check.',
  },
  {
    id: 2,
    memberId: 9,
    status: 'confirmed',
    note: 'Confirmed Section 3.2 User Interviews. Will submit to Review tonight.',
  },
  {
    id: 3,
    memberId: 8,
    status: 'adjustment_requested',
    note: 'Requesting +3h extension on prototype HTML review due to Friday afternoon lab.',
  },
];

export const notifications: AppNotification[] = [
  {
    id: 1,
    type: 'warn',
    unread: true,
    title: 'Inactivity check-in required',
    body: 'No activity detected on "Review interactive prototype HTML draft" (assigned to Tuan Anh 2h ago). Confirm if working.',
    user_id: 7,
    project_id: 1,
    task_id: null,
    time: 'Just now',
  },
  {
    id: 2,
    type: 'info',
    unread: true,
    title: 'Role confirmation pending after crawl',
    body: 'Discord #general crawl completed (148 messages). Confirm Manager & Member roles for 5 participants.',
    user_id: 7,
    project_id: 1,
    task_id: null,
    time: '12 mins ago',
  },
  {
    id: 3,
    type: 'warn',
    unread: true,
    title: 'Rework task created (parent: TASK-102)',
    body: 'Manager requested rework on "Write User Interview section". Child task TASK-102-R1 created.',
    user_id: 7,
    project_id: 1,
    task_id: null,
    time: '35 mins ago',
  },
  {
    id: 4,
    type: 'success',
    unread: true,
    title: 'Scheduled sync & summary ready',
    body: '5 tasks extracted with concise descriptions from CS300_Project.',
    user_id: 7,
    project_id: 1,
    task_id: null,
    time: '1 hour ago',
  },
];

// Task notifications come from Task extraction: the assignee gets one when the manager confirms.
export const taskFeedback: TaskFeedback[] = [
  {
    id: 1,
    taskId: 4,
    projectId: 1,
    fromId: 11,
    reason: 'scope',
    message:
      'I need admin access to the GitHub repository to add the bot token secrets. Without it I can only set up the board.',
    proposedDueDate: null,
    status: 'open',
    reply: null,
  },
  {
    id: 2,
    taskId: 6,
    projectId: 2,
    fromId: 7,
    reason: 'deadline',
    message: 'Cleaning 2,500 threads takes longer than expected. Two more days would be enough.',
    proposedDueDate: '2026-10-20',
    status: 'open',
    reply: null,
  },
];

export const inbox: InboxItem[] = [
  {
    id: 1,
    kind: 'feedback',
    recipientId: 7,
    projectId: 1,
    taskId: 4,
    feedbackId: 1,
    createdAt: '2026-10-17T10:05',
    unread: true,
  },
  {
    id: 2,
    kind: 'feedback',
    recipientId: 8,
    projectId: 2,
    taskId: 6,
    feedbackId: 2,
    createdAt: '2026-10-17T08:30',
    unread: true,
  },
  {
    id: 3,
    kind: 'task',
    recipientId: 7,
    projectId: 2,
    taskId: 6,
    event: 'assigned',
    actorId: 8,
    note: null,
    createdAt: '2026-10-16T17:20',
    unread: false,
  },
  {
    id: 4,
    kind: 'task',
    recipientId: 7,
    projectId: 2,
    taskId: 7,
    event: 'assigned',
    actorId: 8,
    note: null,
    createdAt: '2026-10-16T17:21',
    unread: true,
  },
  {
    id: 5,
    kind: 'task',
    recipientId: 11,
    projectId: 1,
    taskId: 4,
    event: 'assigned',
    actorId: 7,
    note: null,
    createdAt: '2026-10-16T15:00',
    unread: false,
  },
];

/** Tasks whose assignee has not reacted since assignment (gesture tracking). */
export const pendingCheckIns: Array<{ taskId: number; memberId: number; assignedAgo: string }> = [
  { taskId: 104, memberId: 8, assignedAgo: '2 hours ago' },
];

export const crawlParticipants: Array<{ memberId: number; note: string }> = [
  { memberId: 7, note: 'Initiated sprint & assigned tasks' },
  { memberId: 8, note: 'QA & Prompt Engineering' },
  { memberId: 10, note: 'UI Prototype & Frontend' },
  { memberId: 9, note: 'HCI Research & Interviews' },
  { memberId: 11, note: 'DevOps & Repo Secrets' },
];

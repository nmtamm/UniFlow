// Sample data ported from UI_prototype_v1.html. Only services/api reads it.
// Google Calendar mentions were removed: that integration was dropped (Weekly Report 2).

import type {
  AppNotification,
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  Member,
  Project,
  ProjectId,
  ReportSnapshot,
  Role,
  SalaryProfile,
  InboxItem,
  SummarySettings,
  Task,
  TaskFeedback,
} from '@/types';

/** Every sample account signs in with this password until it is changed. */
export const DEMO_PASSWORD = 'demo-password';

export const PURPOSES = [
  'AI & LLM Pipeline',
  'UI/UX & Frontend',
  'Documentation & Report',
  'DevOps & Infrastructure',
];

export const members: Member[] = [
  {
    id: 'u_tam',
    name: 'Minh Tam',
    fullName: 'Nguyen Minh Tam',
    email: 'minhtam24125042@student.hcmus.edu.vn',
    handle: '@minhtam_lead',
    initials: 'MT',
    avatarColor: '#1B365D',
    focus: 'Manager',
    skills: ['LLM Benchmark', 'LaTeX'],
    strongPurposes: [],
    velocity: 98,
    skillFit: 96,
    defaultRole: 'manager',
  },
  {
    id: 'u_anh',
    name: 'Tuan Anh',
    fullName: 'Doan Tuan Anh',
    email: 'tuananh24125002@student.hcmus.edu.vn',
    handle: '@tuananh_qa',
    initials: 'TA',
    avatarColor: '#0E6655',
    focus: 'QA',
    skills: ['Prompt Design', 'QA Audit'],
    strongPurposes: ['AI & LLM Pipeline'],
    velocity: 91,
    skillFit: 94,
    defaultRole: 'member',
  },
  {
    id: 'u_phat',
    name: 'Hung Phat',
    fullName: 'Hoang Duc Hung Phat',
    email: 'hungphat24125016@student.hcmus.edu.vn',
    handle: '@hungphat_hci',
    initials: 'HP',
    avatarColor: '#8B5E00',
    focus: 'HCI',
    skills: ['User Interviews', 'Langfuse'],
    strongPurposes: ['Documentation & Report'],
    velocity: 95,
    skillFit: 98,
    defaultRole: 'member',
  },
  {
    id: 'u_chuong',
    name: 'Chanh Chuong',
    fullName: 'Nguyen Chanh Chuong',
    email: 'chuong24125005@student.hcmus.edu.vn',
    handle: '@chuong_fe',
    initials: 'CC',
    avatarColor: '#3B4CC0',
    focus: 'UI',
    skills: ['HTML/CSS Clay', 'Prototyping'],
    strongPurposes: ['UI/UX & Frontend'],
    velocity: 94,
    skillFit: 97,
    defaultRole: 'member',
  },
  {
    id: 'u_hau',
    name: 'Trung Hau',
    fullName: 'Tran Trung Hau',
    email: 'trunghau24125055@student.hcmus.edu.vn',
    handle: '@trunghau_devops',
    initials: 'TH',
    avatarColor: '#C41230',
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
    id: 'CS300_Project',
    name: 'CS300_Project',
    shortName: 'CS300',
    platform: 'Discord',
    channel: '#general',
    description: 'Course milestones, PA0 documentation, and prototype development',
    purposes: PURPOSES,
    tone: 'klein',
  },
  {
    id: 'AI_Research_Lab',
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
export const projectMembers: Record<ProjectId, string[]> = {
  CS300_Project: ['u_tam', 'u_anh', 'u_phat', 'u_chuong', 'u_hau'],
  AI_Research_Lab: ['u_tam', 'u_anh'],
};

/** Member roles per project. Tam is manager in CS300_Project and member in AI_Research_Lab. */
export const projectRoles: Record<ProjectId, Record<string, Role>> = {
  CS300_Project: {
    u_tam: 'manager',
    u_anh: 'member',
    u_phat: 'member',
    u_chuong: 'member',
    u_hau: 'member',
  },
  AI_Research_Lab: {
    u_tam: 'member',
    u_anh: 'manager',
  },
};

function task(
  t: Omit<Task, 'sprint' | 'isPersonal' | 'parentId' | 'childId'> & Partial<Task>,
): Task {
  return { sprint: null, isPersonal: false, parentId: null, childId: null, ...t };
}

export const tasks: Task[] = [
  task({
    id: 'TASK-101',
    projectId: 'CS300_Project',
    title: 'Write Discord bot integration spec',
    description:
      'Define event listeners, slash commands, and message crawl rate-limit handling for the Discord bot.',
    assigneeId: 'u_anh',
    status: 'in_progress',
    dueDate: '2026-10-17',
    purpose: 'AI & LLM Pipeline',
  }),
  task({
    id: 'TASK-102',
    projectId: 'CS300_Project',
    title: 'Write User Interview section in PA0 report',
    description:
      'Draft Section 3.2 covering interview methodology and qualitative synthesis in Overleaf.',
    assigneeId: 'u_phat',
    status: 'in_review',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
    childId: 'TASK-102-R1',
  }),
  task({
    id: 'TASK-102-R1',
    projectId: 'CS300_Project',
    title: '[Rework] Add quantitative pain-point frequency table to Interview section',
    description:
      'Rework requested by Manager on TASK-102: include breakdown table of N=19 survey respondents alongside quotes.',
    assigneeId: 'u_phat',
    status: 'in_progress',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
    parentId: 'TASK-102',
  }),
  task({
    id: 'TASK-103',
    projectId: 'CS300_Project',
    title: 'Design task extraction prompt for Gemini & Qwen',
    description:
      'Craft system prompt to extract task descriptions, assignees, and dates without hallucinating deadlines.',
    assigneeId: 'u_anh',
    status: 'in_progress',
    dueDate: '2026-10-18',
    purpose: 'AI & LLM Pipeline',
  }),
  task({
    id: 'TASK-104',
    projectId: 'CS300_Project',
    title: 'Review interactive prototype HTML draft',
    description:
      'Verify responsive layout, 4-stage Kanban board, and role-based views in prototype-clay.html.',
    assigneeId: 'u_anh',
    status: 'todo',
    dueDate: '2026-10-18',
    purpose: 'UI/UX & Frontend',
  }),
  task({
    id: 'TASK-105',
    projectId: 'CS300_Project',
    title: 'Draft Tools Setup section for PA0',
    description:
      'Document Discord, Telegram, GitHub, and Overleaf workflow setup for PA0 submission.',
    assigneeId: 'u_chuong',
    status: 'in_review',
    dueDate: '2026-10-17',
    purpose: 'Documentation & Report',
  }),
  task({
    id: 'TASK-106',
    projectId: 'CS300_Project',
    title: 'LLM evaluation: Qwen2.5-7B on local inference',
    description: 'Benchmark token latency and JSON accuracy across 100 multi-turn chat logs.',
    assigneeId: 'u_tam',
    status: 'in_progress',
    dueDate: '2026-10-20',
    purpose: 'AI & LLM Pipeline',
  }),
  task({
    id: 'TASK-107',
    projectId: 'CS300_Project',
    title: 'Configure CI/CD pipeline & bot token secrets',
    description:
      'Store the Discord and Telegram bot tokens as repository secrets and set up automated build verification.',
    assigneeId: 'u_hau',
    status: 'todo',
    dueDate: '2026-10-19',
    purpose: 'DevOps & Infrastructure',
  }),
  task({
    id: 'TASK-108',
    projectId: 'CS300_Project',
    title: 'Build report export module (PDF + LaTeX + Markdown)',
    description: 'Allow one-click export of sprint velocity and parent-child rework metrics.',
    assigneeId: 'u_chuong',
    status: 'todo',
    dueDate: '2026-10-23',
    purpose: 'UI/UX & Frontend',
  }),
  task({
    id: 'TASK-109',
    projectId: 'CS300_Project',
    title: 'Set up GitHub repository structure & branch rules',
    description: 'Initialize monorepo structure and branch protection for Group 3.',
    assigneeId: 'u_hau',
    status: 'done',
    dueDate: '2026-10-14',
    purpose: 'DevOps & Infrastructure',
  }),
  task({
    id: 'TASK-110',
    projectId: 'CS300_Project',
    title: 'Conduct user survey (N=19 responses)',
    description: 'Collect student survey responses on group project coordination challenges.',
    assigneeId: 'u_tam',
    status: 'done',
    dueDate: '2026-10-12',
    purpose: 'Documentation & Report',
  }),
  task({
    id: 'TASK-201',
    projectId: 'AI_Research_Lab',
    title: 'Curate Vietnamese dialogue dataset for fine-tuning',
    description: 'Clean and tokenize 2,500 group chat threads from Telegram for LLM evaluation.',
    assigneeId: 'u_tam',
    status: 'in_progress',
    dueDate: '2026-10-18',
    purpose: 'AI & LLM Pipeline',
  }),
  task({
    id: 'TASK-202',
    projectId: 'AI_Research_Lab',
    title: 'Evaluate LoRA rank hyperparameters on Qwen2.5',
    description: 'Compare r=8 vs r=16 adapter convergence on Vietnamese action-item extraction.',
    assigneeId: 'u_anh',
    status: 'todo',
    dueDate: '2026-10-21',
    purpose: 'AI & LLM Pipeline',
  }),
];

export const extractedTasks: ExtractedTask[] = [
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
    description: 'Compare JSON validity and latency of local Qwen2.5-7B against Gemini 1.5 Flash.',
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
];

export const summarySettings: Record<ProjectId, SummarySettings> = {
  CS300_Project: { cooldownMinutes: 30, minNewMessages: 10 },
  AI_Research_Lab: { cooldownMinutes: 60, minNewMessages: 5 },
};

export const summaries: Record<ProjectId, ConversationSummary> = {
  CS300_Project: {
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
  AI_Research_Lab: {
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
    id: 'fb-1',
    memberId: 'u_tam',
    status: 'confirmed',
    note: 'Confirmed 2 assigned tasks: Qwen2.5-7B benchmark & LaTeX compile check.',
  },
  {
    id: 'fb-2',
    memberId: 'u_phat',
    status: 'confirmed',
    note: 'Confirmed Section 3.2 User Interviews. Will submit to Review tonight.',
  },
  {
    id: 'fb-3',
    memberId: 'u_anh',
    status: 'adjustment_requested',
    note: 'Requesting +3h extension on prototype HTML review due to Friday afternoon lab.',
  },
];

export const notifications: AppNotification[] = [
  {
    id: 'notif-1',
    type: 'warn',
    unread: true,
    title: 'Inactivity check-in required',
    body: 'No activity detected on "Review interactive prototype HTML draft" (assigned to Tuan Anh 2h ago). Confirm if working.',
    time: 'Just now',
    action: { kind: 'check-in', label: 'Open check-in prompt' },
  },
  {
    id: 'notif-2',
    type: 'info',
    unread: true,
    title: 'Role confirmation pending after crawl',
    body: 'Discord #general crawl completed (148 messages). Confirm Manager & Member roles for 5 participants.',
    time: '12 mins ago',
    action: { kind: 'confirm-roles', label: 'Confirm roles', projectId: 'CS300_Project' },
  },
  {
    id: 'notif-3',
    type: 'warn',
    unread: true,
    title: 'Rework task created (parent: TASK-102)',
    body: 'Manager requested rework on "Write User Interview section". Child task TASK-102-R1 created.',
    time: '35 mins ago',
    action: { kind: 'navigate', label: 'View on board', to: '/tasks' },
  },
  {
    id: 'notif-4',
    type: 'success',
    unread: true,
    title: 'Scheduled sync & summary ready',
    body: '5 tasks extracted with concise descriptions from CS300_Project.',
    time: '1 hour ago',
    action: { kind: 'navigate', label: 'Review tasks', to: '/extraction' },
  },
];

// Task notifications come from Task extraction: the assignee gets one when the manager confirms.
export const taskFeedback: TaskFeedback[] = [
  {
    id: 'tfb-1',
    taskId: 'ext-4',
    projectId: 'CS300_Project',
    fromId: 'u_hau',
    reason: 'scope',
    message:
      'I need admin access to the GitHub repository to add the bot token secrets. Without it I can only set up the board.',
    proposedDueDate: null,
    status: 'open',
    createdAt: '2026-10-17T10:05',
    reply: null,
  },
  {
    id: 'tfb-2',
    taskId: 'ext-lab-1',
    projectId: 'AI_Research_Lab',
    fromId: 'u_tam',
    reason: 'deadline',
    message: 'Cleaning 2,500 threads takes longer than expected. Two more days would be enough.',
    proposedDueDate: '2026-10-20',
    status: 'open',
    createdAt: '2026-10-17T08:30',
    reply: null,
  },
];

export const inbox: InboxItem[] = [
  {
    id: 'in-1',
    kind: 'feedback',
    recipientId: 'u_tam',
    projectId: 'CS300_Project',
    taskId: 'ext-4',
    feedbackId: 'tfb-1',
    createdAt: '2026-10-17T10:05',
    unread: true,
  },
  {
    id: 'in-2',
    kind: 'feedback',
    recipientId: 'u_anh',
    projectId: 'AI_Research_Lab',
    taskId: 'ext-lab-1',
    feedbackId: 'tfb-2',
    createdAt: '2026-10-17T08:30',
    unread: true,
  },
  {
    id: 'in-3',
    kind: 'task',
    recipientId: 'u_tam',
    projectId: 'AI_Research_Lab',
    taskId: 'ext-lab-1',
    event: 'assigned',
    actorId: 'u_anh',
    note: null,
    createdAt: '2026-10-16T17:20',
    unread: false,
  },
  {
    id: 'in-4',
    kind: 'task',
    recipientId: 'u_tam',
    projectId: 'AI_Research_Lab',
    taskId: 'ext-lab-2',
    event: 'assigned',
    actorId: 'u_anh',
    note: null,
    createdAt: '2026-10-16T17:21',
    unread: true,
  },
  {
    id: 'in-5',
    kind: 'task',
    recipientId: 'u_hau',
    projectId: 'CS300_Project',
    taskId: 'ext-4',
    event: 'assigned',
    actorId: 'u_tam',
    note: null,
    createdAt: '2026-10-16T15:00',
    unread: false,
  },
];

/** Tasks whose assignee has not reacted since assignment (gesture tracking). */
export const pendingCheckIns: Array<{ taskId: string; memberId: string; assignedAgo: string }> = [
  { taskId: 'TASK-104', memberId: 'u_anh', assignedAgo: '2 hours ago' },
];

export const crawlParticipants: Array<{ memberId: string; note: string }> = [
  { memberId: 'u_tam', note: 'Initiated sprint & assigned tasks' },
  { memberId: 'u_anh', note: 'QA & Prompt Engineering' },
  { memberId: 'u_chuong', note: 'UI Prototype & Frontend' },
  { memberId: 'u_phat', note: 'HCI Research & Interviews' },
  { memberId: 'u_hau', note: 'DevOps & Repo Secrets' },
];

export const reportSnapshots: ReportSnapshot[] = [
  {
    id: 'snap-1',
    title: 'Sprint 1 & Rework Quality Audit',
    meta: 'Oct 17, 2026 — Parent-child rework chains included',
    format: 'md',
  },
  {
    id: 'snap-2',
    title: 'Team Capability & Workload Balance',
    meta: 'Oct 16, 2026 — 5 members, 96% avg skill fit',
    format: 'tex',
  },
  {
    id: 'snap-3',
    title: 'Gesture & Responsiveness SLA Log',
    meta: 'Oct 15, 2026 — 94% confirmation rate',
    format: 'csv',
  },
];

export const salaryProfiles: SalaryProfile[] = [
  {
    memberId: 'u_tam',
    role: 'Project Manager & Lead Architect',
    tier: 'Tier 1 — High Impact Merit',
    baseIncrease: 15,
    competencies: 'System architecture, local LLM evaluation & sprint tracking',
    justification:
      'Outstanding sprint orchestration and technical oversight. Delivered local Qwen2.5-7B evaluation framework with 0% rework across sprints.',
  },
  {
    memberId: 'u_anh',
    role: 'AI Engineer & Prompt Specialist',
    tier: 'Tier 1 — High Impact Merit',
    baseIncrease: 14,
    competencies: 'Prompt engineering, cross-project LLM tuning & UX validation',
    justification:
      'High cross-project volume bridging CS300 bot integration and Vietnamese dialogue fine-tuning. Rapid turnaround on Gemini and Qwen prompt schemas.',
  },
  {
    memberId: 'u_phat',
    role: 'UX Researcher & Qualitative Lead',
    tier: 'Tier 2 — Solid Contributor',
    baseIncrease: 12,
    competencies: 'User interviews, pain-point quantification & report writing',
    justification:
      'Demonstrated rapid accountability. Promptly addressed rework on PA0 interview methodology by incorporating structured pain-point frequency tables.',
  },
  {
    memberId: 'u_chuong',
    role: 'Frontend Architect & Exporter Specialist',
    tier: 'Tier 2 — Solid Contributor',
    baseIncrease: 12,
    competencies: 'Overleaf LaTeX pipelines, UI implementation & tool onboarding guides',
    justification:
      'Flawless frontend delivery and multi-format report exporter (LaTeX, CSV, Markdown) implemented ahead of milestone schedule.',
  },
  {
    memberId: 'u_hau',
    role: 'DevOps & Systems Integration Engineer',
    tier: 'Tier 2 — Solid Contributor',
    baseIncrease: 11,
    competencies: 'CI/CD automation, bot deployment & secret hygiene',
    justification:
      'Hardened project CI/CD workflows and deployed the Discord and Telegram ingestion bots with secure credential handling.',
  },
];

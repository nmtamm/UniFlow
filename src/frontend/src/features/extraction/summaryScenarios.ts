// Demo content for the AI summary screen (Scenario 5). Replace with summaries from services/api
// once the backend serves them.
import type { IconName } from '@/components/ui';
import { formatShort } from '@/utils/date';
import type { DeadlineItem } from './logic';

export type ScenarioScript = 'up_to_date' | 'new_gemini' | 'over_quota';

export interface SmartItem {
  id: string;
  title: string;
  meta: string;
  type: 'task' | 'diagram' | 'doc' | 'integration';
  icon: IconName;
  actionPrompt: string;
  detailBody?: string;
  linkTo?: string;
}

interface KeyPoint {
  title: string;
  detail: string;
}

export interface ScenarioState {
  model: string;
  latestTime: string;
  newMessagesCount: number;
  synthesisTitle: string;
  keyPoints: KeyPoint[];
  smartItems: SmartItem[];
  unresolvedIssues: string[];
  /** Tasks with deadlines the AI found in the summarized messages. */
  deadlines: DeadlineItem[];
}

const COMMON_CHIPS: Record<string, SmartItem> = {
  devView1: {
    id: 'DEV-VIEW-1',
    title: '3.2.1 Architecture Diagram',
    meta: "Tam's Approved Revision",
    type: 'diagram',
    icon: 'layers',
    actionPrompt: 'Opening Development View 1 architecture diagram',
    detailBody:
      'System architecture specification formally separating Presentation (React 18 SPA), Domain Core (FastAPI), External Adapters (Discord, Telegram, LLMs), and Relational Storage (SQL Server via Tailscale VPN).',
  },
  taskRework: {
    id: 'TASK-102-R1',
    title: 'TASK-102-R1: User Interviews',
    meta: 'Assigned to Phat · Rework',
    type: 'task',
    icon: 'fileText',
    actionPrompt: 'Navigating to Kanban Board: TASK-102-R1 highlighted',
    detailBody:
      'Manager requested rework on Section 3.2 User Interviews. Phat completed the updated synthesis artifact with 6 interview transcripts.',
    linkTo: '/tasks',
  },
  docPA0: {
    id: 'DOC-PA0',
    title: 'Overleaf PA0 Draft',
    meta: 'LaTeX Report · 18 pages',
    type: 'doc',
    icon: 'fileText',
    actionPrompt: 'Opening Overleaf PA0 document specification',
    detailBody:
      'LaTeX report draft hosted on Overleaf with structured sections, author headers, and academic bibtex references.',
  },
  task101: {
    id: 'TASK-101',
    title: 'TASK-101: Discord Bot Spec',
    meta: 'Crawler cursor pagination',
    type: 'task',
    icon: 'chat',
    actionPrompt: 'Navigating to Kanban Board: TASK-101 highlighted',
    detailBody:
      'Defines Discord bot gateway event listeners, slash command registration, and cursor pagination to stay within the 50 req/sec limit.',
    linkTo: '/tasks',
  },
};

const UP_TO_DATE: ScenarioState = {
  model: 'Gemini 1.5 Flash',
  latestTime: '2026-10-21 14:30',
  newMessagesCount: 0,
  synthesisTitle: 'Sprint 1 architecture realigned and the team is ready to build',
  keyPoints: [
    {
      title: 'Architecture agreed',
      detail:
        "Formally adopted Tam's simplified Development View 1 diagram, decoupling domain services from chat ingestion adapters.",
    },
    {
      title: 'Database and infrastructure',
      detail:
        'Verified SQL Server schema migrations over Tailscale VPN (port 1433) and confirmed Cloudflare R2 object bucket credentials.',
    },
    {
      title: 'Frontend and team rules',
      detail:
        'Validated Zustand Kanban drag-and-drop animations; enforced 2-hour gesture responsiveness tracking SLA.',
    },
  ],
  smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
  unresolvedIssues: [
    'Monitor Discord Gateway crawl rate limits when processing message backlogs (>200 msgs).',
    'Resolve duplicate BibTeX citation warnings in PA0 Overleaf draft before final PDF export.',
  ],
  deadlines: [
    {
      id: 'up-1',
      title: 'Add Development View 1 diagram to SAD section 3.2.1',
      assigneeId: 'u_phat',
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'up-2',
      title: 'Run SQL Server schema migrations on the Tailscale host',
      assigneeId: 'u_hau',
      dueDate: '2026-10-18',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'up-3',
      title: 'Check Zustand drag-and-drop on tablet widths',
      assigneeId: 'u_anh',
      dueDate: '2026-10-18',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'up-4',
      title: 'Fix duplicate BibTeX warnings in the PA0 draft',
      assigneeId: 'u_chuong',
      dueDate: '2026-10-20',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'up-5',
      title: 'Watch Discord crawl rate limits on backlogs over 200 messages',
      assigneeId: 'u_tam',
      dueDate: null,
      confirmed: false,
      memberReady: false,
    },
  ],
};

export const SCENARIOS: Record<ScenarioScript, ScenarioState> = {
  up_to_date: UP_TO_DATE,
  new_gemini: {
    model: 'Gemini 1.5 Flash',
    latestTime: '2026-10-21 14:30',
    newMessagesCount: 14,
    synthesisTitle: 'Sprint 1 milestone timing and the crawler rate-limit spec',
    keyPoints: [
      {
        title: 'Messages waiting',
        detail:
          '14 new messages queued in #general discussing prototype review timelines and Discord crawler limits.',
      },
      {
        title: 'Extension requested',
        detail:
          'Tuan Anh requested a 3-hour extension on prototype HTML review due to lab schedule conflict.',
      },
      {
        title: 'Next step',
        detail: 'Summarize the 14 new messages to fold them into this summary and the task list.',
      },
    ],
    smartItems: [
      COMMON_CHIPS.devView1,
      {
        id: 'TASK-104',
        title: 'TASK-104: Prototype Review',
        meta: 'Tuan Anh · Extension requested',
        type: 'task',
        icon: 'clock',
        actionPrompt: 'Navigating to Kanban Board: TASK-104 highlighted',
        detailBody:
          'Interactive prototype HTML draft review assigned to Tuan Anh. Pending 3-hour extension approval.',
        linkTo: '/tasks',
      },
      COMMON_CHIPS.task101,
    ],
    unresolvedIssues: [
      '14 unread messages arrived since checkpoint awaiting incremental synthesis.',
      'Tuan Anh requested a 3-hour extension on prototype HTML review.',
    ],
    deadlines: [
      {
        id: 'ng-1',
        title: 'Review interactive prototype HTML draft',
        assigneeId: 'u_anh',
        dueDate: '2026-10-17',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 'ng-2',
        title: 'Write the Discord crawler cursor pagination spec',
        assigneeId: 'u_tam',
        dueDate: '2026-10-19',
        confirmed: true,
        memberReady: false,
      },
    ],
  },
  // The previous summary stays as it is; the 22 new messages wait until the quota resets.
  over_quota: {
    ...UP_TO_DATE,
    newMessagesCount: 22,
  },
};

/** Scenario 5 flow B: how the summary looks after Gemini Flash summarizes the new messages. */
export const AFTER_NEW_MESSAGES: ScenarioState = {
  model: 'Gemini 1.5 Flash',
  latestTime: 'Just now',
  newMessagesCount: 0,
  synthesisTitle: 'Sprint 1 scope locked and crawler pagination approved',
  keyPoints: [
    {
      title: 'Extension granted',
      detail:
        'Granted 3-hour extension to Tuan Anh for prototype review without impacting Friday cutoff.',
    },
    {
      title: 'Crawler pagination',
      detail:
        'Implemented cursor pagination with backoff, eliminating Discord 429 gateway rate-limit spikes.',
    },
    {
      title: 'Rework closed',
      detail: "Closed TASK-102-R1 rework loop with Phat's updated interview synthesis artifact.",
    },
  ],
  smartItems: [COMMON_CHIPS.devView1, COMMON_CHIPS.taskRework, COMMON_CHIPS.docPA0],
  unresolvedIssues: ['Monitor Discord bot webhook connection stability across network reconnects.'],
  deadlines: [
    {
      id: 'ng-a1',
      title: 'Finish prototype review (3-hour extension granted)',
      assigneeId: 'u_anh',
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'ng-a2',
      title: 'Close TASK-102-R1 interview rework',
      assigneeId: 'u_phat',
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: true,
    },
    {
      id: 'ng-a3',
      title: 'Ship crawler cursor pagination with backoff',
      assigneeId: 'u_tam',
      dueDate: '2026-10-18',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 'ng-a4',
      title: 'Test the Discord bot webhook across network reconnects',
      assigneeId: 'u_hau',
      dueDate: '2026-10-21',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 'ng-a5',
      title: 'Lock Sprint 1 scope on the task board',
      assigneeId: 'u_chuong',
      dueDate: null,
      confirmed: false,
      memberReady: false,
    },
  ],
};

export const DEMO_SCRIPTS: Array<{ value: ScenarioScript; label: string; hint: string }> = [
  {
    value: 'up_to_date',
    label: 'Up to date',
    hint: 'Scenario 5, flow A: no new messages since the last summary',
  },
  {
    value: 'new_gemini',
    label: '14 new messages',
    hint: 'Scenario 5, flow B: new messages summarized by Gemini Flash',
  },
  {
    value: 'over_quota',
    label: 'Gemini over quota',
    hint: 'Scenario 5, alternative flow: Gemini is over its quota, so nothing changes until it resets',
  },
];

/** "2026-10-21 14:30" becomes "Oct 21 at 14:30"; anything else ("Just now") is shown as is. */
export function formatSyncTime(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value);
  return match ? `${formatShort(match[1])} at ${match[2]}` : value;
}

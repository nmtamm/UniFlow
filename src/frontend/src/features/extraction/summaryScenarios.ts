// Demo content for the AI summary screen (Scenario 5). Replace with summaries from services/api
// once the backend serves them.
import { monthName } from '@/utils/date';
import type { DeadlineItem } from './logic';

export type ScenarioScript =
  | 'up_to_date'
  | 'new_gemini'
  | 'few_messages'
  | 'over_quota'
  | 'not_connected';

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
  unresolvedIssues: string[];
  /** Tasks with deadlines the AI found in the summarized messages. */
  deadlines: DeadlineItem[];
}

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
  unresolvedIssues: [
    'Monitor Discord Gateway crawl rate limits when processing message backlogs (>200 msgs).',
    'Resolve duplicate BibTeX citation warnings in PA0 Overleaf draft before final PDF export.',
  ],
  deadlines: [
    {
      id: 1,
      title: 'Add Development View 1 diagram to SAD section 3.2.1',
      assigneeId: 1,
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 2,
      title: 'Run SQL Server schema migrations on the Tailscale host',
      assigneeId: 2,
      dueDate: '2026-10-18',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 3,
      title: 'Check Zustand drag-and-drop on tablet widths',
      assigneeId: 3,
      dueDate: '2026-10-18',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 4,
      title: 'Fix duplicate BibTeX warnings in the PA0 draft',
      assigneeId: 4,
      dueDate: '2026-10-20',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 5,
      title: 'Watch Discord crawl rate limits on backlogs over 200 messages',
      assigneeId: 5,
      dueDate: null,
      confirmed: false,
      memberReady: false,
    },
  ],
};

export const SCENARIOS: Record<ScenarioScript, ScenarioState> = {
  up_to_date: UP_TO_DATE,
  // These two differ only in how the server answers a summarize request, so the stored summary
  // they show is the same one.
  few_messages: UP_TO_DATE,
  not_connected: UP_TO_DATE,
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
    unresolvedIssues: [
      '14 unread messages arrived since checkpoint awaiting incremental synthesis.',
      'Tuan Anh requested a 3-hour extension on prototype HTML review.',
    ],
    deadlines: [
      {
        id: 1,
        title: 'Review interactive prototype HTML draft',
        assigneeId: 3,
        dueDate: '2026-10-17',
        confirmed: false,
        memberReady: false,
      },
      {
        id: 2,
        title: 'Write the Discord crawler cursor pagination spec',
        assigneeId: 5,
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
  unresolvedIssues: ['Monitor Discord bot webhook connection stability across network reconnects.'],
  deadlines: [
    {
      id: 1,
      title: 'Finish prototype review (3-hour extension granted)',
      assigneeId: 3,
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 2,
      title: 'Close TASK-102-R1 interview rework',
      assigneeId: 2,
      dueDate: '2026-10-17',
      confirmed: true,
      memberReady: true,
    },
    {
      id: 3,
      title: 'Ship crawler cursor pagination with backoff',
      assigneeId: 5,
      dueDate: '2026-10-18',
      confirmed: true,
      memberReady: false,
    },
    {
      id: 4,
      title: 'Test the Discord bot webhook across network reconnects',
      assigneeId: 2,
      dueDate: '2026-10-21',
      confirmed: false,
      memberReady: false,
    },
    {
      id: 5,
      title: 'Lock Sprint 1 scope on the task board',
      assigneeId: 4,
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
    value: 'few_messages',
    label: 'Below threshold',
    hint: 'Scenario 5, flow C: fewer new messages than the server requires, so the summary is kept',
  },
  {
    value: 'over_quota',
    label: 'Gemini over quota',
    hint: 'Scenario 5, alternative flow: Gemini is over its quota, so nothing changes until it resets',
  },
  {
    value: 'not_connected',
    label: 'AI not connected',
    hint: 'Scenario 5, alternative flow: the server has no summary generator wired up yet',
  },
];

/** "2026-10-21 14:30" becomes "Oct 21 at 14:30"; anything else ("Just now") is shown as is. */
export function formatSyncTime(value: string): string {
  // `formatShort` only slices the ISO date, so build the "Oct 21" form here.
  const match = /^\d{4}-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(value);
  if (!match) return value;
  const [, month, day, time] = match;
  return `${monthName(Number(month) - 1).slice(0, 3)} ${Number(day)} at ${time}`;
}

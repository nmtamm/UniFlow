import { createOrganizeProposalDemo } from './organizeProposals';
import { avatarColorFor } from '@/utils/account';
import type { ReviewCycle, CycleTrackingSnapshot } from '@/types';

type Json = Record<string, unknown>;
type SprintDates = { name: string; start_date: string; end_date: string };
type Sprint = SprintDates & { id: number; project_id: number; description: string };
type Task = {
  id: number;
  project_id: number;
  title: string;
  description?: string;
  due_date?: string | null;
  status: string;
  user_id: number;
  sprint_id: number | null;
  purpose_id: number | null;
  parent_task_id?: number | null;
  attachments?: string[];
  personal: boolean;
  review?: string;
};

/** The accounts that can sign in, in the shape the session store keeps. */
export const demoAccounts = [
  { id: 7, name: 'manager', fullName: 'Minh Tâm', initials: 'MT', avatarColor: avatarColorFor('manager') },
  { id: 8, name: 'member', fullName: 'Thu Linh', initials: 'TL', avatarColor: avatarColorFor('member') },
];

export const DEMO_ACCOUNT_DELETION_USERNAME = 'account_demo';
const accountDeletionDemoUser = {
  id: 12,
  name: DEMO_ACCOUNT_DELETION_USERNAME,
  fullName: 'Account Demo',
  initials: 'AD',
  avatarColor: avatarColorFor(DEMO_ACCOUNT_DELETION_USERNAME),
};
const accounts = [...demoAccounts, accountDeletionDemoUser];

/** The password every demo account signs in with. */
export const DEMO_BACKEND_PASSWORD = 'demo-password';
/** Everyone on the demo boards. The account deletion demo starts outside the projects. */
const teammates = [
  ...demoAccounts,
  { id: 9, name: 'khang', fullName: 'Minh Khang' },
  { id: 10, name: 'ngoc', fullName: 'Ngọc Linh' },
  { id: 11, name: 'phat', fullName: 'Hoàng Phát' },
];
const projects = [
  { id: 1, name: 'UniFlow Release', platform: 'Discord' },
  { id: 2, name: 'Mobile Prototype', platform: 'Telegram' },
  { id: 3, name: 'Design Review', platform: 'Discord' },
];
/** The bearer token the demo backend accepts for an account. */
export const demoToken = (userId: number) => `sprint-demo-user-${userId}`;
const token = demoToken;
const canManage = (userId: number | undefined, projectId: number) =>
  userId === 7 && (projectId === 1 || projectId === 2);
const nextTaskStatus: Partial<Record<string, string>> = {
  'to-do': 'on-going',
  'on-going': 'in-review',
  'in-review': 'done',
  'rework-requested': 'in-review',
};

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * One request the demo backend answers. The caller supplies the parts every
 * transport has — a method, the `/api/...` path, the headers the routes read and
 * the parsed JSON body — so the same routing serves the Vite dev middleware and
 * the browser adapter the standalone prototype installs.
 */
export type DemoRequest = {
  method: string;
  path: string;
  headers: { authorization?: string; 'content-type'?: string };
  /** Resolves the request body; rejects when it is not a JSON object. */
  json: () => Promise<Json>;
};

export type DemoResponse = { status: number; body?: unknown };

export function demoBody(text: string): Json {
  const body: unknown = text ? JSON.parse(text) : {};
  if (!isObject(body)) throw new Error('Expected a JSON object.');
  return body;
}

function reply(status: number, body?: unknown): DemoResponse {
  return { status, body };
}

function problem(status: number, detail: string): DemoResponse {
  return reply(status, { detail });
}

function sprintDates(body: Json): SprintDates | undefined {
  const { name, start_date, end_date } = body;
  const isoDate = (date: unknown): date is string =>
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 100 ||
    !isoDate(start_date) ||
    !isoDate(end_date) ||
    end_date < start_date
  )
    return undefined;
  return { name: name.trim(), start_date, end_date };
}

/**
 * An in-memory UniFlow backend for demos: sample accounts, three projects
 * with sprints, purposes and tasks, and the write routes the board calls. State
 * lives in the closure, so each instance starts from the same sample data.
 */
export function createDemoBackend() {
  const today = new Date().toISOString().slice(0, 10);
  const task = (id: number, project_id: number, title: string): Task => ({
    id,
    project_id,
    title,
    user_id: 8,
    status: 'to-do',
    sprint_id: null,
    purpose_id: null,
    personal: false,
  });
  const tasks: Task[] = [
    // ── Project 1, already organized: gives each sprint a visible load ──
    {
      ...task(101, 1, 'Ship the project landing page'),
      sprint_id: 11,
      purpose_id: 21,
      status: 'done',
      due_date: addDays(today, -6),
      description: 'Confirm release readiness with the launch checklist.',
    },
    {
      ...task(102, 1, 'Set up the CI pipeline'),
      sprint_id: 11,
      purpose_id: 25,
      status: 'done',
      user_id: 9,
      due_date: addDays(today, -4),
    },
    {
      ...task(103, 1, 'Review Task Board API contract'),
      sprint_id: 12,
      purpose_id: 21,
      status: 'on-going',
      user_id: 7,
      due_date: addDays(today, 1),
    },
    {
      ...task(104, 1, 'Verify the mobile layout'),
      sprint_id: 12,
      purpose_id: 24,
      status: 'in-review',
      user_id: 10,
      due_date: addDays(today, 2),
    },
    {
      ...task(105, 1, 'Test sprint date validation'),
      sprint_id: 12,
      purpose_id: 23,
      due_date: addDays(today, 4),
    },

    // ── Project 1, the unsorted pile: no sprint, mixed everything else ──
    {
      ...task(110, 1, 'Fix the login API timeout'),
      purpose_id: 21,
      status: 'on-going',
      user_id: 9,
      due_date: addDays(today, -3),
      description: 'Times out after 30s against the staging database.',
    },
    {
      ...task(111, 1, 'Write the release checklist'),
      purpose_id: 25,
      due_date: today,
      user_id: 7,
    },
    {
      ...task(
        112,
        1,
        'Draft the retrospective notes for the mid-term report, including the architecture section',
      ),
      due_date: addDays(today, 2),
      user_id: 10,
    },
    {
      ...task(113, 1, 'Add dark mode to the task board'),
      status: 'pending-accept',
      due_date: addDays(today, 5),
      user_id: 11,
    },
    {
      ...task(114, 1, 'Deploy staging to Render'),
      purpose_id: 25,
      status: 'in-review',
      user_id: 9,
      due_date: addDays(today, 3),
    },
    { ...task(115, 1, 'Write tests for the summarize API'), due_date: addDays(today, 7) },
    {
      ...task(116, 1, 'Reconnect the Telegram bot webhook'),
      purpose_id: 21,
      status: 'on-going',
      user_id: 11,
      due_date: addDays(today, 9),
    },
    { ...task(117, 1, 'Localize the board into Vietnamese'), due_date: addDays(today, 12) },
    {
      ...task(118, 1, 'Measure extraction accuracy on last week’s chat'),
      purpose_id: 23,
      user_id: 10,
      due_date: addDays(today, 14),
    },
    { ...task(119, 1, 'Clean up unused sprint columns'), user_id: 9 },
    {
      ...task(120, 1, 'Document the reminder endpoints'),
      purpose_id: 25,
      status: 'pending-accept',
      due_date: addDays(today, 16),
      user_id: 7,
    },
    { ...task(121, 1, 'Review manager permissions'), status: 'on-going', user_id: 7 },
    {
      ...task(122, 1, 'Refresh the ER diagram after the Reminder change'),
      purpose_id: 24,
      user_id: 11,
      due_date: addDays(today, 20),
    },
    { ...task(123, 1, 'Private release checklist'), personal: true, user_id: 7 },
    {
      ...task(124, 1, 'Review my QA checklist'),
      personal: true,
      status: 'in-review',
      due_date: addDays(today, 2),
    },

    // ── Project 2: manageable, but has no sprint yet ──
    { ...task(201, 2, 'Map the onboarding flow'), purpose_id: 22, due_date: addDays(today, 3) },
    { ...task(202, 2, 'Build the mobile prototype'), user_id: 10, due_date: addDays(today, 6) },
    { ...task(203, 2, 'Validate the keyboard flow'), status: 'in-review', user_id: 9 },

    // ── Project 3: the demo manager is only a member here ──
    { ...task(301, 3, 'Review the design handoff'), due_date: addDays(today, 4) },
  ];
  const sprints: Sprint[] = [
    {
      id: 11,
      project_id: 1,
      name: 'Sprint 1',
      description: 'Release foundations',
      start_date: addDays(today, -7),
      end_date: addDays(today, -1),
    },
    {
      id: 12,
      project_id: 1,
      name: 'Sprint 2',
      description: 'Everything that must ship',
      start_date: today,
      end_date: addDays(today, 6),
    },
    {
      id: 13,
      project_id: 1,
      name: 'Sprint 3',
      description: 'Buffer sprint, still empty',
      start_date: addDays(today, 7),
      end_date: addDays(today, 13),
    },
  ];
  for (let week = 0; week < 8; week += 1) {
    sprints.push({
      id: 40 + week,
      project_id: 2,
      name: `Iteration ${week + 1}`,
      description: '',
      start_date: addDays(today, week * 7 - 14),
      end_date: addDays(today, week * 7 - 8),
    });
  }
  const purposes = [
    { id: 21, project_id: 1, description: 'Backend' },
    { id: 22, project_id: 2, description: 'Mobile usability' },
    { id: 23, project_id: 1, description: 'QA' },
    { id: 24, project_id: 1, description: 'UI/UX' },
    { id: 25, project_id: 1, description: 'Documentation & handover' },
  ];
  const candidates = new Map<number, Task[]>();
  const reviewCycleName = 'Sprint 1 - Milestone Peer Review';
  let nextNotificationId = 3;
  const reviewReminder = (
    reviewerId: number,
    projectId: number,
    cycleName: string,
    createdAt: string,
    managerId: number | null,
  ) => ({
    id: nextNotificationId++, user_id: reviewerId, project_id: projectId,
    task_id: null, task_title: null, due_date: null, feedback_id: null,
    kind: 'task', event: 'performance_review_reminder', unread: true, created_at: createdAt,
    actor_id: managerId, note: `You have pending performance reviews for ${cycleName}.`,
  });
  const notifications = [
    {
      id: 1, user_id: 7, project_id: 1, task_id: 120, task_title: 'Document the reminder endpoints',
      kind: 'task', event: 'assigned', unread: true, created_at: `${today}T08:00:00`,
      due_date: addDays(today, 16), actor_id: 9, note: 'A task is ready to accept.', feedback_id: null,
    },
    {
      id: 2, user_id: 8, project_id: 1, task_id: 105, task_title: 'Test sprint date validation',
      kind: 'task', event: 'assigned', unread: true, created_at: `${today}T08:00:00`,
      due_date: addDays(today, 4), actor_id: 7, note: 'This task is ready to start.', feedback_id: null,
    },
    reviewReminder(7, 1, 'Release Readiness Review', `${today}T09:00:00`, null),
    reviewReminder(8, 1, reviewCycleName, `${today}T09:00:00`, 7),
  ];
  let nextSprintId = 48;
  let nextPurposeId = 26;
  const organizeProposals = createOrganizeProposalDemo({
    tasks,
    sprints,
    purposes,
    today,
    addDays,
    nextSprintId: () => nextSprintId++,
    nextPurposeId: () => nextPurposeId++,
  });
  let nextTaskId = 400;
  const unsprinted = (id: number) =>
    tasks.filter((task) => task.project_id === id && !task.personal && task.sprint_id === null);
  const taskResponse = (item: Task) => ({
    ...item,
    description: item.description ?? 'Sprint planning demo task.',
    assigned_time: null,
    due_date: item.due_date ?? null,
    parent_task_id: item.parent_task_id ?? null,
    attachments: item.attachments ?? [],
  });

  const demoCycles: ReviewCycle[] = [
    {
      id: 'cycle-demo-1',
      projectId: 1,
      name: reviewCycleName,
      timeSpan: `${addDays(today, -14)} – ${addDays(today, -1)}`,
      startDate: addDays(today, -14),
      endDate: addDays(today, -1),
      deadline: addDays(today, 2),
      status: 'peer_reviewing',
      targetCount: 4,
      memberSubmitted: false,
      hasPending: true,
    },
    {
      id: 'cycle-demo-2',
      projectId: 1,
      name: 'Q3 2026 Comprehensive Evaluation',
      timeSpan: '2026-07-01 – 2026-09-30',
      startDate: '2026-07-01',
      endDate: '2026-09-30',
      deadline: '2026-10-07',
      status: 'completed',
      targetCount: 5,
      memberSubmitted: true,
      hasPending: false,
    },
  ];

  const demoSnapshot: CycleTrackingSnapshot = {
    cycle: demoCycles[0],
    pendingReviewers: [
      { id: 'peer-8-9', revieweeId: '8', revieweeName: 'Thu Linh', reviewerId: '9', reviewerName: 'Minh Khang', type: 'Peer Review', skipped: false },
      { id: 'peer-7-8', revieweeId: '7', revieweeName: 'Minh Tâm', reviewerId: '8', reviewerName: 'Thu Linh', type: 'Peer Review', skipped: false },
    ],
    reviewees: [
      {
        id: '8',
        name: 'Thu Linh',
        role: 'member',
        excluded: false,
        status: 'normal',
        tasksCount: 2,
        hasSubmittedSelf: true,
        peers: ['7', '9'],
        peersSubmittedCount: 1,
        defaultPoints: 5,
        selfCalibratedPoints: 5,
        isCalibrated: false,
        stats: { completion: '89%', onTime: '89%' },
        tasks: [
          {
            id: 101,
            title: 'Design database schema for Performance Review',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: `${addDays(today, -5)} · 18:00`,
            completionTime: `${addDays(today, -5)} · 16:30 (1h 30m early)`,
            managerReview: 'Clear normalization, covered edge cases with weight calibration.',
          },
          {
            id: 102,
            title: 'Implement FastAPI endpoints for review cycles',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: `${addDays(today, -3)} · 17:00`,
            completionTime: `${addDays(today, -3)} · 15:45 (1h 15m early)`,
            managerReview: 'Well documented with test coverage.',
          },
        ],
        selfReportMarkdown: '### Self Evaluation\nCompleted core endpoints on schedule. Calibrated heavy tasks appropriately.',
        peerReports: [
          {
            reviewerId: '7',
            reviewerName: 'Minh Tâm',
            submitted: true,
            submittedAt: `${addDays(today, -1)}T14:30:00Z`,
            markdown: 'Strong initiative in team synchronization and code reviews.',
          },
          {
            reviewerId: '9',
            reviewerName: 'Minh Khang',
            submitted: false,
            submittedAt: null,
            markdown: '',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
      {
        id: '7',
        name: 'Minh Tâm',
        role: 'manager',
        excluded: false,
        status: 'normal',
        tasksCount: 2,
        hasSubmittedSelf: false,
        peers: ['8'],
        peersSubmittedCount: 0,
        defaultPoints: 6,
        selfCalibratedPoints: null,
        isCalibrated: false,
        stats: { completion: '95%', onTime: '92%' },
        tasks: [
          {
            id: 110,
            title: 'Architecture specification & review guidelines',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: `${addDays(today, -4)} · 17:00`,
            completionTime: `${addDays(today, -4)} · 16:00 (1h early)`,
            managerReview: 'Clear and actionable technical guidance.',
          },
          {
            id: 111,
            title: 'Team sprint alignment and resource allocation',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: `${addDays(today, -2)} · 17:00`,
            completionTime: `${addDays(today, -2)} · 16:30 (30m early)`,
            managerReview: 'Effective coordination across sub-teams.',
          },
        ],
        selfReportMarkdown: '',
        peerReports: [
          {
            reviewerId: '8',
            reviewerName: 'Thu Linh',
            submitted: false,
            submittedAt: null,
            markdown: '',
          },
        ],
        managerReportMarkdown: '',
        finalRating: null,
      },
    ],
    memberAssignments: [
      {
        id: '8',
        name: 'Thu Linh',
        isSelf: true,
        submitted: true,
        stats: { completion: '89%', onTime: '89%' },
        tasks: [
          {
            id: 101,
            title: 'Design database schema for Performance Review',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: `${addDays(today, -5)} · 18:00`,
            completionTime: `${addDays(today, -5)} · 16:30 (1h 30m early)`,
            managerReview: 'Clear normalization, covered edge cases with weight calibration.',
          },
          {
            id: 102,
            title: 'Implement FastAPI endpoints for review cycles',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: `${addDays(today, -3)} · 17:00`,
            completionTime: `${addDays(today, -3)} · 15:45 (1h 15m early)`,
            managerReview: 'Well documented with test coverage.',
          },
        ],
        draftMarkdown: '### Self Evaluation\nCompleted core endpoints on schedule. Calibrated heavy tasks appropriately.',
      },
      {
        id: '7',
        name: 'Minh Tâm',
        isSelf: false,
        submitted: false,
        stats: { completion: '95%', onTime: '92%' },
        tasks: [
          {
            id: 110,
            title: 'Architecture specification & review guidelines',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: `${addDays(today, -4)} · 17:00`,
            completionTime: `${addDays(today, -4)} · 16:00 (1h early)`,
            managerReview: 'Clear and actionable technical guidance.',
          },
        ],
        draftMarkdown: '',
      },
    ],
  };

  /** Resolves undefined when no route in this switchboard owns the request. */
  async function route(req: DemoRequest): Promise<DemoResponse | undefined> {
    const path = req.path;
    if (path === '/api/auth/login' && req.method === 'POST') {
      const input = await req.json();
      const user = accounts.find(({ name }) => input.username === name);
      if (!user || input.password !== DEMO_BACKEND_PASSWORD) {
        return problem(401, 'Username or password is incorrect.');
      }
      return reply(200, { user, token: token(user.id) });
    }

    const deleteAccount = /^\/api\/(?:auth\/)?users\/(\d+)$/.exec(path);
    if (deleteAccount && req.method === 'DELETE') {
      const user = accounts.find(({ id }) => id === Number(deleteAccount[1]));
      if (!user) return problem(404, 'User not found.');
      const { password } = await req.json();
      if (typeof password !== 'string') return problem(422, 'Password is required.');
      if (password.trim() !== DEMO_BACKEND_PASSWORD) return problem(401, 'Password is incorrect.');
      if (user.id !== accountDeletionDemoUser.id && projects.length) {
        const names = projects.map(({ name }) => name).join(', ');
        return problem(
          409,
          `Your account could not be deleted because you still belong to these projects: ${names}. ` +
            'Ask each project manager to remove you, then come back here and try again.',
        );
      }
      // A successful demo lets the frontend sign out while keeping the account available.
      return reply(200, { success: true });
    }

    const authenticatedActor =
      accounts.find(({ id }) => req.headers.authorization === `Bearer ${token(id)}`) ??
      teammates.find(({ id }) => req.headers.authorization === `Bearer ${token(id)}`);
    const actor = authenticatedActor ?? accounts[0];
    const markNotification =
      /^\/api\/(\d+)\/projects\/(\d+)\/notifications\/(\d+)\/mark-read$/.exec(path);
    if (markNotification && req.method === 'POST') {
      if (!authenticatedActor) return problem(401, 'Authentication required.');
      const [, userId, projectId, notificationId] = markNotification.map(Number);
      if (authenticatedActor.id !== userId) {
        return problem(403, 'You can only update your own notifications.');
      }
      const notification = notifications.find(
        (item) => item.id === notificationId && item.user_id === userId && item.project_id === projectId,
      );
      if (!notification) return problem(404, 'Notification not found.');
      notification.unread = false;
      return reply(200, { success: true });
    }
    const markNotifications = /^\/api\/(\d+)\/projects\/(\d+)\/notifications\/mark-all-read$/.exec(path);
    if (markNotifications && req.method === 'POST' && actor?.id === Number(markNotifications[1])) {
      for (const item of notifications) {
        if (item.user_id === actor.id && item.project_id === Number(markNotifications[2])) {
          item.unread = false;
        }
      }
      return reply(200, { success: true });
    }
    const extraction =
      /^\/api\/(\d+)\/projects\/(\d+)\/extracted-tasks(?:\/(\d+)(\/promote)?)?$/.exec(path);
    if (extraction) {
      const projectId = Number(extraction[2]);
      if (!actor || actor.id !== Number(extraction[1]) || !canManage(actor.id, projectId)) {
        return problem(403, 'Only a project manager can review extracted tasks.');
      }
      const queue = candidates.get(projectId) ?? [];
      if (req.method === 'GET' && !extraction[3]) return reply(200, queue.map(taskResponse));
      if (req.method === 'POST' && !extraction[3]) {
        if (queue.length) return reply(200, { success: false, message: 'Candidates are ready for review.' });
        queue.push({
          ...task(nextTaskId++, projectId, 'Verify the release checklist'),
          description: 'Check the open QA items from the latest team discussion.',
          due_date: addDays(today, 3),
        });
        candidates.set(projectId, queue);
        return reply(200, { success: true });
      }
      const index = queue.findIndex(({ id }) => id === Number(extraction[3]));
      const candidate = queue[index];
      if (!candidate) return problem(404, 'Candidate not found.');
      if (req.method === 'POST' && extraction[4]) {
        if (!candidate.user_id) return problem(422, 'Select an assignee.');
        tasks.push({ ...candidate, status: 'pending-accept' });
        queue.splice(index, 1);
        return reply(200, { success: true, task_id: candidate.id });
      }
      if (req.method === 'POST') {
        const { title, description, due_date, user_id, sprint_id, purpose_id, attachments } =
          await req.json();
        Object.assign(candidate, {
          title: String(title ?? candidate.title),
          description: String(description ?? ''),
          due_date: typeof due_date === 'string' ? due_date : null,
          user_id: typeof user_id === 'number' ? user_id : null,
          sprint_id: typeof sprint_id === 'number' ? sprint_id : null,
          purpose_id: typeof purpose_id === 'number' ? purpose_id : null,
          // The edit replaces the candidate's whole attachment list, so the demo keeps
          // what it is sent instead of dropping it. A save that attaches files goes out as
          // multipart, which this JSON-only demo server does not read — the same as manual
          // task creation with files.
          attachments: Array.isArray(attachments)
            ? attachments.filter((link): link is string => typeof link === 'string')
            : (candidate.attachments ?? []),
        });
        return reply(200, { success: true });
      }
      if (req.method === 'DELETE') {
        queue.splice(index, 1);
        return reply(200, { success: true });
      }
    }
    const taskStatus = /^\/api\/tasks\/(\d+)\/status$/.exec(path);
    const scopedTask = /^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)(?:\/(status|accept))?$/.exec(path);
    if ((taskStatus || scopedTask?.[4] === 'status') && req.method === 'PATCH') {
      if (!actor) return problem(401, 'Sign in with a sprint demo account.');
      const taskId = Number(taskStatus?.[1] ?? scopedTask?.[3]);
      const item = tasks.find(
        ({ id, project_id }) => id === taskId && (!scopedTask || project_id === Number(scopedTask[2])),
      );
      if (!item || (item.personal && item.user_id !== actor.id))
        return problem(404, 'Task not found.');
      const manager = canManage(actor.id, item.project_id);
      const { expected_status, status, review } = await req.json();
      const isAssignee = item.user_id === actor.id;
      if (item.personal) {
        if (!isAssignee) return problem(403, 'Only the task owner can move personal tasks.');
      } else {
        if (status === 'on-going' || status === 'in-review') {
          if (!isAssignee) {
            return problem(
              403,
              'Only the task assignee can move this task to in-progress or in-review.',
            );
          }
        } else if (status === 'done') {
          if (!manager) return problem(403, 'Only project managers can approve a task to done.');
        }
      }
      const next = nextTaskStatus[item.status];
      if (item.status !== expected_status || !next || status !== next)
        return problem(409, 'Choose the next available status for this task.');
      if (
        status === 'done' &&
        tasks.some(
          ({ parent_task_id, status, project_id }) =>
            project_id === item.project_id && parent_task_id === item.id && status !== 'done',
        )
      ) {
        return problem(409, 'Complete open rework before approving this task.');
      }
      item.status = next;
      if (typeof review === 'string') item.review = review.trim();
      return reply(200, taskResponse(item));
    }

    if (scopedTask?.[4] === 'accept' && req.method === 'POST') {
      const item = tasks.find(
        ({ id, project_id }) => id === Number(scopedTask[3]) && project_id === Number(scopedTask[2]),
      );
      if (!item || item.user_id !== actor?.id) return problem(404, 'Task not found.');
      if (item.status !== 'pending-accept') return problem(409, 'This task is no longer pending.');
      item.status = 'to-do';
      return reply(200, taskResponse(item));
    }

    if (req.method === 'DELETE' && scopedTask && !scopedTask[4]) {
      if (!actor) return problem(401, 'Sign in with a sprint demo account.');
      if (Number(scopedTask[1]) !== actor.id)
        return problem(403, 'user_id must match the authenticated user.');
      const index = tasks.findIndex(
        ({ id, project_id }) =>
          id === Number(scopedTask[3]) && project_id === Number(scopedTask[2]),
      );
      const item = tasks[index];
      if (!item) return problem(404, 'Task not found.');
      const allowed = item.personal
        ? actor.id === item.user_id
        : item.status === 'pending-accept' && canManage(actor.id, item.project_id);
      if (!allowed) return problem(403, 'You cannot delete this task.');
      tasks.splice(index, 1);
      for (const [notificationIndex, notification] of notifications.entries()) {
        if (notification.task_id === item.id) {
          notifications.splice(notificationIndex, 1);
          break;
        }
      }
      return reply(204);
    }

    if (req.method === 'GET') {
      const userProjects = /^\/api\/(\d+)\/projects$/.exec(path);
      if (userProjects) {
        return reply(200, Number(userProjects[1]) === accountDeletionDemoUser.id ? [] : projects);
      }
      if (actor && path === `/api/${actor.id}/notifications`) {
        return reply(200, notifications.filter(({ user_id }) => user_id === actor.id));
      }
      if (actor && path === `/api/${actor.id}/feedbacks`) return reply(200, []);
      const metadata =
        /^\/api\/(\d+)\/projects\/(\d+)\/(role|members|member-ids|sprints|purposes)$/.exec(
          path,
        );
      if (metadata) {
        const projectId = Number(metadata[2]);
        if (!projects.some(({ id }) => id === projectId)) return problem(404, 'Project not found.');
        const data = {
          role: canManage(Number(metadata[1]), projectId) ? 'manager' : 'member',
          members: teammates.map(({ id, name, fullName }) => ({
            user_id: id,
            username: name,
            fullname: fullName,
          })),
          'member-ids': teammates.map(({ id }) => id),
          sprints: sprints.filter(({ project_id }) => project_id === projectId),
          purposes: purposes.filter(({ project_id }) => project_id === projectId),
        };
        return reply(200, data[metadata[3] as keyof typeof data]);
      }
      const projectBoard = /^\/api\/(\d+)\/projects\/(\d+)\/tasks$/.exec(path);
      if (projectBoard || (scopedTask && !scopedTask[4])) {
        const [, userId, projectId, taskId] = (projectBoard ?? scopedTask)!;
        if (Number(userId) !== actor.id)
          return problem(403, 'user_id must match the authenticated user.');
        const visible = tasks.filter(
          (item) =>
            item.project_id === Number(projectId) && (!item.personal || item.user_id === actor.id),
        );
        if (!taskId) return reply(200, visible.map(taskResponse));
        const item = visible.find(({ id }) => id === Number(taskId));
        return item ? reply(200, taskResponse(item)) : problem(404, 'Task not found.');
      }

      // Older prototype calls can request tasks before a single-project scope is selected.
      const board = /^\/api\/projects\/(\d+|NaN)\/tasks$/.exec(path);
      if (board && actor) {
        return reply(
          200,
          tasks
            .filter(
              (item) =>
                (board[1] === 'NaN' || item.project_id === Number(board[1])) &&
                (!item.personal || item.user_id === actor.id),
            )
            .map(taskResponse),
        );
      }
      const detail = /^\/api\/tasks\/(\d+)(\/feedback)?$/.exec(path);
      if (detail && actor) {
        const item = tasks.find(({ id }) => id === Number(detail[1]));
        if (item && (!item.personal || item.user_id === actor.id)) {
          return reply(200, detail[2] ? [] : taskResponse(item));
        }
      }
    }

    const projectTask = /^\/api\/projects\/(\d+)\/tasks$/.exec(path);
    if (projectTask && req.method === 'POST') {
      if (!actor) return problem(401, 'Sign in with a sprint demo account.');
      const projectId = Number(projectTask[1]);
      if (!projects.some(({ id }) => id === projectId)) return problem(404, 'Project not found.');
      if (req.headers['content-type']?.startsWith('multipart/form-data')) {
        return problem(422, 'Use resource links when creating a task in the sprint demo.');
      }
      const {
        title,
        description,
        due_date,
        user_id,
        sprint_id,
        purpose_id,
        parent_task_id,
        resources,
        personal,
        is_rework,
      } = await req.json();
      const isPersonal = personal === true;
      if (isPersonal ? user_id !== actor.id : !canManage(actor.id, projectId)) {
        return problem(403, 'Only a task owner or project manager can create this task.');
      }
      const assignee = teammates.find(({ id }) => id === user_id);
      if (
        typeof description !== 'string' ||
        !description.trim() ||
        typeof due_date !== 'string' ||
        !Number.isFinite(Date.parse(due_date)) ||
        !assignee
      ) {
        return problem(422, 'Enter a task title, valid deadline, and project assignee.');
      }
      const belongsToProject = (items: { id: number; project_id: number }[], id: unknown) =>
        id == null || items.some((item) => item.id === id && item.project_id === projectId);
      if (
        !belongsToProject(sprints, sprint_id) ||
        !belongsToProject(purposes, purpose_id) ||
        !belongsToProject(
          tasks.filter(({ personal, parent_task_id }) => !personal && parent_task_id == null),
          parent_task_id,
        )
      ) {
        return problem(422, 'Select a sprint, purpose, and parent from this project.');
      }
      const attachments: unknown = resources ?? [];
      if (
        !Array.isArray(attachments) ||
        !attachments.every((link) => typeof link === 'string' && /^https?:\/\/[^\s]+$/i.test(link))
      ) {
        return problem(422, 'Enter HTTP or HTTPS resource links.');
      }
      const [firstParagraph, ...paragraphs] = description.trim().split('\n\n');
      const taskTitle = typeof title === 'string' && title.trim() ? title.trim() : firstParagraph;
      const parent = tasks.find(({ id }) => id === parent_task_id);
      if (is_rework === true && (isPersonal || parent?.status !== 'in-review')) {
        return problem(409, 'Choose a task in review before requesting rework.');
      }
      if (
        is_rework === true &&
        tasks.some(
          ({ parent_task_id: pid, status, project_id }) =>
            project_id === projectId && pid === parent_task_id && status !== 'done',
        )
      ) {
        return problem(409, 'Complete open rework before requesting another.');
      }
      const item: Task = {
        ...task(nextTaskId++, projectId, taskTitle),
        description: firstParagraph === taskTitle ? paragraphs.join('\n\n') : description.trim(),
        due_date,
        user_id: assignee.id,
        sprint_id: typeof sprint_id === 'number' ? sprint_id : null,
        purpose_id: typeof purpose_id === 'number' ? purpose_id : null,
        parent_task_id: typeof parent_task_id === 'number' ? parent_task_id : null,
        attachments,
        personal: isPersonal,
        status: isPersonal || is_rework === true ? 'to-do' : 'pending-accept',
      };
      tasks.push(item);
      return reply(201, taskResponse(item));
    }

    // ── Performance Review routes ──
    const prCyclesList = /^\/api\/projects\/(\d+)\/performance-cycles$/.exec(path);
    if (prCyclesList) {
      const projectId = Number(prCyclesList[1]);
      if (req.method === 'GET') {
        return reply(
          200,
          demoCycles.filter((c) => c.projectId === projectId),
        );
      }
      if (req.method === 'POST') {
        const body = (await req.json()) as Record<string, unknown>;
        const newCycle: ReviewCycle = {
          id: `cycle-${Date.now()}`,
          projectId,
          name: String(body.name ?? 'New Review Cycle'),
          timeSpan: `${body.startDate ?? today} – ${body.endDate ?? addDays(today, 30)}`,
          startDate: String(body.startDate ?? today),
          endDate: String(body.endDate ?? addDays(today, 30)),
          deadline: String(body.deadline ?? addDays(today, 37)),
          status: 'peer_reviewing',
          targetCount: Array.isArray(body.revieweeUserIds) ? body.revieweeUserIds.length : 1,
          memberSubmitted: false,
          hasPending: true,
        };
        demoCycles.unshift(newCycle);
        return reply(201, newCycle);
      }
    }

    const prTracking = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/tracking$/.exec(path);
    if (prTracking && req.method === 'GET') {
      const cycleId = prTracking[2];
      const cycle = demoCycles.find((c) => c.id === cycleId) ?? demoCycles[0];
      return reply(200, { ...demoSnapshot, cycle });
    }

    const prDeadline = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/deadline$/.exec(path);
    if (prDeadline && req.method === 'PATCH') {
      const cycleId = prDeadline[2];
      const cycle = demoCycles.find((c) => c.id === cycleId) ?? demoCycles[0];
      const body = (await req.json()) as Record<string, unknown>;
      if (body.extendedDeadline) cycle.deadline = String(body.extendedDeadline);
      return reply(200, cycle);
    }

    const prSkip = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/skip-pending$/.exec(path);
    if (prSkip && req.method === 'POST') {
      const cycleId = prSkip[2];
      const cycle = demoCycles.find((c) => c.id === cycleId) ?? demoCycles[0];
      cycle.status = 'manager_reviewing';
      cycle.hasPending = false;
      return reply(200, cycle);
    }

    const prReminders = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/reminders$/.exec(path);
    if (prReminders && req.method === 'POST') {
      const projectId = Number(prReminders[1]);
      const cycleId = prReminders[2];
      if (!canManage(actor.id, projectId)) return problem(403, 'Only project managers can send reminders.');
      const cycle = demoCycles.find((item) => item.id === cycleId && item.projectId === projectId);
      if (!cycle) return problem(404, 'Review cycle not found.');
      const { targets } = await req.json();
      const recipients = new Set<number>();
      if (cycle.status !== 'completed' && Array.isArray(targets)) {
        for (const target of targets) {
          if (!isObject(target) || Number(target.reviewerId) === actor.id) continue;
          const assignment = demoSnapshot.pendingReviewers.find((item) =>
            !item.skipped && item.revieweeId === target.revieweeId && item.reviewerId === target.reviewerId &&
            (item.type === 'Self-Review' ? 'self' : 'peer') === target.reviewType,
          );
          if (assignment) recipients.add(Number(assignment.reviewerId));
        }
      }
      const createdAt = new Date().toISOString();
      for (const reviewerId of recipients) {
        notifications.push(reviewReminder(reviewerId, projectId, cycle.name, createdAt, actor.id));
      }
      return reply(200, { sentCount: recipients.size, cycleId });
    }

    const prWeights =
      /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/reviewees\/([^/]+)\/weights$/.exec(path);
    if (prWeights && req.method === 'PATCH') {
      return reply(200, { calibratedPoints: 85 });
    }

    const prReviews = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/reviews\/([^/]+)$/.exec(
      path,
    );
    if (prReviews && req.method === 'PUT') {
      return reply(200, { submitted: true, updatedAt: new Date().toISOString() });
    }

    const prAi = /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/ai\/report$/.exec(path);
    if (prAi && req.method === 'POST') {
      return reply(200, {
        markdown:
          '### AI Draft Evaluation\nDemonstrates strong engineering discipline, high on-time delivery rate (89%), and thoughtful peer feedback.',
      });
    }

    const prPublish =
      /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/reviewees\/([^/]+)\/publish$/.exec(path);
    if (prPublish && req.method === 'POST') {
      const body = (await req.json()) as Record<string, unknown>;
      return reply(200, { published: true, rating: Number(body.rating ?? 5) });
    }

    const prExport =
      /^\/api\/projects\/(\d+)\/performance-cycles\/([^/]+)\/reviewees\/([^/]+)\/export$/.exec(path);
    if (prExport && req.method === 'GET') {
      return reply(200, '# Performance Review Report\n\nEvaluation summary exported successfully.');
    }

    const operation =
      /^\/api\/projects\/(\d+)\/(sprints|purposes|sprint-assignments|purpose-assignments|sprint-proposals|purpose-proposals)(?:\/([\w-]+)\/(apply))?$/.exec(
        path,
      );
    const isProposal = operation?.[2] === 'sprint-proposals' || operation?.[2] === 'purpose-proposals';
    const applyProposal = operation?.[4] === 'apply';
    const proposalDraft = (req.method === 'GET' || req.method === 'PUT') && isProposal && !applyProposal;
    if (!operation || (applyProposal && !isProposal) || (req.method !== 'POST' && !proposalDraft))
      return problem(404, 'This route is outside the sprint demo.');
    const projectId = Number(operation[1]);
    if (!actor) return problem(401, 'Sign in with a sprint demo account.');
    if (!canManage(actor.id, projectId))
      return problem(403, 'Only a project manager can make assignments.');
    const input = req.method === 'GET' ? {} : await req.json();
    const proposalId = operation[3];

    switch (operation[2]) {
      case 'sprints': {
        const dates = sprintDates(input);
        if (!dates) return problem(422, 'Enter a sprint name and a valid date range.');
        const description = typeof input.description === 'string' ? input.description.trim() : '';
        const sprint = { ...dates, id: nextSprintId++, project_id: projectId, description };
        sprints.push(sprint);
        return reply(201, sprint);
      }
      case 'purposes': {
        if (typeof input.description !== 'string' || !input.description.trim()) {
          return problem(422, 'Enter a purpose description.');
        }
        const purpose = {
          id: nextPurposeId++,
          project_id: projectId,
          description: input.description.trim(),
        };
        purposes.push(purpose);
        return reply(201, purpose);
      }
      case 'purpose-assignments': {
        const purpose = purposes.find(
          ({ id, project_id }) => id === input.purpose_id && project_id === projectId,
        );
        const ids = input.task_ids;
        if (
          proposalId ||
          !purpose ||
          !Array.isArray(ids) ||
          !ids.length ||
          !ids.every((id) => Number.isInteger(id) && id > 0) ||
          new Set(ids).size !== ids.length
        ) {
          return problem(422, 'Choose a project purpose and at least one distinct task.');
        }
        const picked = new Set(ids);
        const eligible = tasks.filter(
          ({ id, project_id, personal, purpose_id }) =>
            picked.has(id) && project_id === projectId && !personal && purpose_id === null,
        );
        if (eligible.length !== picked.size)
          return problem(409, 'One or more tasks are no longer available for assignment.');
        for (const item of eligible) item.purpose_id = purpose.id;
        organizeProposals.removeAssignments(projectId, 'purpose', picked);
        return reply(204);
      }
      case 'sprint-assignments': {
        const sprint = sprints.find(
          ({ id, project_id }) => id === input.sprint_id && project_id === projectId,
        );
        if (!sprint || !Array.isArray(input.task_ids) || !input.task_ids.length) {
          return problem(422, 'Choose a sprint and at least one task.');
        }
        const picked = new Set(input.task_ids);
        const eligible = unsprinted(projectId).filter(({ id }) => picked.has(id));
        if (picked.size !== input.task_ids.length || eligible.length !== picked.size) {
          return problem(409, 'One or more tasks are no longer available for assignment.');
        }
        for (const item of eligible) item.sprint_id = sprint.id;
        organizeProposals.removeAssignments(projectId, 'sprint', picked);
        return reply(204);
      }
      case 'purpose-proposals':
      case 'sprint-proposals': {
        const kind = operation[2] === 'sprint-proposals' ? 'sprint' : 'purpose';
        const result = organizeProposals.handle(projectId, kind, req.method ?? '', input, proposalId);
        return reply(result.status, result.body);
      }
    }
  }

  return {
    /** Answers one request; 404 when no demo route owns the path. */
    async handle(req: DemoRequest): Promise<DemoResponse> {
      try {
        return (await route(req)) ?? problem(404, 'This route is outside the sprint demo.');
      } catch {
        return problem(400, 'Invalid demo request.');
      }
    },
  };
}

export type DemoBackend = ReturnType<typeof createDemoBackend>;

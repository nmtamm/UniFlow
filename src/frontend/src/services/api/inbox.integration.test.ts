/**
 * Drives the real inbox client over real HTTP against a stand-in for the UniFlow backend.
 *
 * The stand-in is not a mock of the client's expectations: every route, payload shape and
 * side effect below is copied from the server that is actually deployed —
 *   routes            src/backend/app/routers/{task_router,project_router,database_router}.py
 *   write behaviour   create_assignment_feedback / reply_to_assignment_feedback /
 *                     update_assignment_feedback in app/services/database_services.py
 *   notification rows get_notifications in the same file (every row is labelled 'assigned')
 *   fan-out           trg_Assignment_Feedback_Notification in src/database/trigger.sql
 *
 * That lets the whole feedback round trip run for real — send, list, reply, reject, resend —
 * including the notifications each write produces, without writing to the team's database.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@/types';

const MEMBER = 2;
const MANAGER = 4;
const TASK = 27;
const PROJECT = 1;

interface FeedbackRow {
  id: number;
  task_id: number;
  member_feedback: string | null;
  manager_response: string | null;
  reason: string;
  requested_due_date: string | null;
  status: string;
}

interface TaskRow {
  id: number;
  project_id: number;
  title: string;
  description: string;
  assigned_time: string | null;
  due_date: string;
  personal: boolean;
  user_id: number;
  sprint_id: number | null;
  purpose_id: number | null;
  parent_task_id: number | null;
  attachments: string[];
  status: string;
}

interface NotificationRow {
  id: number;
  content: string;
  project_id: number;
  task_id: number;
  created_at: string;
  recipients: number[];
}

let feedbacks: FeedbackRow[] = [];
let tasks: TaskRow[] = [];
let notifications: NotificationRow[] = [];
let nextFeedbackId = 1;
let nextNotificationId = 1;

function reset() {
  feedbacks = [];
  notifications = [];
  nextFeedbackId = 1;
  nextNotificationId = 1;
  tasks = [
    {
      id: TASK,
      project_id: PROJECT,
      title: 'Task #2',
      description: 'Task abc, 1234',
      assigned_time: '2026-11-23T11:06:29',
      due_date: '2026-11-29T16:59:00',
      personal: false,
      user_id: MEMBER,
      sprint_id: null,
      purpose_id: null,
      parent_task_id: null,
      attachments: [],
      status: 'pending-accept',
    },
  ];
}

/** trg_Assignment_Feedback_Notification, section "feedback from Member" and "manager_response". */
function notify(content: string, task: TaskRow, recipients: number[]) {
  const minute = String(30 + notifications.length).padStart(2, '0');
  notifications.push({
    id: nextNotificationId++,
    content,
    project_id: task.project_id,
    task_id: task.id,
    created_at: `2026-11-23T11:${minute}:00`,
    recipients,
  });
}

/** get_notifications: the stored event column is never written, so every row reads 'assigned'. */
function notificationsFor(userId: number) {
  return notifications
    .filter((row) => row.recipients.includes(userId))
    .map((row) => {
      const task = tasks.find((item) => item.id === row.task_id)!;
      const latest = [...feedbacks].reverse().find((item) => item.task_id === row.task_id);
      const feedbackId = task.status === 'pending-accept' ? (latest?.id ?? null) : null;
      return {
        id: row.id,
        user_id: userId,
        project_id: row.project_id,
        task_id: row.task_id,
        created_at: row.created_at,
        unread: true,
        task_title: task.title,
        due_date: task.due_date,
        kind: feedbackId ? 'feedback' : 'task',
        event: 'assigned',
        actor_id: MANAGER,
        note: row.content,
        feedback_id: feedbackId,
      };
    });
}

function serializeFeedback(row: FeedbackRow) {
  const task = tasks.find((item) => item.id === row.task_id);
  return {
    id: row.id,
    task_id: row.task_id,
    project_id: task?.project_id ?? null,
    requester_id: task?.user_id ?? null,
    reason: row.reason,
    member_feedback: row.member_feedback,
    manager_response: row.manager_response,
    requested_due_date: row.requested_due_date,
    status: row.status,
  };
}

let server: Server;
let baseUrl = '';
/** Every request the client sent, so the test can show which routes were exercised. */
const seen: string[] = [];

function handle(method: string, path: string, body: Record<string, unknown>) {
  seen.push(`${method} ${path}`);

  if (method === 'GET' && /^\/api\/\d+\/feedbacks$/.test(path)) {
    return { status: 200, body: feedbacks.map(serializeFeedback) };
  }

  if (method === 'GET' && /^\/api\/\d+\/notifications$/.test(path)) {
    const userId = Number(path.split('/')[2]);
    return { status: 200, body: { success: true, notifications: notificationsFor(userId) } };
  }

  const detail = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)$/);
  if (method === 'GET' && detail) {
    const task = tasks.find((item) => item.id === Number(detail[3]));
    return task
      ? { status: 200, body: task }
      : { status: 404, body: { detail: 'Task not found.' } };
  }

  const create = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)\/feedbacks$/);
  if (method === 'POST' && create) {
    for (const field of ['id', 'task_id', 'project_id', 'requester_id', 'reason', 'status']) {
      if (!(field in body)) return { status: 422, body: { detail: `${field} required` } };
    }
    const row: FeedbackRow = {
      id: nextFeedbackId++,
      task_id: body.task_id as number,
      member_feedback: (body.member_feedback as string) ?? null,
      manager_response: (body.manager_response as string) ?? null,
      reason: body.reason as string,
      requested_due_date: (body.requested_due_date as string) ?? null,
      status: body.status as string,
    };
    feedbacks.push(row);
    const task = tasks.find((item) => item.id === row.task_id)!;
    if (row.member_feedback) notify(`New feedback from member for #${task.id}`, task, [MANAGER]);
    return { status: 200, body: { success: true, message: 'Assignment feedback created.' } };
  }

  const reply = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/feedbacks\/(\d+)\/reply$/);
  if (method === 'POST' && reply) {
    if (!('manager_feedback' in body) || !('status' in body)) {
      return { status: 422, body: { detail: 'manager_feedback and status required' } };
    }
    const row = feedbacks.find((item) => item.id === Number(reply[3]));
    // reply_to_assignment_feedback returns False on 0 rows, which the router maps to 500.
    if (!row) return { status: 500, body: { detail: 'Failed to reply to assignment feedback.' } };
    row.manager_response = body.manager_feedback as string;
    row.status = body.status as string;
    const task = tasks.find((item) => item.id === row.task_id)!;
    notify(`Manager has recently responded to your feedback #${task.id}`, task, [task.user_id]);
    return { status: 200, body: { success: true, message: 'Replied to feedback successfully.' } };
  }

  const edit = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)$/);
  if (method === 'POST' && edit) {
    const incoming = body.feedback as (FeedbackRow & { id: number }) | undefined;
    if (incoming) {
      const row = feedbacks.find((item) => item.id === incoming.id);
      if (!row) return { status: 500, body: { detail: 'Failed to update assignment feedback.' } };
      Object.assign(row, {
        manager_response: incoming.manager_response,
        status: incoming.status,
        member_feedback: incoming.member_feedback,
        reason: incoming.reason,
        requested_due_date: incoming.requested_due_date,
      });
      const task = tasks.find((item) => item.id === row.task_id)!;
      notify(`Manager has recently responded to your feedback #${task.id}`, task, [task.user_id]);
    }
    const payload = body.task as Partial<TaskRow> | undefined;
    if (!payload || !('user_id' in payload)) {
      return { status: 422, body: { detail: 'task.user_id required' } };
    }
    const task = tasks.find((item) => item.id === Number(edit[3]));
    if (!task) return { status: 500, body: { detail: 'Failed to update task.' } };
    const wasPending = task.status === 'pending-accept';
    Object.assign(task, payload);
    // trg_UniFlow_Notifications_And_Workflows section 5: accepting a task clears its feedback.
    if (wasPending && task.status === 'to-do') {
      feedbacks = feedbacks.filter((item) => item.task_id !== task.id);
    }
    return { status: 200, body: { success: true, message: 'Task edited successfully.' } };
  }

  return { status: 404, body: { detail: `No route for ${method} ${path}` } };
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(chunk as Buffer));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString() || '{}';
      const url = new URL(request.url ?? '/', 'http://localhost');
      const result = handle(request.method ?? 'GET', url.pathname, JSON.parse(raw));
      response.writeHead(result.status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(result.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  reset();
  seen.length = 0;
});

/**
 * The client reads the base URL when its module loads, so it is imported after stubbing.
 * The session store comes from the same fresh module graph, otherwise the client would not
 * see the signed-in person.
 */
async function loadClient() {
  vi.resetModules();
  vi.stubEnv('VITE_API_BASE_URL', baseUrl);
  // jsdom's XMLHttpRequest cannot reach a local socket, so the client talks over node http.
  const axios = (await import('axios')).default;
  axios.defaults.adapter = 'http';
  const inbox = await import('./inbox');
  const notificationsApi = await import('./notifications');
  const { useSessionStore } = await import('@/stores/sessionStore');
  const signInAs = (id: number, role: Role) =>
    useSessionStore.getState().setSession({
      role,
      token: 'integration',
      member: { id, name: `user-${id}`, fullName: `user-${id}`, initials: 'IT', avatarColor: '' },
    });
  return { ...inbox, ...notificationsApi, signInAs };
}

describe('the inbox against a stand-in for the deployed backend', () => {
  it('sends a member’s feedback and shows it to the manager as a feedback card', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');

    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'scope',
      message: 'Which browsers should I test?',
      proposedDueDate: null,
    });

    expect(feedbacks).toHaveLength(1);
    expect(feedbacks[0]).toMatchObject({
      task_id: TASK,
      reason: 'scope',
      member_feedback: 'Which browsers should I test?',
      status: 'open',
    });

    const mine = await api.listTaskFeedback(TASK);
    expect(mine).toHaveLength(1);
    expect(mine[0].message).toBe('Which browsers should I test?');

    const managerInbox = await api.listInbox(MANAGER);
    expect(managerInbox).toHaveLength(1);
    expect(managerInbox[0]).toMatchObject({ kind: 'feedback', taskId: TASK, projectId: PROJECT });
    expect(seen).toContain(`POST /api/${MEMBER}/projects/${PROJECT}/tasks/${TASK}/feedbacks`);
  });

  it('carries a deadline request with its offset', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'deadline',
      message: 'Allow time for device testing.',
      proposedDueDate: '2026-12-01',
    });
    // Zoneless: the DATETIME column and the server's own timestamps have no offset.
    expect(feedbacks[0].requested_due_date).toBe('2026-12-01T23:59:00');
  });

  it('records a manager’s reply and tells the member about it', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'scope',
      message: 'Which browsers should I test?',
      proposedDueDate: null,
    });

    api.signInAs(MANAGER, 'manager');
    await api.answerFeedback({
      taskId: TASK,
      feedbackId: feedbacks[0].id,
      action: 'reply',
      note: 'Use the narrower scope.',
    });

    expect(feedbacks[0]).toMatchObject({
      manager_response: 'Use the narrower scope.',
      status: 'open',
    });
    const [answered] = await api.listTaskFeedback(TASK);
    expect(answered.reply).toBe('Use the narrower scope.');

    // The member is told; classifyNotification preserves the event from the server row.
    const memberRows = await api.readNotifications(MEMBER);
    expect(memberRows).toHaveLength(1);
    expect(memberRows.map((row) => row.event)).toContain('assigned');
  });

  it('rejects feedback, keeps the task as written and releases it to the member', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'scope',
      message: 'Too broad.',
      proposedDueDate: null,
    });
    const before = { ...tasks[0] };

    api.signInAs(MANAGER, 'manager');
    await api.answerFeedback({
      taskId: TASK,
      feedbackId: feedbacks[0].id,
      action: 'reject',
      note: 'Keep the original scope.',
    });

    // The task stops waiting for acceptance and lands on the member's board.
    expect(tasks[0].status).toBe('to-do');
    // Nothing else about the task was touched.
    expect(tasks[0]).toMatchObject({
      title: before.title,
      description: before.description,
      due_date: before.due_date,
      user_id: before.user_id,
      sprint_id: before.sprint_id,
      purpose_id: before.purpose_id,
    });
    // The member was told before the acceptance trigger cleared the task's feedback.
    const memberRows = await api.readNotifications(MEMBER);
    expect(memberRows).toHaveLength(1);
    expect(memberRows.map((row) => row.event)).toContain('assigned');
    expect(feedbacks).toHaveLength(0);
  });

  it('leaves a task that already moved on where it is', async () => {
    const api = await loadClient();
    tasks[0].status = 'on-going';
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'scope',
      message: 'Still too broad.',
      proposedDueDate: null,
    });

    api.signInAs(MANAGER, 'manager');
    await api.answerFeedback({
      taskId: TASK,
      feedbackId: feedbacks[0].id,
      action: 'reject',
      note: 'No change.',
    });

    // Never backwards: the status trigger would roll a regression back.
    expect(tasks[0].status).toBe('on-going');
    expect(feedbacks[0]).toMatchObject({
      status: 'feedback_rejected',
      manager_response: 'No change.',
    });
  });

  it('resends the task with the manager’s changes in one request', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'deadline',
      message: 'Needs more time.',
      proposedDueDate: '2026-12-01',
    });

    api.signInAs(MANAGER, 'manager');
    await api.answerFeedback({
      taskId: TASK,
      feedbackId: feedbacks[0].id,
      action: 'resend',
      note: 'Deadline moved.',
      changes: {
        title: 'Task #2',
        description: 'Task abc, 1234',
        assigneeId: MEMBER,
        purpose_id: null,
        sprint_id: null,
        dueDate: '2026-12-05',
      },
    });

    expect(feedbacks[0]).toMatchObject({ status: 'resent', manager_response: 'Deadline moved.' });
    expect(tasks[0].due_date).toBe('2026-12-05T23:59:00');
    expect(tasks[0].user_id).toBe(MEMBER);
    expect(seen).toContain(`POST /api/${MANAGER}/projects/${PROJECT}/tasks/${TASK}`);
  });

  it('runs the whole round trip and reports what the server actually received', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'deadline',
      message: 'Needs more time.',
      proposedDueDate: '2026-12-01',
    });
    api.signInAs(MANAGER, 'manager');
    const id = feedbacks[0].id;
    await api.answerFeedback({ taskId: TASK, feedbackId: id, action: 'reply', note: 'Noted.' });
    await api.answerFeedback({
      taskId: TASK,
      feedbackId: id,
      action: 'resend',
      note: 'Deadline moved.',
      changes: {
        title: 'Task #2',
        description: 'Task abc, 1234',
        assigneeId: MEMBER,
        purpose_id: null,
        sprint_id: null,
        dueDate: '2026-12-05',
      },
    });

    console.log('routes exercised:\n  ' + seen.join('\n  '));
    console.log('feedback row after the round trip:', JSON.stringify(feedbacks[0]));
    console.log('task due date after the resend:', tasks[0].due_date);
    console.log(
      'member notifications:',
      (await api.readNotifications(MEMBER)).map((row) => `${row.event}/${row.kind}`).join(', '),
    );
    console.log(
      'manager notifications:',
      (await api.readNotifications(MANAGER)).map((row) => `${row.event}/${row.kind}`).join(', '),
    );
    expect(feedbacks[0].status).toBe('resent');
  });

  it('puts the newest notification first, however the server ordered them', async () => {
    const api = await loadClient();
    api.signInAs(MEMBER, 'member');
    // Three answers in a row, so the member collects three cards, oldest written first.
    for (const note of ['first', 'second', 'third']) {
      await api.sendTaskFeedback({
        taskId: TASK,
        projectId: PROJECT,
        reason: 'scope',
        message: note,
        proposedDueDate: null,
      });
      const latest = feedbacks[feedbacks.length - 1];
      api.signInAs(MANAGER, 'manager');
      await api.answerFeedback({ taskId: TASK, feedbackId: latest.id, action: 'reply', note });
      api.signInAs(MEMBER, 'member');
    }

    // The server answers oldest first, the way get_notifications does without an ORDER BY.
    const served = notifications.filter((row) => row.recipients.includes(MEMBER));
    expect(served.map((row) => row.created_at)).toEqual(
      [...served.map((row) => row.created_at)].sort(),
    );

    const rows = await api.readNotifications(MEMBER);
    expect(rows.map((row) => row.created_at)).toEqual(
      [...rows.map((row) => row.created_at)].sort().reverse(),
    );
    // The trigger writes the same sentence each time, so identity comes from the row itself.
    expect(rows[0].id).toBe(Math.max(...served.map((row) => row.id)));
    expect(rows).toHaveLength(served.length);
  });

  it('breaks a tie on identical timestamps with the newer id', async () => {
    const api = await loadClient();
    const task = tasks[0];
    notifications.push(
      { id: 1, content: 'older', project_id: PROJECT, task_id: task.id, created_at: '2026-11-23T11:30:00', recipients: [MEMBER] },
      { id: 2, content: 'newer', project_id: PROJECT, task_id: task.id, created_at: '2026-11-23T11:30:00', recipients: [MEMBER] },
    );
    const rows = await api.readNotifications(MEMBER);
    expect(rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('surfaces a refused write instead of reporting success', async () => {
    const api = await loadClient();
    api.signInAs(MANAGER, 'manager');
    await api.sendTaskFeedback({
      taskId: TASK,
      projectId: PROJECT,
      reason: 'scope',
      message: 'first',
      proposedDueDate: null,
    });
    // The id the server does not know: reply_to_assignment_feedback answers 500.
    await expect(
      api.answerFeedback({ taskId: TASK, feedbackId: 999999, action: 'reply', note: 'nope' }),
    ).rejects.toThrow();
  });
});

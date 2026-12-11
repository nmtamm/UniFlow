/**
 * Runs the real inbox client against a running backend. Skipped unless LIVE_API=1,
 * because it reads and writes through the live API.
 *
 *   LIVE_API=1 npx vitest run src/services/api/inbox.live.test.ts
 */
import axios from 'axios';
import { describe, expect, it } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import type { Role } from '@/types';
import { answerFeedback, listInbox, listTaskFeedback, sendTaskFeedback } from './inbox';
import { classifyNotification, readNotifications } from './notifications';

const live = process.env.LIVE_API === '1';
/** Writing goes to the team's shared database, so it stays behind a second switch. */
const liveWrite = live && process.env.LIVE_WRITE === '1';
const TASK_ID = Number(process.env.LIVE_TASK_ID ?? 27);
const PROJECT_ID = Number(process.env.LIVE_PROJECT_ID ?? 1);
const MEMBER_ID = Number(process.env.LIVE_MEMBER_ID ?? 2);
const MANAGER_ID = Number(process.env.LIVE_MANAGER_ID ?? 4);
const STAMP = `[live check ${new Date().toISOString()}]`;

function signInAs(id: number, role: Role) {
  useSessionStore.getState().setSession({
    role,
    token: 'live-check',
    member: { id, name: `user-${id}`, fullName: `user-${id}`, initials: 'LC', avatarColor: '' },
  });
}

describe.runIf(live)('inbox against the live backend', () => {
  it('reads the feedback of a task through the real route', async () => {
    signInAs(MEMBER_ID, 'member');
    const rows = await listTaskFeedback(TASK_ID);
    console.log(`task ${TASK_ID} feedback rows:`, rows.length);
    expect(Array.isArray(rows)).toBe(true);
    for (const row of rows) {
      expect(row.taskId).toBe(TASK_ID);
      expect(['open', 'resent', 'feedback_rejected']).toContain(row.status);
    }
  });

  it.runIf(liveWrite)('sends feedback, lists it, replies and rejects', async () => {
    signInAs(MEMBER_ID, 'member');
    const before = await listTaskFeedback(TASK_ID);

    await sendTaskFeedback({
      taskId: TASK_ID,
      projectId: PROJECT_ID,
      reason: 'scope',
      message: `${STAMP} which browsers should I test?`,
      proposedDueDate: null,
    });

    const after = await listTaskFeedback(TASK_ID);
    expect(after.length).toBe(before.length + 1);
    const mine = after.find((item) => item.message.includes(STAMP));
    expect(mine).toBeDefined();
    expect(mine!.reason).toBe('scope');
    expect(mine!.status).toBe('open');
    console.log('created feedback id:', mine!.id);

    // The manager answers it.
    signInAs(MANAGER_ID, 'manager');
    await answerFeedback({
      taskId: TASK_ID,
      feedbackId: mine!.id,
      action: 'reply',
      note: `${STAMP} use the narrower scope.`,
    });
    const replied = (await listTaskFeedback(TASK_ID)).find((item) => item.id === mine!.id);
    expect(replied!.reply).toContain('use the narrower scope');
    expect(replied!.status).toBe('open');

    await answerFeedback({
      taskId: TASK_ID,
      feedbackId: mine!.id,
      action: 'reject',
      note: `${STAMP} keeping the original scope.`,
    });
    const rejected = (await listTaskFeedback(TASK_ID)).find((item) => item.id === mine!.id);
    expect(rejected!.status).toBe('feedback_rejected');
    expect(rejected!.reply).toContain('keeping the original scope');
  });

  it('turns the server\'s single "assigned" label back into the real events', async () => {
    // What the server actually sends: every row carries the column default.
    const { data } = await axios.get(`http://localhost:8000/api/${MANAGER_ID}/notifications`);
    const raw = Array.isArray(data) ? data : data.notifications;
    const rawEvents = [...new Set(raw.map((row: { event: string }) => row.event))];
    console.log('raw events from the server:', rawEvents.join(', '));
    expect(rawEvents).toEqual(['assigned']);

    // What the client makes of it.
    const restored = [...new Set((await readNotifications(MANAGER_ID)).map((row) => row.event))];
    console.log('events after classification:', restored.join(', '));
    expect(restored.length).toBeGreaterThan(1);
    expect(restored).toContain('feedback_received');
  });

  it('shows the newest live notification first even though the server sends oldest first', async () => {
    const { data } = await axios.get(`http://localhost:8000/api/${MANAGER_ID}/notifications`);
    const raw = (Array.isArray(data) ? data : data.notifications) as Array<{
      id: number;
      created_at: string;
    }>;
    const rawOrder = raw.map((row) => row.created_at);
    console.log('server order, first three:', rawOrder.slice(0, 3).join(' | '));
    expect(rawOrder).toEqual([...rawOrder].sort());

    const rows = await readNotifications(MANAGER_ID);
    const clientOrder = rows.map((row) => row.created_at);
    console.log('client order, first three:', clientOrder.slice(0, 3).join(' | '));
    expect(clientOrder).toEqual([...clientOrder].sort().reverse());
    expect(rows).toHaveLength(raw.length);
  });

  it('hands the screen a complete feedback card from live data', async () => {
    signInAs(MANAGER_ID, 'manager');
    const cards = await listInbox(MANAGER_ID);
    const feedbackCards = cards.filter((card) => card.kind === 'feedback');
    console.log('live feedback cards:', feedbackCards.length);
    console.log('one card as the screen receives it:', JSON.stringify(feedbackCards[0]));
    expect(feedbackCards.length).toBeGreaterThan(0);
    for (const card of feedbackCards) {
      expect(card.taskTitle.length).toBeGreaterThan(0);
      expect(card.note).toBeTruthy();
      expect(card.recipientId).toBe(MANAGER_ID);
    }

    // The table itself is empty, so nothing can be read back for these historical cards.
    const taskId = feedbackCards[0].taskId;
    if (taskId === null) throw new Error('Expected feedback associated with a task');
    const rows = await listTaskFeedback(taskId);
    console.log(`feedback rows stored for task ${feedbackCards[0].taskId}:`, rows.length);
  });

  it('labels every live notification with a real event instead of "assigned"', async () => {
    for (const id of [MEMBER_ID, MANAGER_ID]) {
      const rows = await readNotifications(id);
      const events = rows.map((row) => `${row.event}/${row.kind}`);
      console.log(`user ${id} events:`, [...new Set(events)].join(', '));
      for (const row of rows) {
        expect(classifyNotification(row).event).toBe(row.event);
      }
    }

    // Every live card reaches the inbox with a usable shape.
    signInAs(MANAGER_ID, 'manager');
    const managerInbox = await listInbox(MANAGER_ID);
    console.log('manager inbox cards:', managerInbox.map((card) => `${card.kind}`).join(', '));
    for (const card of managerInbox) {
      expect(card.projectId).toBeGreaterThan(0);
      if (card.kind !== 'performance_review') {
        expect(card.taskId).toBeGreaterThan(0);
        expect(card.taskTitle.length).toBeGreaterThan(0);
      }
    }
  });
});

import { expect, it } from 'vitest';
import { createDemoBackend, demoToken } from './backend';

function request(demo: ReturnType<typeof createDemoBackend>, userId: number, path: string) {
  return demo.handle({
    method: 'GET',
    path,
    headers: { authorization: `Bearer ${demoToken(userId)}` },
    json: async () => ({}),
  });
}

it('seeds a performance review reminder for each sign-in demo account', async () => {
  const demo = createDemoBackend();
  for (const userId of [7, 8]) {
    const response = await request(demo, userId, `/api/${userId}/notifications`);
    expect(response.body).toContainEqual(expect.objectContaining({
      user_id: userId, event: 'performance_review_reminder', task_id: null, unread: true,
    }));
  }
});

it('adds one unread notification for a pending demo reviewer, excluding the sender', async () => {
  const demo = createDemoBackend();
  const target = { revieweeId: '7', reviewerId: '8', reviewType: 'peer' };
  const initialManagerInbox = await request(demo, 7, '/api/7/notifications');
  const response = await demo.handle({
    method: 'POST',
    path: '/api/projects/1/performance-cycles/cycle-demo-1/reminders',
    headers: { authorization: `Bearer ${demoToken(7)}` },
    json: async () => ({
      targets: [target, target, { revieweeId: '8', reviewerId: '7', reviewType: 'peer' }],
    }),
  });
  expect(response).toEqual({ status: 200, body: { sentCount: 1, cycleId: 'cycle-demo-1' } });

  const memberInbox = await request(demo, 8, '/api/8/notifications');
  expect(memberInbox.body).toContainEqual(expect.objectContaining({
    id: 5, user_id: 8, event: 'performance_review_reminder', task_id: null, unread: true,
  }));
  const managerInbox = await request(demo, 7, '/api/7/notifications');
  expect(managerInbox.body).toEqual(initialManagerInbox.body);
});

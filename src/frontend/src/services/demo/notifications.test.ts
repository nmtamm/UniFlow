import { expect, it } from 'vitest';
import { createDemoBackend, demoToken } from './backend';

it('marks one notification for its recipient and preserves the project-wide action', async () => {
  const demo = createDemoBackend();
  const request = (method: 'GET' | 'POST', path: string, userId?: number) =>
    demo.handle({
      method,
      path,
      headers: userId ? { authorization: `Bearer ${demoToken(userId)}` } : {},
      json: async () => ({}),
    });
  const path = '/api/7/projects/1/notifications/1/mark-read';

  expect((await request('POST', path)).status).toBe(401);
  expect((await request('POST', path, 8)).status).toBe(403);
  expect((await request('POST', '/api/7/projects/1/notifications/2/mark-read', 7)).status).toBe(404);
  expect((await request('POST', '/api/7/projects/2/notifications/1/mark-read', 7)).status).toBe(404);
  expect(await request('POST', path, 7)).toEqual({ status: 200, body: { success: true } });
  expect((await request('POST', path, 7)).status).toBe(200);
  expect((await request('GET', '/api/7/notifications', 7)).body).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 1, unread: false }),
      expect.objectContaining({ id: 3, unread: true }),
    ]),
  );
  expect((await request('GET', '/api/8/notifications', 8)).body).toContainEqual(
    expect.objectContaining({ id: 2, unread: true }),
  );

  expect((await request('POST', '/api/7/projects/1/notifications/mark-all-read', 7)).status).toBe(200);
  expect((await request('GET', '/api/7/notifications', 7)).body).toContainEqual(
    expect.objectContaining({ id: 3, unread: false }),
  );
});

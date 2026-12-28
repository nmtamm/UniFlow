import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyNotification,
  listNotifications,
  markAllRead,
  markRead,
  readNotifications,
} from '@/services/api/notifications';

afterEach(() => {
  vi.restoreAllMocks();
});

const baseRow = {
  id: 1,
  user_id: 7,
  project_id: 1,
  task_id: 10,
  created_at: '2026-11-20T09:00:00Z',
  unread: true,
  task_title: 'Write tests',
  due_date: '2026-11-21T09:00:00Z',
  kind: 'task' as const,
  event: 'assigned' as const,
  actor_id: 2,
  note: 'Assigned to you',
  feedback_id: null,
};

describe('classifyNotification', () => {
  it('returns existing event and kind or falls back to defaults', () => {
    expect(classifyNotification(baseRow)).toEqual({ event: 'assigned', kind: 'task' });
    expect(
      classifyNotification({
        ...baseRow,
        event: undefined as unknown as typeof baseRow.event,
        kind: undefined as unknown as typeof baseRow.kind,
      }),
    ).toEqual({ event: 'assigned', kind: 'task' });
  });
});

describe('readNotifications', () => {
  it('reads an array response and sorts newest first with id tie-breaker', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: [
        { ...baseRow, id: 1, created_at: '2026-11-20T09:00:00Z' },
        { ...baseRow, id: 2, created_at: '2026-11-20T09:00:00Z' },
        { ...baseRow, id: 3, created_at: '2026-11-20T10:00:00Z' },
      ],
    });
    const rows = await readNotifications(7);
    expect(rows.map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('reads a wrapped { notifications } response', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: { success: true, notifications: [baseRow] },
    });
    const rows = await readNotifications(7);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(1);
  });

  it('reads a timestamp without an offset as UTC and leaves the others alone', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: [
        {
          ...baseRow,
          id: 3,
          created_at: '2026-12-15T21:44:59.407000',
          due_date: '2026-12-16T16:59:00',
        },
        { ...baseRow, id: 2, created_at: '2026-11-20T09:00:00+07:00', due_date: '2026-11-21' },
        { ...baseRow, id: 1, created_at: '2026-11-19T09:00:00Z', due_date: null },
      ],
    });
    const rows = await readNotifications(7);
    expect(rows.map((row) => [row.created_at, row.due_date])).toEqual([
      ['2026-12-15T21:44:59.407000Z', '2026-12-16T16:59:00Z'],
      ['2026-11-20T09:00:00+07:00', '2026-11-21'],
      ['2026-11-19T09:00:00Z', null],
    ]);
  });

  it('throws when payload has no notifications array', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: { success: false, message: 'Server unavailable' },
    });
    await expect(readNotifications(7)).rejects.toThrow('Server unavailable');

    vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: { success: false } });
    await expect(readNotifications(7)).rejects.toThrow('Failed to fetch notifications.');
  });
});

describe('listNotifications', () => {
  it('maps tones and falls back to Project update when task_title is null', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: [
        { ...baseRow, id: 1, event: 'reminder', task_title: 'T1' },
        { ...baseRow, id: 2, event: 'completed', task_title: 'T2' },
        { ...baseRow, id: 3, event: 'summary_created', task_title: null, task_id: null },
      ],
    });
    const items = await listNotifications(7);
    expect(items.map((i) => ({ id: i.id, type: i.type, title: i.title }))).toEqual([
      { id: 3, type: 'info', title: 'Project update' },
      { id: 2, type: 'success', title: 'T2' },
      { id: 1, type: 'warn', title: 'T1' },
    ]);
  });
});

describe('markAllRead & markRead', () => {
  it('succeeds when response.data.success is true and throws otherwise', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: { success: true } });
    await markAllRead(7, 1);
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/notifications\/mark-all-read$/),
      undefined,
      expect.anything(),
    );

    post.mockResolvedValueOnce({ data: { success: false, message: 'Denied' } });
    await expect(markAllRead(7, 1)).rejects.toThrow('Denied');

    post.mockResolvedValueOnce({ data: { success: false } });
    await expect(markAllRead(7, 1)).rejects.toThrow('Failed to mark all notifications as read.');
  });

  it('marks a single notification read and throws on failure', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: { success: true } });
    await markRead(7, 1, 99);
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/notifications\/99\/mark-read$/),
      undefined,
      expect.anything(),
    );

    post.mockResolvedValueOnce({ data: { success: false, message: 'Not found' } });
    await expect(markRead(7, 1, 99)).rejects.toThrow('Not found');

    post.mockResolvedValueOnce({ data: { success: false } });
    await expect(markRead(7, 1, 99)).rejects.toThrow('Failed to mark notification as read.');
  });
});

import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@/types';
import { groupInboxByDay, inboxDay, inboxTime, visibleInbox } from './logic';

const task: InboxItem = {
  id: 't1',
  kind: 'task',
  recipientId: 'me',
  projectId: 'P1',
  taskId: 'T1',
  event: 'assigned',
  actorId: 'boss',
  note: null,
  createdAt: '2026-10-17T09:00',
  unread: true,
};
const feedback: InboxItem = {
  id: 'f1',
  kind: 'feedback',
  recipientId: 'me',
  projectId: 'P1',
  taskId: 'T1',
  feedbackId: 'fb1',
  createdAt: '2026-10-16T09:00',
  unread: true,
};

describe('visibleInbox', () => {
  const items = [
    task,
    feedback,
    { ...task, id: 't2', projectId: 'P2' },
    { ...task, id: 't3', recipientId: 'other' },
  ];

  it('shows a manager task and feedback cards of the projects in scope', () => {
    const roles = { P1: { me: 'manager' as const } };
    const visible = visibleInbox(items, { memberId: 'me', projectIds: ['P1'], roles });
    expect(visible.map((i) => i.id)).toEqual(['t1', 'f1']);
  });

  it('shows a member only task cards', () => {
    const roles = { P1: { me: 'member' as const } };
    const visible = visibleInbox(items, { memberId: 'me', projectIds: ['P1', 'P2'], roles });
    expect(visible.map((i) => i.id)).toEqual(['t1', 't2']);
  });

  it('applies the task or feedback filter', () => {
    const roles = { P1: { me: 'manager' as const } };
    const viewer = { memberId: 'me', projectIds: ['P1'], roles };
    expect(visibleInbox(items, viewer, 'feedback').map((i) => i.id)).toEqual(['f1']);
  });
});

describe('inbox dates', () => {
  it('groups by day and formats the time', () => {
    expect(inboxDay('2026-10-17T09:00', '2026-10-17')).toBe('Today');
    expect(inboxDay('2026-10-16T09:00', '2026-10-17')).toBe('Yesterday');
    expect(inboxDay('2026-10-12T09:00', '2026-10-17')).toBe('Earlier');
    expect(inboxTime('2026-10-17T09:05', '2026-10-17')).toBe('09:05');
    expect(inboxTime('2026-10-12T09:05', '2026-10-17')).toBe('Oct 12');
    expect(groupInboxByDay([task, feedback], '2026-10-17').map((g) => g.day)).toEqual([
      'Today',
      'Yesterday',
    ]);
  });
});

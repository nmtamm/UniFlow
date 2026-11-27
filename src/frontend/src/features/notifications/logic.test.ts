import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@/types';
import { groupInboxByDay, inboxDay, inboxTime, visibleInbox } from './logic';

const task: InboxItem = {
  id: 11,
  kind: 'task',
  recipientId: 7,
  projectId: 1,
  taskId: 4,
  event: 'assigned',
  actorId: 8,
  note: null,
  createdAt: '2026-10-17T09:00',
  unread: true,
};
const feedback: InboxItem = {
  id: 12,
  kind: 'feedback',
  recipientId: 7,
  projectId: 1,
  taskId: 4,
  feedbackId: 5,
  createdAt: '2026-10-16T09:00',
  unread: true,
};

describe('visibleInbox', () => {
  const items = [
    task,
    feedback,
    { ...task, id: 13, projectId: 2 },
    { ...task, id: 14, recipientId: 9 },
    { ...feedback, id: 15, projectId: 2 },
  ];

  it('shows a manager task and feedback cards of the projects in scope', () => {
    const managedProjects = new Set([1]);
    const visible = visibleInbox(items, { memberId: 7, projectIds: [1, 2], managedProjects });
    expect(visible.map((i) => i.id)).toEqual([11, 12, 13]);
  });

  it('shows a member only task cards', () => {
    const managedProjects = new Set<number>();
    const visible = visibleInbox(items, { memberId: 7, projectIds: [1, 2], managedProjects });
    expect(visible.map((i) => i.id)).toEqual([11, 13]);
  });

  it('applies the task or feedback filter', () => {
    const managedProjects = new Set([1]);
    const viewer = { memberId: 7, projectIds: [1], managedProjects };
    expect(visibleInbox(items, viewer, 'feedback').map((i) => i.id)).toEqual([12]);
  });

  it('hides feedback notifications for completed tasks while keeping non-feedback task items', () => {
    const managedProjects = new Set([1]);
    const replied: InboxItem = { ...task, id: 16, event: 'feedback_replied', feedbackId: 5 };
    const rejected: InboxItem = { ...task, id: 17, event: 'feedback_rejected', feedbackId: 5 };
    const completed: InboxItem = { ...task, id: 18, event: 'completed' };
    const visible = visibleInbox([task, feedback, replied, rejected, completed], {
      memberId: 7,
      projectIds: [1],
      managedProjects,
      completedTaskIds: new Set([4]),
    });
    expect(visible.map((i) => i.id)).toEqual([11, 18]);
  });
});

describe('inbox dates', () => {
  it('groups by day and formats the time', () => {
    expect(inboxDay('2026-10-17T09:00', '2026-10-17')).toBe('Today');
    expect(inboxDay('2026-10-16T09:00', '2026-10-17')).toBe('Yesterday');
    expect(inboxDay('2026-10-12T09:00', '2026-10-17')).toBe('Earlier');
    expect(inboxTime('2026-10-17T09:05', '2026-10-17')).toBe('09:05');
    expect(inboxTime('2026-10-12T09:05', '2026-10-17')).toBe('2026-10-12');
    expect(groupInboxByDay([task, feedback], '2026-10-17').map((g) => g.day)).toEqual([
      'Today',
      'Yesterday',
    ]);
  });
});

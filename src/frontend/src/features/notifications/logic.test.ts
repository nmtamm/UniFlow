import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@/types';
import {
  groupInboxByDay,
  inboxDay,
  inboxTime,
  invitationSentLabel,
  parseInvitation,
  visibleInbox,
} from './logic';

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
    const visible = visibleInbox(items, {
      memberId: 7,
      projectIds: [1, 2],
      showInvitations: false,
      managedProjects,
    });
    expect(visible.map((i) => i.id)).toEqual([11, 12, 13, 15]);
  });

  it('shows all task and feedback cards in scope addressed to the member', () => {
    const managedProjects = new Set<number>();
    const visible = visibleInbox(items, {
      memberId: 7,
      projectIds: [1, 2],
      showInvitations: false,
      managedProjects,
    });
    expect(visible.map((i) => i.id)).toEqual([11, 12, 13, 15]);
  });

  it('applies the task or feedback filter', () => {
    const managedProjects = new Set([1]);
    const viewer = { memberId: 7, projectIds: [1], showInvitations: false, managedProjects };
    expect(visibleInbox(items, viewer, 'feedback').map((i) => i.id)).toEqual([12]);
  });

  it('hides feedback notifications for completed tasks while keeping non-feedback task items', () => {
    const managedProjects = new Set([1]);
    const replied: InboxItem = { ...task, id: 16, event: 'reply', feedbackId: 5 };
    const rejected: InboxItem = { ...task, id: 17, event: 'feedback_rejected', feedbackId: 5 };
    const completed: InboxItem = { ...task, id: 18, event: 'completed' };
    const visible = visibleInbox([task, feedback, replied, rejected, completed], {
      memberId: 7,
      projectIds: [1],
      showInvitations: false,
      managedProjects,
      completedTaskIds: new Set([4]),
    });
    expect(visible.map((i) => i.id)).toEqual([11, 18]);
  });

  it('leaves invitations to the views that ask for them', () => {
    const invitation: InboxItem = {
      id: 19,
      kind: 'project_invitation',
      recipientId: 7,
      projectId: 1,
      taskId: null,
      note: 'Sam invited you to join Alpha as a member.',
      invitationStatus: 'accepted',
      createdAt: '2026-10-17T09:00',
      unread: false,
    };
    const viewer = { memberId: 7, managedProjects: new Set<number>() };
    const ids = (projectIds: number[], showInvitations: boolean) =>
      visibleInbox([task, invitation], { ...viewer, projectIds, showInvitations }).map((i) => i.id);

    // Even the project it was for does not list it once the person has joined.
    expect(ids([1], false)).toEqual([11]);
    expect(ids([1], true)).toEqual([11, 19]);
    expect(ids([], true)).toEqual([19]);
  });
});

describe('inbox dates', () => {
  it('groups by day and formats the time', () => {
    const recentTimestamp = new Date('2026-10-17T09:05:00Z');
    const recentTime = `${String(recentTimestamp.getHours()).padStart(2, '0')}:${String(
      recentTimestamp.getMinutes(),
    ).padStart(2, '0')}`;
    const olderTimestamp = new Date('2026-10-12T09:05:00Z');
    const olderDate = `${olderTimestamp.getFullYear()}-${String(
      olderTimestamp.getMonth() + 1,
    ).padStart(2, '0')}-${String(olderTimestamp.getDate()).padStart(2, '0')}`;

    expect(inboxDay('2026-10-17T09:00:00Z', '2026-10-17')).toBe('Today');
    expect(inboxDay('2026-10-16T09:00:00Z', '2026-10-17')).toBe('Yesterday');
    expect(inboxDay('2026-10-12T09:00:00Z', '2026-10-17')).toBe('Earlier');
    expect(inboxTime('2026-10-17T09:05:00Z', '2026-10-17')).toBe(recentTime);
    expect(inboxTime('2026-10-12T09:05:00Z', '2026-10-17')).toBe(olderDate);
    expect(groupInboxByDay([task, feedback], '2026-10-17').map((g) => g.day)).toEqual([
      'Today',
      'Yesterday',
    ]);
  });

  it('uses the local date when a UTC timestamp falls on a different local day', () => {
    const timestamp = '2026-10-17T23:30:00Z';
    const date = new Date(timestamp);
    const localDate = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');

    expect(inboxDay(timestamp, localDate)).toBe('Today');
  });
});

describe('parseInvitation', () => {
  it('finds the inviter and the project in the server sentence', () => {
    expect(parseInvitation('Sam invited you to join Alpha as a member.')).toEqual({
      inviter: 'Sam',
      project: 'Alpha',
    });
    expect(parseInvitation('Sam invited you to join Work as a member. as a member.')).toEqual({
      inviter: 'Sam',
      project: 'Work as a member.',
    });
  });

  it('leaves any other wording alone', () => {
    expect(parseInvitation('Kim invited you to join Beta.')).toBeNull();
  });
});

it('spells out when an invitation was sent', () => {
  expect(invitationSentLabel('2026-10-17T09:05', '2026-10-17')).toBe('Sent today at 09:05');
  expect(invitationSentLabel('2026-10-16T09:05', '2026-10-17')).toBe('Sent yesterday at 09:05');
  expect(invitationSentLabel('2026-10-02T09:05', '2026-10-17')).toBe('Sent on Oct 2, 2026');
});

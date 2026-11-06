import { describe, expect, it } from 'vitest';
import type { ExtractedTask } from '@/types';
import {
  byDueDate,
  cooldownMinutesLeft,
  dueTag,
  estimateTokens,
  groupByDeadline,
  pendingCount,
  relativeDeadline,
  visibleExtractedTasks,
} from './logic';

const base: ExtractedTask = {
  id: 'e1',
  projectId: 'P1',
  title: 'Task',
  description: '',
  assigneeId: 'alice',
  recommendedAssigneeId: 'alice',
  fitScore: 90,
  dueDate: '2026-10-18',
  rationale: '',
  candidates: [],
  confirmed: false,
  memberReady: false,
};

const tasks: ExtractedTask[] = [
  base,
  { ...base, id: 'e2', assigneeId: 'bob', confirmed: true, memberReady: true },
  { ...base, id: 'e3', projectId: 'P2', assigneeId: 'alice' },
];

describe('visibleExtractedTasks', () => {
  it('gives a manager every task in scope', () => {
    const visible = visibleExtractedTasks(tasks, {
      role: 'manager',
      memberId: 'zoe',
      projectIds: ['P1'],
    });
    expect(visible.map((t) => t.id)).toEqual(['e1', 'e2']);
  });

  it('gives a member only the tasks assigned to them', () => {
    const visible = visibleExtractedTasks(tasks, {
      role: 'member',
      memberId: 'alice',
      projectIds: ['P1', 'P2'],
    });
    expect(visible.map((t) => t.id)).toEqual(['e1', 'e3']);
  });
});

describe('pendingCount', () => {
  it('counts unconfirmed tasks for managers and unready tasks for members', () => {
    expect(pendingCount(tasks, 'manager')).toBe(2);
    expect(pendingCount(tasks.slice(1), 'member')).toBe(1);
  });
});

describe('dueTag', () => {
  it('highlights missing and urgent deadlines', () => {
    expect(dueTag(null, '2026-10-17')).toEqual({ label: 'No due date', tone: 'amber' });
    expect(dueTag('2026-10-17', '2026-10-17')).toEqual({ label: 'Due today', tone: 'red' });
    expect(dueTag('2026-10-18', '2026-10-17').tone).toBe('amber');
    expect(dueTag('2026-10-25', '2026-10-17').tone).toBe('klein');
  });
});

describe('estimateTokens', () => {
  it('charges 20% more tokens for the local Qwen model', () => {
    expect(estimateTokens('buffer', 'Gemini 1.5 Flash').tokens).toBe(1200);
    expect(estimateTokens('buffer', 'Qwen2.5-7B').tokens).toBe(1440);
  });
});

describe('groupByDeadline', () => {
  it('groups tasks by due date, earliest first, with missing deadlines last', () => {
    const groups = groupByDeadline([
      { ...base, id: 'late', dueDate: '2026-10-20' },
      { ...base, id: 'none', dueDate: null },
      { ...base, id: 'soon-a', dueDate: '2026-10-17' },
      { ...base, id: 'soon-b', dueDate: '2026-10-17' },
    ]);
    expect(groups.map((g) => g.dueDate)).toEqual(['2026-10-17', '2026-10-20', null]);
    expect(groups[0].tasks.map((t) => t.id)).toEqual(['soon-a', 'soon-b']);
  });
});

describe('relativeDeadline', () => {
  it('describes a due date relative to today', () => {
    expect(relativeDeadline('2026-10-17', '2026-10-17')).toBe('Today');
    expect(relativeDeadline('2026-10-18', '2026-10-17')).toBe('Tomorrow');
    expect(relativeDeadline('2026-10-20', '2026-10-17')).toBe('In 3 days');
    expect(relativeDeadline('2026-10-16', '2026-10-17')).toBe('1 day overdue');
    expect(relativeDeadline('2026-10-14', '2026-10-17')).toBe('3 days overdue');
  });
});

describe('byDueDate', () => {
  it('puts the earliest deadline first and missing deadlines last', () => {
    const sorted = [
      { ...base, id: 'none', dueDate: null },
      { ...base, id: 'late', dueDate: '2026-10-20' },
      { ...base, id: 'soon', dueDate: '2026-10-17' },
    ].sort(byDueDate);
    expect(sorted.map((t) => t.id)).toEqual(['soon', 'late', 'none']);
  });
});

describe('cooldownMinutesLeft', () => {
  const minute = 60_000;
  it('is 0 before the first summary and after the cooldown has passed', () => {
    expect(cooldownMinutesLeft(null, 30, 0)).toBe(0);
    expect(cooldownMinutesLeft(0, 30, 30 * minute)).toBe(0);
  });
  it('rounds the time left up to whole minutes', () => {
    expect(cooldownMinutesLeft(0, 30, 10 * minute)).toBe(20);
    expect(cooldownMinutesLeft(0, 30, 29.5 * minute)).toBe(1);
  });
});

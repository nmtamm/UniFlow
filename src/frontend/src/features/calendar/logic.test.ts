import { describe, expect, it } from 'vitest';
import type { ProjectId, Role, Task } from '@/types';
import { dayKey } from '@/utils/date';
import { calendarTasks, nearestDueDate, tasksByDay } from './logic';

function task(overrides: Partial<Task> & Pick<Task, 'id'>): Task {
  return {
    title: `Task ${overrides.id}`,
    description: '',
    projectId: 1,
    assigneeId: 7,
    status: 'to-do',
    dueDate: '2026-11-21T17:00:00+07:00',
    purpose: null,
    sprint: null,
    isPersonal: false,
    parentId: null,
    childId: null,
    sprint_id: null,
    purpose_id: null,
    assignedDate: null,
    ...overrides,
  };
}

const viewer = (roles: Array<[ProjectId, Role]>, memberId = 7) => ({
  memberId,
  roles: new Map<ProjectId, Role>(roles),
});

describe('calendarTasks', () => {
  it('shows a manager every task in the project they manage', () => {
    const tasks = [task({ id: 1 }), task({ id: 2, assigneeId: 8 })];
    expect(calendarTasks(tasks, viewer([[1, 'manager']])).map((t) => t.id)).toEqual([1, 2]);
  });

  it('shows a member only the tasks that concern them', () => {
    const tasks = [task({ id: 1 }), task({ id: 2, assigneeId: 8 })];
    expect(calendarTasks(tasks, viewer([[1, 'member']])).map((t) => t.id)).toEqual([1]);
  });

  it('respects a different role in each project', () => {
    const tasks = [
      task({ id: 1, projectId: 1, assigneeId: 8 }),
      task({ id: 2, projectId: 2, assigneeId: 8 }),
    ];
    const visible = calendarTasks(
      tasks,
      viewer([
        [1, 'manager'],
        [2, 'member'],
      ]),
    );
    expect(visible.map((t) => t.id)).toEqual([1]);
  });

  it('hides projects outside the current scope', () => {
    const tasks = [task({ id: 1, projectId: 9 })];
    expect(calendarTasks(tasks, viewer([[1, 'manager']]))).toEqual([]);
  });

  it('keeps a personal task for its owner and hides everyone else\'s', () => {
    const tasks = [
      task({ id: 1, isPersonal: true }),
      task({ id: 2, isPersonal: true, assigneeId: 8 }),
    ];
    expect(calendarTasks(tasks, viewer([[1, 'manager']])).map((t) => t.id)).toEqual([1]);
  });

  it('drops a task with no due date, since it cannot sit on a day', () => {
    const tasks = [task({ id: 1, dueDate: '' }), task({ id: 2 })];
    expect(calendarTasks(tasks, viewer([[1, 'manager']])).map((t) => t.id)).toEqual([2]);
  });

  it('keeps every status, so a month tells the whole truth', () => {
    const tasks = [
      task({ id: 1, status: 'pending-accept' }),
      task({ id: 2, status: 'in-review' }),
      task({ id: 3, status: 'done' }),
    ];
    expect(calendarTasks(tasks, viewer([[1, 'manager']])).map((t) => t.id)).toEqual([1, 2, 3]);
  });
});

describe('tasksByDay', () => {
  it('buckets a datetime with an offset under its calendar day', () => {
    const map = tasksByDay([task({ id: 1, dueDate: '2026-11-21T17:00:00+07:00' })]);
    expect([...map.keys()]).toEqual(['2026-11-21']);
  });

  it('groups several tasks due the same day', () => {
    const map = tasksByDay([
      task({ id: 1, dueDate: '2026-11-21T17:00:00+07:00' }),
      task({ id: 2, dueDate: '2026-11-21' }),
      task({ id: 3, dueDate: '2026-11-22T09:00:00' }),
    ]);
    expect(map.get('2026-11-21')?.map((t) => t.id)).toEqual([1, 2]);
    expect(map.get('2026-11-22')?.map((t) => t.id)).toEqual([3]);
  });
});

describe('nearestDueDate', () => {
  const tasks = [
    task({ id: 1, dueDate: '2026-10-02' }),
    task({ id: 2, dueDate: '2026-12-24T09:00:00' }),
    task({ id: 3, dueDate: '2027-02-01' }),
  ];

  it('prefers the next upcoming deadline', () => {
    expect(nearestDueDate(tasks, '2026-11-29')).toBe('2026-12-24');
  });

  it('falls back to the most recent past deadline', () => {
    expect(nearestDueDate(tasks, '2027-06-01')).toBe('2027-02-01');
  });

  it('answers nothing when no task has a due date', () => {
    expect(nearestDueDate([task({ id: 1, dueDate: '' })], '2026-11-29')).toBeUndefined();
  });
});

describe('dayKey', () => {
  it('cuts the time off an ISO datetime', () => {
    expect(dayKey('2026-11-21T17:00:00+07:00')).toBe('2026-11-21');
    expect(dayKey('2026-11-21')).toBe('2026-11-21');
    expect(dayKey(null)).toBe('');
    expect(dayKey(undefined)).toBe('');
  });
});

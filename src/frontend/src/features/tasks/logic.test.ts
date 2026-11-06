import { describe, expect, it } from 'vitest';
import type { Task } from '@/types';
import { DEFAULT_FILTERS, filterBoardTasks, groupTasks } from './logic';

function task(overrides: Partial<Task>): Task {
  return {
    id: 'T-1',
    projectId: 'P1',
    title: 'Task',
    description: '',
    assigneeId: 'alice',
    status: 'todo',
    dueDate: '2026-10-17',
    purpose: 'Backend',
    sprint: null,
    isPersonal: false,
    parentId: null,
    childId: null,
    ...overrides,
  };
}

const tasks: Task[] = [
  task({ id: 'A', assigneeId: 'alice', status: 'in_review', childId: 'A-R1' }),
  task({ id: 'A-R1', assigneeId: 'bob', status: 'todo', parentId: 'A' }),
  task({ id: 'B', assigneeId: 'bob', status: 'done', sprint: 'Sprint 1' }),
  task({ id: 'C', assigneeId: 'carol', projectId: 'P2' }),
  task({ id: 'SELF-1', assigneeId: 'bob', isPersonal: true }),
];

const manager = { role: 'manager' as const, memberId: 'alice', projectIds: ['P1'] };
const ids = (list: Task[]) => list.map((t) => t.id);

describe('filterBoardTasks', () => {
  it('shows a manager every project task in scope but not other people’s personal tasks', () => {
    expect(ids(filterBoardTasks(tasks, manager, DEFAULT_FILTERS))).toEqual(['A', 'A-R1', 'B']);
  });

  it('shows a member only their own tasks, linked rework tasks and their personal tasks', () => {
    const bob = { role: 'member' as const, memberId: 'bob', projectIds: ['P1', 'P2'] };
    // A is included because its rework child A-R1 belongs to bob.
    expect(ids(filterBoardTasks(tasks, bob, DEFAULT_FILTERS))).toEqual([
      'A',
      'A-R1',
      'B',
      'SELF-1',
    ]);
  });

  it('ignores the member filter for members', () => {
    const carol = { role: 'member' as const, memberId: 'carol', projectIds: ['P2'] };
    expect(ids(filterBoardTasks(tasks, carol, { ...DEFAULT_FILTERS, assigneeId: 'bob' }))).toEqual([
      'C',
    ]);
  });

  it('filters by assignee, status and sprint', () => {
    expect(
      ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, assigneeId: 'bob' })),
    ).toEqual(['A-R1', 'B']);
    expect(
      ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, status: 'in_review' })),
    ).toEqual(['A']);
    expect(
      ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, sprint: 'Sprint 1' })),
    ).toEqual(['B']);
    expect(ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, sprint: 'NONE' }))).toEqual([
      'A',
      'A-R1',
    ]);
  });
});

describe('groupTasks', () => {
  it('groups by due date relative to today', () => {
    const list = [
      task({ id: 'today', dueDate: '2026-10-17' }),
      task({ id: 'soon', dueDate: '2026-10-20' }),
      task({ id: 'later', dueDate: '2026-10-21' }),
    ];
    const groups = groupTasks(list, 'time', [], '2026-10-17');
    expect(groups.map((g) => [g.name, ids(g.tasks)])).toEqual([
      ['Due today', ['today']],
      ['Due this week', ['soon']],
      ['Upcoming / later', ['later']],
    ]);
  });

  it('groups by purpose and keeps purposes missing from the project list', () => {
    const list = [task({ id: 'x', purpose: 'Backend' }), task({ id: 'y', purpose: 'Research' })];
    const groups = groupTasks(list, 'purpose', ['Backend', 'Frontend']);
    expect(groups.map((g) => [g.name, ids(g.tasks)])).toEqual([
      ['Backend', ['x']],
      ['Frontend', []],
      ['Research', ['y']],
    ]);
  });
});

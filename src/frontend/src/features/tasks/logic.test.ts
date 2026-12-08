import { describe, expect, it } from 'vitest';
import type { Task } from '@/types';
import {
  DEFAULT_FILTERS,
  canDeleteTask,
  canEditTaskMetadata,
  canEditTaskResources,
  canMoveTask,
  editLinkRows,
  filterBoardTasks,
  groupTasks,
  type BoardViewer,
} from './logic';

const ALL_STATUSES = ['pending-accept', 'to-do', 'on-going', 'in-review', 'done'] as const;
const OPEN_STATUSES = ['pending-accept', 'to-do', 'on-going'] as const;

function task(overrides: Partial<Task>): Task {
  return {
    id: 1,
    projectId: 1,
    title: 'Task',
    description: '',
    assigneeId: 1,
    status: 'to-do',
    dueDate: '2026-10-17',
    purpose: 'Backend',
    sprint: null,
    isPersonal: false,
    parentId: null,
    childId: null,
    purpose_id: 1,
    sprint_id: null,
    ...overrides,
  };
}

const tasks = [
  task({ id: 1, assigneeId: 2, status: 'in-review' }),
  task({ id: 2, parentId: 1 }),
  task({ id: 3, assigneeId: 2, sprint_id: 2, sprint: 'Sprint 2' }),
  task({ id: 4, projectId: 2, assigneeId: 2 }),
  task({ id: 5, assigneeId: 2, isPersonal: true }),
  task({ id: 6, projectId: 2 }),
];
const manager: BoardViewer = {
  memberId: 1,
  roles: new Map([
    [1, 'manager'],
    [2, 'member'],
  ]),
};
const member: BoardViewer = {
  memberId: 1,
  roles: new Map([
    [1, 'member'],
    [2, 'member'],
  ]),
};
const ids = (items: Task[]) => items.map(({ id }) => id);

describe('task board rules', () => {
  it('shows team tasks from accessible projects and limits personal tasks to the owner', () => {
    const list = [...tasks, task({ id: 7, projectId: 3 })];
    const projectTasks = { ...DEFAULT_FILTERS, assigneeId: 'PROJECT' as const };
    expect(ids(filterBoardTasks(list, manager, projectTasks))).toEqual([1, 2, 3, 4, 6]);
    expect(ids(filterBoardTasks(list, member, projectTasks))).toEqual([1, 2, 3, 4, 6]);
    expect(ids(filterBoardTasks(list, member, { ...DEFAULT_FILTERS, assigneeId: 1 }))).toEqual([
      2, 6,
    ]);
    const owner = { ...member, memberId: 2 };
    expect(ids(filterBoardTasks(list, owner, { ...DEFAULT_FILTERS, assigneeId: 2 }))).toContain(5);
    expect(ids(filterBoardTasks(list, owner, projectTasks))).toContain(5);
  });

  it('filters by status, assignee and sprint ID', () => {
    expect(ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, assigneeId: 2 }))).toEqual([
      1, 3, 4,
    ]);
    expect(
      ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, status: 'in-review' })),
    ).toEqual([1]);
    expect(ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, sprint: '2' }))).toEqual([3]);
    expect(ids(filterBoardTasks(tasks, manager, { ...DEFAULT_FILTERS, sprint: 'NONE' }))).toEqual([
      1, 2, 4, 6,
    ]);
  });

  it('groups by the deadline date with overdue and undated cards retained', () => {
    const list = [
      task({ id: 1, dueDate: '2026-10-17T18:30:00+07:00' }),
      task({ id: 2, dueDate: '2026-10-16' }),
      task({ id: 3, dueDate: '2026-10-20' }),
      task({ id: 4, dueDate: '2026-10-21' }),
      task({ id: 5, dueDate: '' }),
    ];
    const groups = groupTasks(list, 'time', [], '2026-10-17');
    expect(groups.map((group) => [group.name, ids(group.tasks)])).toEqual([
      ['Due today', [1]],
      ['Due this week', [2, 3]],
      ['Upcoming / later', [4, 5]],
    ]);
  });

  it('keeps work with an unknown or missing purpose visible', () => {
    const list = [
      task({ id: 1 }),
      task({ id: 2, purpose: 'Research' }),
      task({ id: 3, purpose: null }),
    ];
    expect(
      groupTasks(list, 'purpose', ['Backend']).map((group) => [group.name, ids(group.tasks)]),
    ).toEqual([
      ['Backend', [1]],
      ['Research', [2]],
      ['No purpose', [3]],
    ]);
  });

  it('requires the next stage, the right actor and completion of every child', () => {
    const pending = task({ status: 'pending-accept' });
    const pendingOther = task({ status: 'pending-accept', assigneeId: 2 });
    const review = task({ status: 'in-review' });
    expect(canMoveTask(pending, 'to-do', member, [])).toBe(true);
    expect(canMoveTask(pendingOther, 'to-do', manager, [])).toBe(false);
    expect(canMoveTask(pending, 'on-going', member, [])).toBe(false);
    expect(canMoveTask(task({}), 'in-review', manager, [])).toBe(false);
    expect(canMoveTask(task({}), 'on-going', member, [])).toBe(true);
    expect(canMoveTask(task({ assigneeId: 2 }), 'on-going', member, [])).toBe(false);
    expect(canMoveTask(task({ assigneeId: 2, status: 'to-do' }), 'on-going', manager, [])).toBe(
      false,
    );
    expect(canMoveTask(task({ assigneeId: 2, status: 'on-going' }), 'in-review', manager, [])).toBe(
      false,
    );
    expect(canMoveTask(task({ assigneeId: 1, status: 'to-do' }), 'on-going', manager, [])).toBe(
      true,
    );
    expect(canMoveTask(task({ assigneeId: 1, status: 'on-going' }), 'in-review', manager, [])).toBe(
      true,
    );
    expect(canMoveTask(task({ status: 'on-going' }), 'to-do', manager, [])).toBe(false);
    expect(canMoveTask(review, 'done', member, [])).toBe(false);
    expect(canMoveTask({ ...review, isPersonal: true }, 'done', member, [])).toBe(true);
    expect(canMoveTask({ ...review, projectId: 2 }, 'done', manager, [])).toBe(false);
    expect(
      canMoveTask(review, 'done', manager, [
        task({ id: 2, parentId: 1, status: 'done' }),
        task({ id: 3, parentId: 1 }),
      ]),
    ).toBe(false);
    expect(canMoveTask(review, 'done', manager, [])).toBe(true);
  });

  it('restricts deletion to managers on pending official tasks and owners on personal tasks', () => {
    const pendingOfficial = task({ id: 10, projectId: 1, status: 'pending-accept', assigneeId: 2 });
    const pendingAssignedToMember = task({
      id: 11,
      projectId: 1,
      status: 'pending-accept',
      assigneeId: 1,
    });
    expect(canDeleteTask(pendingOfficial, manager)).toBe(true);
    expect(canDeleteTask(task({ id: 12, projectId: 1, status: 'to-do' }), manager)).toBe(false);
    expect(canDeleteTask({ ...pendingOfficial, projectId: 2 }, manager)).toBe(false);
    expect(canDeleteTask(pendingAssignedToMember, member)).toBe(false);

    for (const status of ['to-do', 'on-going', 'in-review', 'done'] as const) {
      expect(canDeleteTask(task({ isPersonal: true, assigneeId: 1, status }), member)).toBe(true);
    }
    expect(canDeleteTask(task({ isPersonal: true, assigneeId: 2, status: 'to-do' }), manager)).toBe(
      false,
    );
  });

  it('lets only a managing manager change sprint and purpose, and only before review', () => {
    for (const status of OPEN_STATUSES) {
      expect(canEditTaskMetadata(task({ status }), manager)).toBe(true);
      expect(canEditTaskMetadata(task({ status }), member)).toBe(false);
    }
    // A task under review keeps the shape the reviewer is looking at.
    for (const status of ['in-review', 'done'] as const) {
      expect(canEditTaskMetadata(task({ status }), manager)).toBe(false);
    }
    // Managing project 1 says nothing about project 2.
    expect(canEditTaskMetadata(task({ projectId: 2 }), manager)).toBe(false);
    // Sprint and purpose are project planning; a personal task has neither.
    expect(canEditTaskMetadata(task({ isPersonal: true, assigneeId: 1 }), manager)).toBe(false);
  });

  it('lets the assignee change resources too, until the task reaches review', () => {
    for (const status of OPEN_STATUSES) {
      expect(canEditTaskResources(task({ status, assigneeId: 2 }), manager)).toBe(true);
      expect(canEditTaskResources(task({ status, assigneeId: 1 }), member)).toBe(true);
      expect(canEditTaskResources(task({ status, assigneeId: 2 }), member)).toBe(false);
    }
    for (const status of ['in-review', 'done'] as const) {
      expect(canEditTaskResources(task({ status, assigneeId: 1 }), member)).toBe(false);
      expect(canEditTaskResources(task({ status, assigneeId: 2 }), manager)).toBe(false);
    }
    expect(canEditTaskResources(task({ projectId: 2, assigneeId: 1 }), manager)).toBe(true);
    expect(canEditTaskResources(task({ projectId: 3, assigneeId: 1 }), manager)).toBe(false);
  });

  it('keeps a personal task resource edit with its owner alone', () => {
    for (const status of ALL_STATUSES) {
      const personal = task({ isPersonal: true, status, assigneeId: 1 });
      expect(canEditTaskResources(personal, member)).toBe(
        !(['in-review', 'done'] as readonly string[]).includes(status),
      );
      expect(canEditTaskResources({ ...personal, assigneeId: 2 }, manager)).toBe(false);
    }
  });
});

describe('editLinkRows', () => {
  const saved = [
    { id: 500, link: 'https://spec.example.com/a' },
    { id: 501, link: 'https://spec.example.com/b' },
  ];

  it('lists the saved links first, then the ones staged in this draft', () => {
    expect(editLinkRows(saved, ['https://new.example.com'], [])).toEqual([
      { key: 'saved-500', link: 'https://spec.example.com/a', marked: false, id: 500 },
      { key: 'saved-501', link: 'https://spec.example.com/b', marked: false, id: 501 },
      { key: 'new-https://new.example.com', link: 'https://new.example.com', staged: true },
    ]);
  });

  it('draws a just-saved link once, not twice, while the draft still holds it', () => {
    // The state one render after Save: the refetch has brought the new link back from the
    // server, and the draft has not been cleared yet. The link belongs to the server now.
    const afterSave = [...saved, { id: 502, link: 'https://new.example.com' }];
    const rows = editLinkRows(afterSave, ['https://new.example.com'], []);
    expect(rows.filter(({ link }) => link === 'https://new.example.com')).toEqual([
      { key: 'saved-502', link: 'https://new.example.com', marked: false, id: 502 },
    ]);
    expect(rows).toHaveLength(3);
  });

  it('drops only the adds that landed when a save failed halfway', () => {
    const afterPartialSave = [...saved, { id: 502, link: 'https://first.example.com' }];
    const rows = editLinkRows(
      afterPartialSave,
      ['https://first.example.com', 'https://second.example.com'],
      [],
    );
    expect(rows.map(({ link }) => link)).toEqual([
      'https://spec.example.com/a',
      'https://spec.example.com/b',
      'https://first.example.com',
      'https://second.example.com',
    ]);
    expect(rows.filter(({ staged }) => staged)).toHaveLength(1);
  });

  it('marks a link the draft removed without dropping it from the list', () => {
    const rows = editLinkRows(saved, [], [501]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ id: 501, marked: true });
  });
});

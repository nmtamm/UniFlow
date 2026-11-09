import { describe, expect, it } from 'vitest';
import { db } from '@/services/mock';
import { autoOrderSprints, createTask, requestRework, updateTaskStatus } from './tasks';

describe('tasks api', () => {
  it('finishes the parent when its rework task is done', async () => {
    const { finishedParent } = await updateTaskStatus('TASK-102-R1', 'done');
    expect(finishedParent?.id).toBe('TASK-102');
    expect(db.tasks.find((t) => t.id === 'TASK-102')?.status).toBe('done');
  });

  it('creates a linked rework task for the same assignee', async () => {
    const child = await requestRework('TASK-105');
    expect(child).toMatchObject({
      id: 'TASK-105-R1',
      parentId: 'TASK-105',
      status: 'todo',
      assigneeId: 'u_chuong',
    });
    expect(db.tasks.find((t) => t.id === 'TASK-105')?.childId).toBe('TASK-105-R1');
  });

  it('auto-assigns a new task by purpose', async () => {
    const { task, autoAssigned } = await createTask({
      projectId: 'CS300_Project',
      title: 'New',
      description: '',
      assigneeId: 'AUTO',
      purpose: 'DevOps & Infrastructure',
      dueDate: '2026-10-20',
      isPersonal: false,
    });
    expect(autoAssigned).toBe(true);
    expect(task.assigneeId).toBe('u_hau');
  });

  it('creates sprints once, then only places unsprinted tasks', async () => {
    expect((await autoOrderSprints()).mode).toBe('initial');
    expect(db.tasks.every((t) => t.isPersonal || t.sprint)).toBe(true);
    expect((await autoOrderSprints()).mode).toBe('nothing_to_assign');
  });
});

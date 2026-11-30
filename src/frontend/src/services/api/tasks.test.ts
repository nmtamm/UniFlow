import axios, { AxiosError } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import {
  acceptBoardTask,
  addTaskResource,
  createTask,
  deleteBoardTask,
  getBoardTask,
  listTaskResources,
  listTasks,
  removeTaskResource,
  updateTaskMetadata,
  updateTaskStatus,
} from './tasks';

const source = {
  id: 7,
  project_id: 3,
  title: 'Implement board',
  description: 'Add tests',
  user_id: 2,
  status: 'to-do',
  due_date: null,
  personal: false,
  assigned_time: '2026-11-01T08:00:00Z',
  sprint_id: 8,
  purpose_id: 5,
  parent_task_id: 6,
  attachments: ['https://example.com/spec'],
};

afterEach(() => {
  vi.restoreAllMocks();
  useSessionStore.getState().setSession(null);
});

describe('task board API', () => {
  it('uses the project list URL and preserves task metadata', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', 'contract');
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [source] });
    expect(await listTasks(2, 3)).toEqual([
      expect.objectContaining({
        id: 7,
        projectId: 3,
        assigneeId: 2,
        status: 'to-do',
        sprint_id: 8,
        purpose_id: 5,
        parentId: 6,
        dueDate: '',
        resources: source.attachments,
      }),
    ]);
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/projects\/3\/tasks$/),
      expect.anything(),
    );
  });

  it('sends the expected status and updates the card with the saved task', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', 'contract');
    vi.spyOn(axios, 'get').mockResolvedValue({ data: source });
    const patch = vi.spyOn(axios, 'patch').mockResolvedValue({
      data: { ...source, status: 'on-going', title: 'Saved title' },
    });
    const task = await getBoardTask(7);
    expect(await updateTaskStatus(task, 'on-going', 2)).toMatchObject({
      id: 7,
      title: 'Saved title',
      status: 'on-going',
    });
    expect(patch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/2\/projects\/3\/tasks\/7\/status$/),
      { expected_status: 'to-do', status: 'on-going' },
      expect.anything(),
    );
  });

  it('reads, updates only the status in the latest record, then verifies the saved task', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', '');
    const latest = { ...source, title: 'Renamed task', due_date: '2026-11-27T17:00:00+07:00' };
    const saved = { ...latest, status: 'on-going' };
    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: source })
      .mockResolvedValueOnce({ data: latest })
      .mockResolvedValueOnce({ data: saved });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { success: true } });
    const task = await getBoardTask(7, { userId: 2, projectId: 3 });
    const url = expect.stringMatching(/\/api\/2\/projects\/3\/tasks\/7$/);
    await expect(updateTaskStatus(task, 'on-going', 2)).resolves.toMatchObject({
      id: 7,
      status: 'on-going',
      title: latest.title,
      dueDate: latest.due_date,
    });
    expect(post).toHaveBeenCalledExactlyOnceWith(url, { task: saved }, expect.anything());
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.invocationCallOrder[1]).toBeLessThan(post.mock.invocationCallOrder[0]);
    expect(get.mock.invocationCallOrder[2]).toBeGreaterThan(post.mock.invocationCallOrder[0]);
  });

  it.each([{ user_id: 4 }, { personal: true }, { status: 'in-review' }])(
    'stops before writing when the task changed by %j',
    async (changes) => {
      vi.stubEnv('VITE_TASK_BOARD_API', '');
      vi.spyOn(axios, 'get')
        .mockResolvedValueOnce({ data: source })
        .mockResolvedValueOnce({ data: { ...source, ...changes } });
      const post = vi.spyOn(axios, 'post');
      const task = await getBoardTask(7, { userId: 2, projectId: 3 });
      await expect(updateTaskStatus(task, 'on-going', 2)).rejects.toMatchObject({ status: 409 });
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('skips writing when the server already has the requested status', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', '');
    vi.spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: source })
      .mockResolvedValueOnce({ data: { ...source, status: 'on-going' } });
    const post = vi.spyOn(axios, 'post');
    const task = await getBoardTask(7, { userId: 2, projectId: 3 });
    await expect(updateTaskStatus(task, 'on-going', 2)).resolves.toMatchObject({
      status: 'on-going',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'Not authenticated'],
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])('does not fall back on HTTP %s from the task list', async (status, detail) => {
    vi.stubEnv('VITE_TASK_BOARD_API', 'contract');
    const error = new AxiosError(detail);
    error.response = { status, data: { detail } } as typeof error.response;
    const get = vi.spyOn(axios, 'get').mockRejectedValue(error);
    await expect(listTasks(2, 3)).rejects.toBe(error);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('accepts using the current backend response and reads back the saved task', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', '');
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { task_id: 7, status: 'to-do' } });
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: source });
    expect(await acceptBoardTask(7, { userId: 2, projectId: 3 })).toMatchObject({
      id: 7,
      status: 'to-do',
    });
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/tasks\/7\/accept$/),
      undefined,
      expect.objectContaining({ params: { user_id: 2 } }),
    );
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/2\/projects\/3\/tasks\/7$/),
      expect.anything(),
    );
  });

  it('uses the authenticated acceptance endpoint and returns the saved task', async () => {
    vi.stubEnv('VITE_TASK_BOARD_API', 'contract');
    useSessionStore.getState().setSession({
      role: 'member',
      token: 'test-session',
      member: { id: 2, name: 'User', fullName: 'User', initials: 'U', avatarColor: '' },
    });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: source });
    expect(await acceptBoardTask(7, { userId: 2, projectId: 3 })).toMatchObject({
      id: 7,
      status: 'to-do',
    });
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/2\/projects\/3\/tasks\/7\/accept$/),
      undefined,
      { headers: { Authorization: 'Bearer test-session' } },
    );
  });

  it('creates an official task using the unified createTask API', async () => {
    const input = {
      projectId: 3,
      title: 'Title',
      description: 'Details',
      dueDate: '2026-11-25T10:00:00Z',
      assigneeId: 2,
      personal: false,
      parentId: null,
      sprintId: 8,
      purposeId: 5,
      resources: source.attachments,
    };
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ status: 201, data: source })
      .mockResolvedValueOnce({ status: 200, data: '<html>Unexpected page</html>' });
    await createTask(input);
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/projects/3/tasks'),
      {
        title: 'Title',
        // The title travels in its own field; repeating it here would duplicate it on the card.
        description: 'Details',
        due_date: '2026-11-25T10:00:00Z',
        user_id: 2,
        personal: false,
        parent_task_id: null,
        sprint_id: 8,
        purpose_id: 5,
        resources: source.attachments,
      },
      expect.anything(),
    );
    await expect(createTask(input)).rejects.toThrow(
      'The server did not confirm task creation.',
    );
  });

  it('creates a personal task using the unified createTask API with personal: true', async () => {
    const input = {
      projectId: 3,
      title: 'Personal checklist',
      description: '',
      dueDate: '2026-11-25T10:00:00Z',
      assigneeId: 2,
      personal: true,
      resources: [],
    };
    const post = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({
        status: 201,
        data: {
          ...source,
          attachments: undefined,
          resources: [{ id: 20, task_id: source.id, link: 'https://example.com/personal' }],
          personal: true,
        },
      })
      .mockResolvedValueOnce({
        status: 201,
        data: { ...source, personal: false },
      });
    const result = await createTask(input);
    expect(result.id).toBe(source.id);
    expect(result.resources).toEqual(['https://example.com/personal']);
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/projects/3/tasks'),
      {
        title: 'Personal checklist',
        description: 'Personal checklist',
        due_date: '2026-11-25T10:00:00Z',
        user_id: 2,
        personal: true,
        parent_task_id: null,
        sprint_id: null,
        purpose_id: null,
        resources: [],
      },
      expect.anything(),
    );
    await expect(createTask(input)).rejects.toThrow(
      'The server did not confirm task creation.',
    );
  });

  it('creates a task with attached binary files using multipart/form-data', async () => {
    const fakeFile = new File(['mock content'], 'spec.pdf', { type: 'application/pdf' });
    const input = {
      projectId: 3,
      title: 'Task with files',
      description: 'Upload test',
      dueDate: '2026-11-25T10:00:00Z',
      assigneeId: 2,
      personal: false,
      resources: ['https://example.com/spec'],
      files: [fakeFile],
    };
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      status: 201,
      data: source,
    });
    const result = await createTask(input);
    expect(result.id).toBe(source.id);
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('/projects/3/tasks'),
      expect.any(FormData),
      expect.objectContaining({
        headers: expect.objectContaining({
          'Content-Type': 'multipart/form-data',
        }),
      }),
    );
  });

  it('patches only the metadata fields and names the caller', async () => {
    const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: { ...source, sprint_id: 9 } });
    const result = await updateTaskMetadata(7, { sprint_id: 9, purpose_id: null }, 4);
    expect(result.sprint_id).toBe(9);
    expect(patch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/tasks\/7$/),
      { sprint_id: 9, purpose_id: null },
      expect.objectContaining({ params: { user_id: 4 } }),
    );
  });

  it('reads links with the id each one needs to be removed', async () => {
    const rows = [{ id: 20, task_id: 7, link: 'https://example.com/spec' }];
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: rows });
    expect(await listTaskResources(7, 4)).toEqual(rows);
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/tasks\/7\/resources$/),
      expect.objectContaining({ params: { user_id: 4 } }),
    );
  });

  it('adds and removes one link at a time', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      data: { id: 20, task_id: 7, link: 'https://example.com/spec' },
    });
    await addTaskResource(7, 'https://example.com/spec', 4);
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/tasks\/7\/resources$/),
      { link: 'https://example.com/spec' },
      expect.objectContaining({ params: { user_id: 4 } }),
    );

    const del = vi.spyOn(axios, 'delete').mockResolvedValue({ status: 204, data: null });
    await removeTaskResource(7, 20, 4);
    expect(del).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/tasks\/7\/resources\/20$/),
      expect.objectContaining({ params: { user_id: 4 } }),
    );
  });

  it('deletes official and personal tasks through the unified task route', async () => {
    const del = vi.spyOn(axios, 'delete').mockResolvedValue({ status: 204, data: null });
    await deleteBoardTask({ id: 7, projectId: 3, isPersonal: false }, 4);
    expect(del).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/4\/projects\/3\/tasks\/7$/),
      expect.anything(),
    );
    await deleteBoardTask({ id: 7, projectId: 3, isPersonal: true }, 4);
    expect(del).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/4\/projects\/3\/tasks\/7$/),
      expect.anything(),
    );
  });
});

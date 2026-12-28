import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as extractionApi from './extraction';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('services/api/extraction', () => {
  it('lists extracted tasks and normalizes optional fields to null', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        {
          id: 1,
          title: 'Sync docs',
          project_id: 2,
          description: 'Desc',
          attachments: ['a.png'],
          parent_ref: 9,
          user_id: 5,
          due_date: '2026-12-20',
          purpose_id: 3,
          sprint_id: 4,
        },
        {
          id: 2,
          title: 'Minimal',
          project_id: 2,
          description: '',
        },
      ],
    });

    const tasks = await extractionApi.listExtractedTasks(7, 2);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      expect.stringContaining('/7/projects/2/extracted-tasks'),
      expect.any(Object),
    );
    expect(tasks[0]).toMatchObject({
      id: 1,
      title: 'Sync docs',
      projectId: 2,
      resources: ['a.png'],
      parentRef: 9,
      assigneeId: 5,
      dueDate: '2026-12-20',
      purpose_id: 3,
      sprint_id: 4,
      confirmed: false,
      memberReady: false,
    });
    expect(tasks[1]).toMatchObject({
      id: 2,
      resources: [],
      parentRef: null,
      assigneeId: null,
      dueDate: null,
      purpose_id: null,
      sprint_id: null,
    });
  });

  it('handles setExtractedConfirmed success, null fallback, and error branches', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { success: false, message: 'Blocked' } });
    await expect(extractionApi.setExtractedConfirmed(7, 1, 2)).rejects.toThrow('Blocked');

    mockedAxios.post.mockResolvedValueOnce({ data: { success: false } });
    await expect(extractionApi.setExtractedConfirmed(7, 1, 2)).rejects.toThrow(
      'Could not approve this candidate.',
    );

    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    expect(await extractionApi.setExtractedConfirmed(7, 1, 2)).toBeNull();

    mockedAxios.post.mockResolvedValueOnce({ data: {} });
    await expect(extractionApi.setExtractedConfirmed(7, 1, 2)).rejects.toThrow(
      'The server did not return the approved task ID.',
    );

    mockedAxios.post.mockResolvedValueOnce({ data: { task_id: 42 } });
    expect(await extractionApi.setExtractedConfirmed(7, 1, 2)).toBe(42);
  });

  it('confirms all extracted tasks or rejects when any candidate is unassigned', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [{ id: 10, title: 'Unassigned', project_id: 2, description: '' }],
    });
    await expect(extractionApi.confirmAllExtracted(7, 2)).rejects.toThrow(
      'Select an assignee for every candidate before approving all.',
    );

    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { id: 10, title: 'T1', project_id: 2, description: '', user_id: 5 },
        { id: 11, title: 'T2', project_id: 2, description: '', user_id: 6 },
      ],
    });
    mockedAxios.post.mockResolvedValue({ data: { task_id: 100 } });
    expect(await extractionApi.confirmAllExtracted(7, 2)).toBe(2);
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
  });

  it('updates, edits, and discards extracted tasks including validation and FormData', async () => {
    mockedAxios.get.mockResolvedValueOnce({ data: [] });
    await expect(extractionApi.updateExtractedTask(99, { title: 'New' }, 2, 7)).rejects.toThrow(
      'Extracted task not found.',
    );

    mockedAxios.get.mockResolvedValueOnce({
      data: [{ id: 5, title: 'Old', project_id: 2, description: 'd', user_id: 3 }],
    });
    await expect(extractionApi.updateExtractedTask(5, { title: '   ' }, 2, 7)).rejects.toThrow(
      'Task title cannot be empty.',
    );

    mockedAxios.get.mockResolvedValueOnce({
      data: [{ id: 5, title: 'Old', project_id: 2, description: 'd', user_id: 3 }],
    });
    mockedAxios.post.mockResolvedValueOnce({ data: { success: true } });
    await extractionApi.updateExtractedTask(
      5,
      {
        title: '  Updated  ',
        description: '  New desc  ',
        assigneeId: 8,
        dueDate: null,
        purpose_id: 2,
        sprint_id: 3,
        resources: ['https://example.com'],
      },
      2,
      7,
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/7/projects/2/extracted-tasks/5'),
      expect.objectContaining({
        title: 'Updated',
        description: 'New desc',
        user_id: 8,
        attachments: ['https://example.com'],
      }),
      expect.any(Object),
    );

    const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
    mockedAxios.post.mockResolvedValueOnce({ data: { success: false, message: 'Upload failed' } });
    await expect(
      extractionApi.editExtractedTask(
        7,
        2,
        {
          id: 5,
          title: 'T',
          projectId: 2,
          description: '',
          resources: [],
          parentRef: null,
          status: null,
          assigneeId: null,
          dueDate: null,
          confirmed: false,
          memberReady: false,
          purpose_id: null,
          sprint_id: null,
        },
        [file],
      ),
    ).rejects.toThrow('Upload failed');

    mockedAxios.delete.mockResolvedValueOnce({ data: { success: true } });
    await expect(extractionApi.discardExtractedTask(7, 2, 5)).resolves.toBeUndefined();

    mockedAxios.delete.mockResolvedValueOnce({ data: { success: false } });
    await expect(extractionApi.discardExtractedTask(7, 2, 5)).rejects.toThrow(
      'Failed to discard extracted task.',
    );
  });

  it('starts extraction on the real endpoint and returns its status', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: { project_id: 2, status: 'processing', message: 'Started' },
    });
    const status = await extractionApi.extractTaskRequest(7, 2);
    expect(status).toEqual({ project_id: 2, status: 'processing', message: 'Started' });
  });
});

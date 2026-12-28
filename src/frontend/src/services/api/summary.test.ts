import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProjectCheckpoints, triggerSummarize } from './summary';

afterEach(() => vi.restoreAllMocks());

describe('getProjectCheckpoints', () => {
  it('maps checkpoint data for the signed-in user and project', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({
      data: [
        {
          id: 15,
          project_id: 1,
          summary: '# Saved summary',
          checkpoint: '2026-10-21T07:30:00Z',
          is_latest: true,
        },
      ],
    });

    await expect(getProjectCheckpoints(7, 1)).resolves.toEqual([
      {
        id: 15,
        projectId: 1,
        summary: '# Saved summary',
        checkpoint: '2026-10-21T07:30:00Z',
        isLatest: true,
      },
    ]);
    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/summary\/checkpoints$/),
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it('propagates checkpoint read failures rather than presenting empty data', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));
    await expect(getProjectCheckpoints(7, 1)).rejects.toThrow('offline');
  });

  it('defaults isLatest to false when is_latest is omitted', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: [
        {
          id: 16,
          project_id: 1,
          summary: 'Old',
          checkpoint: '2026-10-20T07:30:00Z',
        },
      ],
    });

    await expect(getProjectCheckpoints(7, 1)).resolves.toEqual([
      {
        id: 16,
        projectId: 1,
        summary: 'Old',
        checkpoint: '2026-10-20T07:30:00Z',
        isLatest: false,
      },
    ]);
  });
});

describe('triggerSummarize', () => {
  it.each([undefined, 'detailed'] as const)('sends the optional depth %s', async (depth) => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      data: { status: 'processing', project_id: 1, message: 'Summary queued.' },
    });

    await expect(triggerSummarize(7, 1, depth)).resolves.toEqual({
      status: 'processing',
      projectId: 1,
      message: 'Summary queued.',
    });
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/summarize$/),
      depth ? { depth } : undefined,
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  it('propagates API errors when triggerSummarize fails', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('Conflict 409'));
    await expect(triggerSummarize(7, 1)).rejects.toThrow('Conflict 409');
  });
});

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

  it('returns an empty list if checkpoints cannot be read', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));
    await expect(getProjectCheckpoints(7, 1)).resolves.toEqual([]);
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
});

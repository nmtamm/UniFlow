import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/services/api/client';
import {
  createQueryClient,
  isBackendOfflineError,
  offlineRefetchInterval,
} from './queryClient';

describe('isBackendOfflineError', () => {
  it('detects fetch and axios network outages without HTTP status', () => {
    expect(isBackendOfflineError(new ApiError('Failed to fetch'))).toBe(true);
    expect(isBackendOfflineError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isBackendOfflineError(new ApiError('Cannot connect to server.'))).toBe(true);
    expect(isBackendOfflineError({ isAxiosError: true, code: 'ERR_NETWORK' })).toBe(true);
    expect(isBackendOfflineError({ isAxiosError: true, message: 'Network Error' })).toBe(true);
  });

  it('ignores HTTP status errors and non-network application errors', () => {
    expect(isBackendOfflineError(new ApiError('Not found', 404))).toBe(false);
    expect(isBackendOfflineError(new ApiError('Internal server error', 500))).toBe(false);
    expect(isBackendOfflineError({ isAxiosError: true, response: { status: 500 } })).toBe(false);
    expect(isBackendOfflineError(new Error('Validation failed'))).toBe(false);
    expect(isBackendOfflineError(null)).toBe(false);
  });
});

describe('offlineRefetchInterval', () => {
  it('returns false when query is healthy or failed with an HTTP status', () => {
    expect(
      offlineRefetchInterval({
        state: { status: 'success', error: null, errorUpdateCount: 0 } as never,
      }),
    ).toBe(false);

    expect(
      offlineRefetchInterval({
        state: {
          status: 'error',
          error: new ApiError('Server error', 500),
          errorUpdateCount: 1,
        } as never,
      }),
    ).toBe(false);
  });

  it('backs off from 3s up to 15s while offline', () => {
    const err = new ApiError('Failed to fetch');
    const step = (errorUpdateCount: number) =>
      offlineRefetchInterval({
        state: { status: 'error', error: err, errorUpdateCount } as never,
      });

    expect(step(1)).toBe(3_000);
    expect(step(2)).toBe(6_000);
    expect(step(3)).toBe(12_000);
    expect(step(4)).toBe(15_000);
    expect(step(8)).toBe(15_000);
  });
});

describe('createQueryClient', () => {
  it('disables autoReconnect by default in test mode and enables it when requested', () => {
    const testClient = createQueryClient();
    expect(testClient.getDefaultOptions().queries?.refetchInterval).toBe(false);
    expect(testClient.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);

    const liveClient = createQueryClient({ autoReconnect: true });
    const focusOpt = liveClient.getDefaultOptions().queries?.refetchOnWindowFocus;
    expect(typeof focusOpt).toBe('function');
    if (typeof focusOpt === 'function') {
      expect(
        focusOpt({
          state: { status: 'error', error: new ApiError('Failed to fetch') },
        } as never),
      ).toBe(true);
      expect(
        focusOpt({
          state: { status: 'error', error: new ApiError('Forbidden', 403) },
        } as never),
      ).toBe(false);
    }
  });

  it('refetches active offline peer queries as soon as another query succeeds', async () => {
    const client = createQueryClient({ autoReconnect: true });
    let cyclesOnline = false;
    const cyclesFn = vi.fn(async () => {
      if (!cyclesOnline) throw new ApiError('Failed to fetch');
      return ['cycle-1'];
    });

    // Attach an active observer so the failed query counts as active.
    const unsub = client.getQueryCache().subscribe(() => {});
    const observerPromise = client
      .fetchQuery({ queryKey: ['cycles'], queryFn: cyclesFn })
      .catch(() => undefined);
    await observerPromise;

    // Simulate an active listener on the failed query.
    const cyclesQuery = client.getQueryCache().find({ queryKey: ['cycles'] })!;
    vi.spyOn(cyclesQuery, 'isActive').mockReturnValue(true);

    const refetchSpy = vi.spyOn(client, 'refetchQueries');
    cyclesOnline = true;

    await client.fetchQuery({
      queryKey: ['health'],
      queryFn: async () => ({ ok: true }),
    });

    expect(refetchSpy).toHaveBeenCalledTimes(1);
    unsub();
    client.clear();
  });
});

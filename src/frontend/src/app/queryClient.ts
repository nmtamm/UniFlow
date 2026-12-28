import { QueryCache, QueryClient, type Query } from '@tanstack/react-query';
import { ApiError } from '@/services/api/client';

const NETWORK_ERROR_RE =
  /failed to fetch|network\s?error|load failed|cannot connect to server|econnrefused|err_connection/i;

const BASE_RECONNECT_MS = 3_000;
const MAX_RECONNECT_MS = 15_000;

/**
 * Returns true when an error indicates the backend is unreachable (offline, restarting,
 * or dropped network) rather than an HTTP 4xx/5xx application response.
 */
export function isBackendOfflineError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const candidate = error as {
    status?: unknown;
    code?: unknown;
    isAxiosError?: unknown;
    response?: unknown;
    message?: unknown;
  };

  if (typeof candidate.status === 'number') return false;
  if (candidate.response && typeof candidate.response === 'object') return false;
  if (candidate.code === 'ERR_NETWORK' || candidate.code === 'ECONNABORTED') return true;
  if (candidate.isAxiosError && !candidate.response) return true;

  if (typeof candidate.message === 'string' && NETWORK_ERROR_RE.test(candidate.message)) {
    return error instanceof ApiError || error instanceof Error;
  }

  return false;
}

/**
 * Exponential backoff interval (3s -> 6s -> 12s -> 15s) used only while a query is
 * failing due to a backend/network outage. Stops automatically once the query recovers.
 */
export function offlineRefetchInterval(query: Pick<Query, 'state'>): number | false {
  if (query.state.status !== 'error' || !isBackendOfflineError(query.state.error)) {
    return false;
  }
  const step = Math.min(Math.max(query.state.errorUpdateCount - 1, 0), 3);
  return Math.min(BASE_RECONNECT_MS * 2 ** step, MAX_RECONNECT_MS);
}

export interface CreateQueryClientOptions {
  /**
   * Automatically retry offline queries with backoff and refetch on tab focus.
   * Enabled in dev/prod; disabled by default under Vitest (`MODE === 'test'`) to keep tests deterministic.
   */
  autoReconnect?: boolean;
}

export function createQueryClient(options: CreateQueryClientOptions = {}) {
  const autoReconnect = options.autoReconnect ?? import.meta.env.MODE !== 'test';
  const ref: { client?: QueryClient } = {};

  const queryCache = new QueryCache({
    onSuccess: (_data, succeededQuery) => {
      const activeClient = ref.client;
      if (!autoReconnect || !activeClient) return;
      const hasOfflinePeers = activeClient
        .getQueryCache()
        .getAll()
        .some(
          (q) =>
            q !== succeededQuery &&
            q.isActive() &&
            q.state.status === 'error' &&
            isBackendOfflineError(q.state.error),
        );
      if (hasOfflinePeers) {
        void activeClient.refetchQueries({
          type: 'active',
          predicate: (q) => q.state.status === 'error' && isBackendOfflineError(q.state.error),
        });
      }
    },
  });

  const client = new QueryClient({
    queryCache,
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: false,
        refetchOnWindowFocus: autoReconnect
          ? (query) => query.state.status === 'error' && isBackendOfflineError(query.state.error)
          : false,
        refetchInterval: autoReconnect ? (query) => offlineRefetchInterval(query) : false,
        refetchIntervalInBackground: false,
      },
      mutations: { retry: false },
    },
  });
  ref.client = client;

  return client;
}

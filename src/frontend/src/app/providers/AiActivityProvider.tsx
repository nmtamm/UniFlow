import { useEffect, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { AiActivityContext, type AiActivity } from '@/hooks/useAiActivity';
import { useSession } from '@/hooks/useSession';
import { queryKeys } from '@/services/api';
import { apiRoot, sessionConfig } from '@/services/api/client';

export function AiActivityProvider({ children }: { children: ReactNode }) {
  const userId = useSession()?.session?.member.id;
  const client = useQueryClient();
  const { pathname } = useLocation();
  const previous = useRef<AiActivity[]>([]);
  const { data, refetch, isPending } = useQuery({
    queryKey: ['ai-activity', userId],
    enabled: Boolean(userId),
    queryFn: async ({ signal }) => {
      const response = await axios.get<AiActivity[]>(`${apiRoot}/ai/activity`, {
        ...sessionConfig(), signal, timeout: 5000,
      });
      if (!Array.isArray(response.data)) throw new Error('Invalid AI activity response');
      return response.data;
    },
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => {
      if (query.state.error) return Math.min(2500 * query.state.errorUpdateCount, 15000);
      return query.state.data?.length ? 2500 : false;
    },
  });

  const lastPath = useRef(pathname);
  useEffect(() => {
    if (userId && lastPath.current !== pathname) void refetch();
    lastPath.current = pathname;
  }, [pathname, userId, refetch]);

  // After a reload the original POST no longer has a client to refresh its results.
  useEffect(() => {
    if (!data) return;
    for (const { kind, projectId } of previous.current) {
      if (data.some((job) => job.kind === kind && job.projectId === projectId)) continue;
      if (kind === 'extract' || kind === 'summary') {
        const key = kind === 'extract'
          ? queryKeys.extractionStatus(projectId) : queryKeys.summaryStatus(projectId);
        if (client.getQueryData<{ status: string }>(key)?.status === 'processing') {
          client.setQueryData(key, null);
        }
        void client.invalidateQueries({
          queryKey: kind === 'extract' ? queryKeys.extractedTasks : queryKeys.projectCheckpoints(projectId),
        });
      }
    }
    previous.current = data;
  }, [client, data]);

  return (
    <AiActivityContext.Provider value={{ checking: Boolean(userId) && isPending, jobs: data ?? [] }}>
      {children}
    </AiActivityContext.Provider>
  );
}

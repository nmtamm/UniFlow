import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import * as projectScope from '@/hooks/useProjectScope';
import { api, queryKeys } from '@/services/api';
import { useSessionStore } from '@/stores/sessionStore';
import type { Project, ProjectSummary, SummaryProjectSettings } from '@/types';
import { useSummaryScreen } from './useSummaryScreen';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('keeps the auto-summary timer through renders and resets it on scope changes, disable and unmount', async () => {
  vi.useFakeTimers();
  const projects: Project[] = [1, 2].map((id) => ({
    id,
    name: `Project ${id}`,
    shortName: `P${id}`,
    platform: 'Discord',
    channel: '',
    description: '',
    purposes: [],
    tone: 'klein',
  }));
  let project = projects[0];
  vi.spyOn(projectScope, 'useProjectScope').mockImplementation(() => ({
    scope: project.id,
    setScope: vi.fn(),
    isAll: false,
    activeProject: project,
    projectIds: [project.id],
    projects,
    label: project.name,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }));
  useSessionStore.getState().setSession({
    role: 'manager',
    member: { id: 7, name: 'Manager', fullName: 'Manager', initials: 'M', avatarColor: '#4361ee' },
  });
  const queryClient = createQueryClient();
  for (const { id } of projects) {
    queryClient.setQueryData<SummaryProjectSettings>(queryKeys.summarySettings(id), {
      projectId: id,
      autoSummaryEnabled: true,
      minTimeMinutes: 30,
      minMessages: 10,
    });
  }
  vi.spyOn(api.summary, 'getProjectSummary').mockImplementation(
    async (projectId): Promise<ProjectSummary> => ({
      projectId,
      markdown: null,
      isNew: false,
      latestSummarizationTime: null,
      newMessagesCount: 0,
      model: null,
      tokensUsed: 0,
      reason: 'cached',
    }),
  );
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  vi.spyOn(api.summary, 'getSummaryStatus').mockResolvedValue({
    projectId: 1,
    status: 'completed',
    reason: null,
    latestCheckpointId: null,
    message: null,
    updatedAt: null,
  });
  const trigger = vi
    .spyOn(api.summary, 'triggerSummarize')
    .mockImplementation(async (projectId) => ({
      status: 'processing',
      projectId,
    }));
  const { result, rerender, unmount } = renderHook(useSummaryScreen, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  const advance = async (minutes: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(minutes * 60_000 + 10);
    });
  };

  await advance(15);
  act(() => result.current.setSearchQuery('a checkpoint'));
  await advance(15);
  expect(trigger).toHaveBeenCalledExactlyOnceWith(1);

  await advance(15);
  queryClient.setQueryData<SummaryProjectSettings>(queryKeys.summarySettings(2), {
    projectId: 2,
    autoSummaryEnabled: true,
    minTimeMinutes: 30,
    minMessages: 10,
  });
  project = projects[1];
  rerender();
  await advance(15);
  expect(trigger).toHaveBeenCalledTimes(1);
  await advance(15);
  expect(trigger).toHaveBeenLastCalledWith(2);

  await act(async () => {
    queryClient.setQueryData<SummaryProjectSettings>(
      queryKeys.summarySettings(2),
      (settings) => settings && { ...settings, autoSummaryEnabled: false },
    );
    await vi.advanceTimersByTimeAsync(10);
  });
  await advance(30);
  expect(trigger).toHaveBeenCalledTimes(2);

  await act(async () => {
    queryClient.setQueryData<SummaryProjectSettings>(
      queryKeys.summarySettings(2),
      (settings) => settings && { ...settings, autoSummaryEnabled: true },
    );
    await vi.advanceTimersByTimeAsync(10);
  });
  unmount();
  await advance(30);
  expect(trigger).toHaveBeenCalledTimes(2);
  queryClient.clear();
});

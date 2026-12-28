import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import * as projectScope from '@/hooks/useProjectScope';
import * as toastHook from '@/hooks/useToast';
import { api, queryKeys } from '@/services/api';
import { useSessionStore } from '@/stores/sessionStore';
import type { Project, SummaryStatus } from '@/types';
import { useSummaryScreen } from './useSummaryScreen';

afterEach(() => {
  vi.restoreAllMocks();
});

it('loads the latest checkpoint, lets users select older summaries, and resets selection when switching projects', async () => {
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
    isInvitations: false,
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
  const checkpoints = vi
    .spyOn(api.summary, 'getProjectCheckpoints')
    .mockImplementation(async (_userId, projectId) => [
      {
        id: projectId * 10,
        projectId,
        summary: 'Earlier summary',
        checkpoint: '2026-10-20T07:30:00Z',
        isLatest: false,
      },
      {
        id: projectId * 10 + 1,
        projectId,
        summary: `Latest summary for project ${projectId}`,
        checkpoint: '2026-10-21T07:30:00Z',
        isLatest: true,
      },
    ]);
  const { result, rerender } = renderHook(useSummaryScreen, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

  await waitFor(() => expect(result.current.selectedCheckpointId).toBe(11));
  expect(result.current.markdown).toBe('Latest summary for project 1');
  act(() => {
    result.current.selectCheckpoint(result.current.checkpoints[0]);
    result.current.setSearchQuery('earlier');
  });
  expect(result.current.markdown).toBe('Earlier summary');

  project = projects[1];
  rerender();
  await waitFor(() => expect(result.current.selectedCheckpointId).toBe(21));
  expect(result.current.markdown).toBe('Latest summary for project 2');
  expect(result.current.searchQuery).toBe('');
  expect(checkpoints.mock.calls).toEqual([
    [7, 1],
    [7, 2],
  ]);
});

function setupSummaryHookTest(
  options: { activeProject?: Project | null; projects?: Project[] } = {},
) {
  const defaultProject: Project = {
    id: 1,
    name: 'Project 1',
    shortName: 'P1',
    platform: 'Discord',
    channel: '',
    description: '',
    purposes: [],
    tone: 'klein',
  };
  let activeProject = options.activeProject === undefined ? defaultProject : options.activeProject;
  const projects = options.projects ?? (activeProject ? [activeProject] : []);

  vi.spyOn(projectScope, 'useProjectScope').mockImplementation(() => ({
    scope: activeProject?.id ?? 'ALL',
    setScope: vi.fn(),
    isAll: false,
    isInvitations: false,
    activeProject,
    projectIds: activeProject ? [activeProject.id] : [],
    projects,
    label: activeProject?.name ?? 'None',
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }));

  useSessionStore.getState().setSession({
    role: 'manager',
    member: { id: 7, name: 'Manager', fullName: 'Manager', initials: 'M', avatarColor: '#4361ee' },
  });

  const showToast = vi.fn();
  vi.spyOn(toastHook, 'useToast').mockReturnValue(showToast);
  const queryClient = createQueryClient();

  const renderResult = renderHook(useSummaryScreen, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

  return {
    ...renderResult,
    queryClient,
    showToast,
    setActiveProject: (next: Project | null) => {
      activeProject = next;
    },
  };
}

it('throws when session user_id is unavailable', () => {
  useSessionStore.getState().setSession(null);
  vi.spyOn(projectScope, 'useProjectScope').mockReturnValue({
    scope: 'ALL',
    setScope: vi.fn(),
    isAll: false,
    isInvitations: false,
    activeProject: null,
    projectIds: [],
    projects: [],
    label: 'None',
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });

  expect(() => renderHook(useSummaryScreen)).toThrow('User ID is not available in session');
});

it('disables loading and returns empty state when no active project exists', () => {
  const getCheckpoints = vi.spyOn(api.summary, 'getProjectCheckpoints');
  const { result } = setupSummaryHookTest({ activeProject: null, projects: [] });

  expect(result.current.project).toBeNull();
  expect(result.current.isLoading).toBe(false);
  expect(result.current.hasSummary).toBe(false);
  expect(result.current.selectedCheckpointId).toBeNull();
  expect(getCheckpoints).not.toHaveBeenCalled();
});

it('sets selectedCheckpointId to null and hasSummary to false when checkpoints are empty', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  const { result } = setupSummaryHookTest();

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.checkpoints).toEqual([]);
  expect(result.current.selectedCheckpointId).toBeNull();
  expect(result.current.hasSummary).toBe(false);
});

it('starts loading before the POST resolves and refreshes on completion without SSE', async () => {
  const checkpoints = vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  let finish!: () => void;
  const trigger = vi.spyOn(api.summary, 'triggerSummarize').mockImplementation(
    () => new Promise((resolve) => {
      finish = () => resolve({ projectId: 1, status: 'completed' });
    }),
  );
  const { result, showToast } = setupSummaryHookTest();
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  act(() => result.current.summarize());
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));
  act(() => result.current.summarize());
  expect(trigger).toHaveBeenCalledTimes(1);
  act(() => finish());
  await waitFor(() => expect(result.current.summaryStatus).toBe('completed'));
  expect(checkpoints).toHaveBeenCalledTimes(2);
  expect(showToast).toHaveBeenCalledTimes(1);
});

it('keeps a pending summary across navigation even if the stream reconnects with idle', async () => {
  const checkpoints = vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  let finish!: () => void;
  const post = vi.spyOn(api.summary, 'triggerSummarize').mockImplementation(
    () => new Promise((resolve) => {
      finish = () => resolve({ projectId: 1, status: 'completed' });
    }),
  );
  const page = setupSummaryHookTest();
  await waitFor(() => expect(page.result.current.isLoading).toBe(false));
  act(() => page.result.current.summarize());
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  page.unmount();
  page.queryClient.setQueryData(queryKeys.summaryStatus(1), { projectId: 1, status: 'idle' });
  const back = renderHook(useSummaryScreen, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={page.queryClient}>{children}</QueryClientProvider>
    ),
  });
  expect(back.result.current.summaryStatus).toBe('processing');
  act(() => back.result.current.summarize());
  expect(post).toHaveBeenCalledTimes(1);
  act(() => finish());
  await waitFor(() => expect(back.result.current.summaryStatus).toBe('completed'));
  await waitFor(() => expect(checkpoints).toHaveBeenCalledTimes(2));
});

it('shows an error on the remounted summary page and allows retry', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  let rejectRequest!: (error: Error) => void;
  const trigger = vi.spyOn(api.summary, 'triggerSummarize')
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectRequest = reject; }))
    .mockResolvedValueOnce({ projectId: 1, status: 'completed' });
  const page = setupSummaryHookTest();
  act(() => page.result.current.summarize());
  await waitFor(() => expect(trigger).toHaveBeenCalledTimes(1));
  page.unmount();
  const back = renderHook(useSummaryScreen, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={page.queryClient}>{children}</QueryClientProvider>
    ),
  });
  act(() => rejectRequest(new Error('Connection lost')));
  await waitFor(() => expect(back.result.current.failure?.message).toBe('Connection lost'));
  expect(back.result.current.summaryStatus).not.toBe('processing');
  act(() => back.result.current.summarize());
  await waitFor(() => expect(back.result.current.summaryStatus).toBe('completed'));
  expect(back.result.current.failure).toBeNull();
});

it('triggers summarize mutation, shows info toast, and blocks duplicate calls while processing', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  const triggerSpy = vi.spyOn(api.summary, 'triggerSummarize').mockResolvedValue({
    status: 'processing',
    projectId: 1,
    message: 'Summary queued.',
  });
  const { result, queryClient, showToast } = setupSummaryHookTest();

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  act(() => {
    result.current.summarize();
  });

  await waitFor(() => expect(triggerSpy).toHaveBeenCalledWith(7, 1));
  expect(showToast).toHaveBeenCalledWith('Summary queued.', 'info');
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'processing',
      reason: null,
      latestCheckpointId: null,
      message: null,
      updatedAt: null,
    });
  });

  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));
  act(() => {
    result.current.summarize();
  });
  expect(triggerSpy).toHaveBeenCalledTimes(1);
});

it('maps rejected triggerSummarize errors to failure state without duplicating a warn toast', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  vi.spyOn(api.summary, 'triggerSummarize').mockRejectedValue(new Error('Rate limit exceeded'));
  const { result, showToast } = setupSummaryHookTest();

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  act(() => {
    result.current.summarize();
  });

  await waitFor(() =>
    expect(result.current.failure).toEqual({
      kind: 'unknown',
      message: 'Rate limit exceeded',
    }),
  );
  expect(showToast).not.toHaveBeenCalled();
  expect(result.current.summaryStatus).not.toBe('processing');
});

it('invalidates checkpoints, selects newest checkpoint, and shows success toast on SSE processing -> completed', async () => {
  const getCheckpoints = vi
    .spyOn(api.summary, 'getProjectCheckpoints')
    .mockResolvedValueOnce([
      {
        id: 10,
        projectId: 1,
        summary: 'First',
        checkpoint: '2026-10-20T07:30:00Z',
        isLatest: true,
      },
    ])
    .mockResolvedValueOnce([
      {
        id: 10,
        projectId: 1,
        summary: 'First',
        checkpoint: '2026-10-20T07:30:00Z',
        isLatest: false,
      },
      {
        id: 11,
        projectId: 1,
        summary: 'Newest',
        checkpoint: '2026-10-21T07:30:00Z',
        isLatest: true,
      },
    ]);

  const { result, queryClient, showToast } = setupSummaryHookTest();
  await waitFor(() => expect(result.current.selectedCheckpointId).toBe(10));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'processing',
      reason: null,
      latestCheckpointId: null,
      message: null,
      updatedAt: null,
    });
  });
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'completed',
      reason: null,
      latestCheckpointId: 11,
      message: 'Summary ready!',
      updatedAt: null,
    });
  });

  await waitFor(() => expect(getCheckpoints).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.selectedCheckpointId).toBe(11));
  expect(showToast).toHaveBeenCalledWith('Summary ready!', 'success');
});

it('shows warn toast on SSE processing -> failed transition', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  const { result, queryClient, showToast } = setupSummaryHookTest();
  await waitFor(() => expect(result.current.isLoading).toBe(false));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'processing',
      reason: null,
      latestCheckpointId: null,
      message: null,
      updatedAt: null,
    });
  });
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'failed',
      reason: null,
      latestCheckpointId: null,
      message: 'Gemini timeout',
      updatedAt: null,
    });
  });

  await waitFor(() => expect(showToast).toHaveBeenCalledWith('Gemini timeout', 'warn'));
});

it('does not fire a false toast when switching projects while previous project is processing', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  const p1: Project = {
    id: 1,
    name: 'Project 1',
    shortName: 'P1',
    platform: 'Discord',
    channel: '',
    description: '',
    purposes: [],
    tone: 'klein',
  };
  const p2: Project = { ...p1, id: 2, name: 'Project 2', shortName: 'P2' };

  const { result, rerender, queryClient, showToast, setActiveProject } = setupSummaryHookTest({
    activeProject: p1,
    projects: [p1, p2],
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));

  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'processing',
      reason: null,
      latestCheckpointId: null,
      message: null,
      updatedAt: null,
    });
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(2), {
      projectId: 2,
      status: 'completed',
      reason: null,
      latestCheckpointId: null,
      message: 'Old completion',
      updatedAt: null,
    });
  });
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));

  setActiveProject(p2);
  rerender();
  await waitFor(() => expect(result.current.project?.id).toBe(2));
  expect(showToast).not.toHaveBeenCalled();
});

it('sets failure state when triggerSummarize rejects so SummaryCard can render FailureCallout', async () => {
  /** Known Defect #8: useSummaryScreen.ts only shows a toast and never sets failure state. */
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  vi.spyOn(api.summary, 'triggerSummarize').mockRejectedValue(new Error('All models failed'));
  const { result } = setupSummaryHookTest();

  await waitFor(() => expect(result.current.isLoading).toBe(false));
  act(() => {
    result.current.summarize();
  });

  await waitFor(() => expect(result.current.failure).not.toBeNull());
});

it('clears processing state when POST returns idle after an intermediate SSE processing event', async () => {
  vi.spyOn(api.summary, 'getProjectCheckpoints').mockResolvedValue([]);
  let resolvePost!: () => void;
  vi.spyOn(api.summary, 'triggerSummarize').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolvePost = () =>
          resolve({
            projectId: 1,
            status: 'idle',
            message: 'Shared AI is cooling down. Please try again shortly.',
          });
      }),
  );

  const { result, queryClient, showToast } = setupSummaryHookTest();
  await waitFor(() => expect(result.current.isLoading).toBe(false));

  act(() => {
    result.current.summarize();
  });
  await waitFor(() => expect(result.current.summaryStatus).toBe('processing'));

  // Simulate an intermediate SSE processing update replacing the optimistic cache object.
  act(() => {
    queryClient.setQueryData<SummaryStatus>(queryKeys.summaryStatus(1), {
      projectId: 1,
      status: 'processing',
      reason: null,
      latestCheckpointId: null,
      message: null,
      updatedAt: '2026-12-28T19:27:40Z',
    });
  });

  act(() => {
    resolvePost();
  });

  await waitFor(() => expect(result.current.summaryStatus).toBeNull());
  expect(showToast).toHaveBeenCalledWith(
    'Shared AI is cooling down. Please try again shortly.',
    'warn',
  );
});

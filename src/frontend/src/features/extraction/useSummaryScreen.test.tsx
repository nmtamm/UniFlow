import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import * as projectScope from '@/hooks/useProjectScope';
import { api } from '@/services/api';
import { useSessionStore } from '@/stores/sessionStore';
import type { Project } from '@/types';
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
  const checkpoints = vi.spyOn(api.summary, 'getProjectCheckpoints').mockImplementation(
    async (_userId, projectId) => [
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
    ],
  );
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
  expect(checkpoints.mock.calls).toEqual([[7, 1], [7, 2]]);
});

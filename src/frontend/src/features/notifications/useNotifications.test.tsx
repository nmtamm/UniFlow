import { QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { queryKeys } from '@/services/api';
import { useModalsStore } from '@/stores/modalsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { useCheckInPrompt, useNotificationEvents } from './useNotifications';

afterEach(() => {
  useModalsStore.getState().closeModal();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function SseHarness() {
  useNotificationEvents();
  return null;
}

function PromptHarness() {
  useCheckInPrompt();
  return null;
}

describe('useNotificationEvents', () => {
  it('connects to SSE stream and handles notification, summary_status, extraction_status, reminder, and task events', async () => {
    useSessionStore.getState().setSession({
      role: 'member',
      token: 'tok',
      member: { id: 7, name: 'Alex', fullName: 'Alex Nguyen', initials: 'AN', avatarColor: '' },
    });
    useProjectScopeStore.getState().setScope(1);

    vi.spyOn(axios, 'get').mockImplementation((url: string) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (path === '/api/7/projects') return Promise.resolve({ data: [{ id: 1, name: 'UniFlow' }] });
      if (path.endsWith('/role')) return Promise.resolve({ data: 'member' });
      return Promise.resolve({ data: [] });
    });

    const encoder = new TextEncoder();
    const payload = [
      'event: notification\ndata: ping\n\n',
      'event: summary_status\ndata: completed\n\n',
      'event: extraction_status\ndata: processing\n\n',
      'event: reminder\ndata: check\n\n',
      'event: task\ndata: updated\n\n',
    ].join('');

    let readCount = 0;
    const cancel = vi.fn(() => Promise.resolve());
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: {
        getReader: () => ({
          read: async () => {
            if (readCount === 0) {
              readCount += 1;
              return { value: encoder.encode(payload), done: false };
            }
            return { value: undefined, done: true };
          },
          cancel,
        }),
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = createQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const setDataSpy = vi.spyOn(qc, 'setQueryData');

    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SseHarness />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.notifications });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.inbox });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.checkIn });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.tasks });
    });

    expect(setDataSpy).toHaveBeenCalledWith(queryKeys.summaryStatus(1), expect.any(Function));
    expect(setDataSpy).toHaveBeenCalledWith(queryKeys.extractionStatus(1), expect.any(Function));

    unmount();
  });
});

describe('useCheckInPrompt', () => {
  it('closes an open checkIn modal when switching to All projects scope', async () => {
    useSessionStore.getState().setSession({
      role: 'member',
      token: 'tok',
      member: { id: 7, name: 'Alex', fullName: 'Alex Nguyen', initials: 'AN', avatarColor: '' },
    });
    useProjectScopeStore.getState().setScope('ALL');
    useModalsStore.getState().openModal({ id: 'checkIn' });

    vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });

    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter>
          <PromptHarness />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(useModalsStore.getState().modal).toBeNull());
  });
});

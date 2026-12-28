import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, queryKeys } from '@/services/api';
import { ExtractTasksButton } from './ExtractionActions';
import { useExtractedTaskActions, useExtractionBadge, useExtractionStatus } from './useExtraction';
import { useConfirmAll } from './useExtractionCommands';

const mockOpenModal = vi.fn();
const mockShowToast = vi.fn();
const mockRole: { isManager: boolean; role: 'manager' | 'member'; member: { id: number; name: string } } = {
  isManager: true,
  role: 'manager',
  member: { id: 7, name: 'Manager' },
};
const mockScope = {
  scope: '1',
  projectIds: [1],
  projects: [{ id: 1, name: 'Alpha', platform: 'Discord', channel: '#dev' }],
};

vi.mock('@/hooks/useModals', () => ({ useModals: () => ({ openModal: mockOpenModal }) }));
vi.mock('@/hooks/useToast', () => ({ useToast: () => mockShowToast }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => mockRole }));
vi.mock('@/hooks/useProjectScope', () => ({ useProjectScope: () => mockScope }));
vi.mock('@/hooks/useSession', () => ({
  useSession: () => ({ session: { member: { id: 7, name: 'Manager' } } }),
}));

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

beforeEach(() => {
  vi.restoreAllMocks();
  mockOpenModal.mockReset();
  mockShowToast.mockReset();
  mockRole.isManager = true;
  mockRole.role = 'manager';
  mockScope.scope = '1';
});

describe('ExtractionActions and live extraction hooks', () => {
  it('ExtractTasksButton triggers extraction for manager and refreshes for member', async () => {
    const user = userEvent.setup();
    const { client, wrapper } = makeWrapper();
    let accept!: () => void;
    const extractSpy = vi.spyOn(api.extraction, 'extractTaskRequest').mockImplementation(
      () =>
        new Promise((resolve) => {
          accept = () => resolve({ project_id: 1, status: 'processing', message: 'Queued' });
        }),
    );

    const { rerender } = render(<ExtractTasksButton />, { wrapper });
    await user.click(screen.getByRole('button', { name: 'Extract new tasks' }));

    await waitFor(() => expect(extractSpy).toHaveBeenCalledWith(7, 1));
    // No POST response or SSE event yet.
    const loading = await screen.findByRole('button', { name: 'Extracting…' });
    expect(loading).toBeDisabled();
    expect(loading.querySelector('.spin')).toBeInTheDocument();
    await user.click(loading);
    expect(extractSpy).toHaveBeenCalledTimes(1);

    act(() => accept());
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('Queued', 'info'));
    expect(screen.getByRole('button', { name: 'Extracting…' })).toBeDisabled();

    // Simulate SSE completion transition
    act(() => {
      client.setQueryData(queryKeys.extractionStatus(1), {
        project_id: 1,
        status: 'completed',
        message: 'Done extracting!',
      });
    });
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith('Done extracting!', 'success'),
    );
    expect(screen.getByRole('button', { name: 'Extract new tasks' })).toBeEnabled();

    // Simulate member view
    mockRole.isManager = false;
    mockRole.role = 'member';
    rerender(<ExtractTasksButton />);
    const refreshBtn = screen.getByRole('button', { name: 'Refresh' });
    await user.click(refreshBtn);
    expect(refreshBtn).toBeEnabled();
  });

  it('keeps extraction pending across navigation and refreshes results without SSE', async () => {
    const { client, wrapper } = makeWrapper();
    const user = userEvent.setup();
    let finish!: () => void;
    const post = vi.spyOn(api.extraction, 'extractTaskRequest').mockImplementation(
      () => new Promise((resolve) => {
        finish = () => resolve({ project_id: 1, status: 'completed', message: 'Ready' });
      }),
    );
    client.setQueryData(queryKeys.extractedTasks, []);
    const page = render(<ExtractTasksButton />, { wrapper });
    await user.click(screen.getByRole('button', { name: 'Extract new tasks' }));
    await screen.findByRole('button', { name: 'Extracting…' });
    page.unmount();

    mockScope.scope = '2';
    const other = render(<ExtractTasksButton />, { wrapper });
    expect(screen.getByRole('button', { name: 'Extract new tasks' })).toBeEnabled();
    mockScope.scope = '1';
    other.rerender(<ExtractTasksButton />);
    const button = screen.getByRole('button', { name: 'Extracting…' });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(post).toHaveBeenCalledTimes(1);
    other.unmount();
    act(() => finish());
    await waitFor(() => expect(client.getQueryState(queryKeys.extractedTasks)?.isInvalidated).toBe(true));
    render(<ExtractTasksButton />, { wrapper });
    expect(screen.getByRole('button', { name: 'Extract new tasks' })).toBeEnabled();
  });

  it('does not restart the spinner when a processing acknowledgement arrives after completion', async () => {
    const { client, wrapper } = makeWrapper();
    let acknowledge!: () => void;
    vi.spyOn(api.extraction, 'extractTaskRequest').mockImplementation(
      () => new Promise((resolve) => {
        acknowledge = () => resolve({ project_id: 1, status: 'processing', message: 'Queued' });
      }),
    );
    const { result } = renderHook(() => useExtractionStatus(), { wrapper });
    act(() => result.current.triggerExtraction());
    await waitFor(() => expect(acknowledge).toBeDefined());
    act(() => {
      client.setQueryData(queryKeys.extractionStatus(1), { project_id: 1, status: 'completed' });
      acknowledge();
    });
    await waitFor(() => expect(result.current.isExtracting).toBe(false));
    expect(result.current.extractionStatus).toBe('completed');
  });

  it('useExtractionStatus handles failed extraction and failed SSE transition', async () => {
    const { client, wrapper } = makeWrapper();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(api.extraction, 'extractTaskRequest').mockRejectedValueOnce(new Error('Network fail'));

    const { result } = renderHook(() => useExtractionStatus(), { wrapper });
    act(() => result.current.triggerExtraction());
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        'Task extraction failed. Please try again later.',
        'warn',
      ),
    );

    act(() => {
      client.setQueryData(queryKeys.extractionStatus(1), {
        project_id: 1,
        status: 'processing',
        message: null,
      });
    });
    await waitFor(() => expect(result.current.extractionStatus).toBe('processing'));
    act(() => {
      client.setQueryData(queryKeys.extractionStatus(1), {
        project_id: 1,
        status: 'failed',
        message: 'LLM timeout',
      });
    });
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('LLM timeout', 'warn'));
  });

  it('useConfirmAll confirms all tasks or warns on error, and useExtractionBadge counts pending', async () => {
    const { wrapper } = makeWrapper();
    const confirmSpy = vi.spyOn(api.extraction, 'confirmAllExtracted').mockResolvedValueOnce(2);
    const onDone = vi.fn();

    const { result } = renderHook(() => useConfirmAll(), { wrapper });
    act(() => result.current(onDone));
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledWith(7, 1));
    expect(mockShowToast).toHaveBeenCalledWith(
      'All extracted tasks confirmed and synced to the task board!',
      'success',
    );
    expect(onDone).toHaveBeenCalled();

    confirmSpy.mockRejectedValueOnce(new Error('Missing assignee'));
    act(() => result.current());
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith('Missing assignee', 'warn'));

    vi.spyOn(api.extraction, 'listExtractedTasks').mockResolvedValueOnce([
      {
        id: 1,
        title: 'Task 1',
        projectId: 1,
        description: '',
        resources: [],
        parentRef: null,
        status: null,
        assigneeId: 7,
        dueDate: null,
        confirmed: false,
        memberReady: false,
        purpose_id: null,
        sprint_id: null,
      },
    ]);
    const badgeHook = renderHook(() => useExtractionBadge(), { wrapper });
    await waitFor(() => expect(badgeHook.result.current).toBe(1));

    const updateSpy = vi.spyOn(api.extraction, 'updateExtractedTask').mockResolvedValue(undefined);
    const actionsHook = renderHook(() => useExtractedTaskActions(), { wrapper });
    act(() => actionsHook.result.current.setAssignee.mutate({ id: 1, assigneeid: 9 }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith(1, { assigneeId: 9 }, 1, 7));
  });
});

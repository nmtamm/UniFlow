import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';

const mockRole = {
  isManager: true,
  member: { id: 7, name: 'Alex', fullName: 'Alex Nguyen', initials: 'AN', avatarColor: '' },
};
const mockScope = { scope: '1', isAll: false };
const mockSnapshot = {
  cycle: { id: 'c1', name: 'Q4', status: 'peer_reviewing' },
  reviewees: [],
};
const mutateAsync = vi.fn().mockResolvedValue({ id: 'c2', markdown: 'ai-md' });
const mutate = vi.fn();

vi.mock('@/hooks/useRole', () => ({ useRole: () => mockRole }));
vi.mock('@/hooks/useProjectScope', () => ({ useProjectScope: () => mockScope }));

vi.mock('@/components/layout', () => ({
  Topbar: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      <div>{actions}</div>
    </header>
  ),
}));

vi.mock('@/features/performance-review', () => ({
  usePerformanceCycles: () => ({ data: [{ id: 'c1', name: 'Q4' }], isLoading: false, isError: false }),
  useCycleTracking: () => ({ data: mockSnapshot, isLoading: false, isError: false, isSuccess: true, isFetching: false, refetch: vi.fn() }),
  useProjectMembersForCycle: () => ({ data: [] }),
  useProjectTasksForCycle: () => ({ data: [], isSuccess: true }),
  usePerformanceReviewMutations: () => ({
    createCycle: { mutateAsync, isPending: false },
    deleteCycle: { mutateAsync, isPending: false },
    updateWeight: { mutateAsync },
    upsertReport: { mutateAsync },
    generateAiReport: { mutateAsync },
    skipPending: { mutateAsync, isPending: false },
    sendReminder: { mutateAsync },
    saveManagerDraft: { mutateAsync },
    publishFinal: { mutateAsync },
    completeCycle: { mutateAsync, isPending: false },
    exportReport: { mutateAsync },
    resolveDeadline: { mutate, isPending: false },
  }),
  CyclesOverview: ({
    onOpenWorkspace,
    onOpenTracking,
    onOpenFinalReport,
    onOpenResolveDeadline,
  }: {
    onOpenWorkspace: (id: string) => void;
    onOpenTracking: (id: string) => void;
    onOpenFinalReport: (id: string) => void;
    onOpenResolveDeadline: (id: string) => void;
  }) => (
    <div data-testid="cycles-overview">
      <button type="button" onClick={() => onOpenWorkspace('c1')}>
        Open workspace
      </button>
      <button type="button" onClick={() => onOpenTracking('c1')}>
        Open tracking
      </button>
      <button type="button" onClick={() => onOpenFinalReport('c1')}>
        Open final report
      </button>
      <button type="button" onClick={() => onOpenResolveDeadline('c1')}>
        Open resolve deadline
      </button>
    </div>
  ),
  MemberWorkspace: ({ onReturnOverview }: { onReturnOverview: () => void }) => (
    <div data-testid="member-workspace">
      <button type="button" onClick={onReturnOverview}>
        Return from workspace
      </button>
    </div>
  ),
  ManagerCalibration: ({
    onReturnOverview,
    onCompleteCycle,
  }: {
    onReturnOverview: () => void;
    onCompleteCycle: () => Promise<void>;
  }) => (
    <div data-testid="manager-calibration">
      <button type="button" onClick={onReturnOverview}>
        Return from calibration
      </button>
      <button type="button" onClick={() => void onCompleteCycle()}>
        Complete cycle
      </button>
    </div>
  ),
  FinalReport: ({ onReturn }: { onReturn: () => void }) => (
    <div data-testid="final-report">
      <button type="button" onClick={onReturn}>
        Return from final
      </button>
    </div>
  ),
  CreateCycleModal: ({
    onClose,
    onLaunch,
  }: {
    onClose: () => void;
    onLaunch: (input: unknown) => Promise<void>;
  }) => (
    <div data-testid="create-cycle-modal">
      <button type="button" onClick={() => void onLaunch({})}>
        Launch
      </button>
      <button type="button" onClick={onClose}>
        Close create
      </button>
    </div>
  ),
  ResolveDeadlineModal: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="resolve-deadline-modal">
      <button type="button" onClick={onClose}>
        Close resolve
      </button>
    </div>
  ),
}));

import { PerformanceReviewPage } from './PerformanceReviewPage';

function renderPage() {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <PerformanceReviewPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockRole.isManager = true;
  mockScope.scope = '1';
  mockScope.isAll = false;
  mutateAsync.mockReset().mockResolvedValue({ id: 'c2', markdown: 'ai-md' });
  mutate.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PerformanceReviewPage', () => {
  it('shows EmptyState when scope is All projects', () => {
    mockScope.isAll = true;
    renderPage();
    expect(screen.getByText('Select a project')).toBeVisible();
  });

  it('switches between manager overview, calibration, final report, create modal, and resolve modal', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByTestId('cycles-overview')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Create Review Cycle' }));
    expect(screen.getByTestId('create-cycle-modal')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Launch' }));
    expect(await screen.findByTestId('manager-calibration')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Complete cycle' }));
    expect(await screen.findByTestId('final-report')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Return from final' }));
    expect(screen.getByTestId('cycles-overview')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Open resolve deadline' }));
    expect(screen.getByTestId('resolve-deadline-modal')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close resolve' }));
    expect(screen.queryByTestId('resolve-deadline-modal')).toBeNull();
  });

  it('opens MemberWorkspace for non-manager and hides Create Review Cycle button', async () => {
    mockRole.isManager = false;
    const user = userEvent.setup();
    renderPage();

    expect(screen.queryByRole('button', { name: 'Create Review Cycle' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open workspace' }));
    expect(await screen.findByTestId('member-workspace')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Return from workspace' }));
    expect(screen.getByTestId('cycles-overview')).toBeVisible();
  });
});

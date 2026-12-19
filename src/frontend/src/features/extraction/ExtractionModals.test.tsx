import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';
import { AiSummaryModal } from './AiSummaryModal';
import { TaskDivisionModal } from './TaskDivisionModal';

const mockNavigate = vi.fn();
const mockShowToast = vi.fn();
const mockRole = { isManager: true, role: 'manager' as const, member: { id: 7, name: 'Manager' } };
const mockScope = {
  scope: '1',
  projectIds: [1],
  projects: [{ id: 1, name: 'Alpha', platform: 'Discord', channel: '#dev' }],
};
const mockMembers = [
  {
    id: 7,
    name: 'Manager',
    fullName: 'Manager',
    initials: 'MG',
    avatarColor: '#4361ee',
    focus: 'Backend',
    skillFit: 92,
    skills: ['Python', 'SQL'],
    velocity: 110,
  },
  {
    id: 8,
    name: 'Alex',
    fullName: 'Alex',
    initials: 'AL',
    avatarColor: '#10b981',
  },
];

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});
vi.mock('@/hooks/useToast', () => ({ useToast: () => mockShowToast }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => mockRole }));
vi.mock('@/hooks/useProjectScope', () => ({ useProjectScope: () => mockScope }));
vi.mock('@/hooks/useSession', () => ({
  useSession: () => ({ session: { member: { id: 7, name: 'Manager' } } }),
}));
vi.mock('@/hooks/useWorkspace', () => ({ useScopeMembers: () => mockMembers }));

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  mockNavigate.mockReset();
  mockShowToast.mockReset();
  mockRole.isManager = true;
  mockRole.role = 'manager';
});

describe('AiSummaryModal', () => {
  it('configures scope, model, depth, custom window and runs summary', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.spyOn(api.extraction, 'listSummaries').mockResolvedValue({
      1: {
        projectId: 1,
        channel: '#dev',
        platform: 'Discord',
        bufferedMessages: 5,
        lastSync: '2026-12-19',
        model: 'Gemini 1.5 Flash',
        tokensUsed: 1200,
        text: 'Summary',
      },
    });
    const runSpy = vi.spyOn(api.extraction, 'runSummary').mockResolvedValue({
      projectId: 1,
      channel: '#dev',
      platform: 'Discord',
      bufferedMessages: 5,
      lastSync: '2026-12-19',
      model: 'Qwen2.5-7B',
      tokensUsed: 2172,
      text: 'Done',
    });

    renderWithProviders(<AiSummaryModal onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByText(/Recent unread buffer \(5 messages in #dev\)/)).toBeInTheDocument(),
    );

    await user.click(screen.getByLabelText(/Custom time window/));
    expect(screen.getByLabelText('From date')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('2. AI model'), 'Qwen2.5-7B');
    await user.selectOptions(screen.getByLabelText('3. Output depth'), 'detailed');

    await user.click(screen.getByRole('button', { name: 'Confirm & generate summary' }));

    await waitFor(() =>
      expect(runSpy).toHaveBeenCalledWith(1, {
        scope: 'custom',
        model: 'Qwen2.5-7B',
        depth: 'detailed',
      }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/extraction');
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('2,172 tokens consumed'),
      'success',
    );
  });

  it('shows error banner when runSummary fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(api.extraction, 'listSummaries').mockResolvedValue({
      1: {
        projectId: 1,
        channel: '#dev',
        platform: 'Discord',
        bufferedMessages: 2,
        lastSync: '2026-12-19',
        model: 'Gemini 1.5 Flash',
        tokensUsed: 0,
        text: '',
      },
    });
    vi.spyOn(api.extraction, 'runSummary').mockRejectedValueOnce(new Error('No channel synced'));

    renderWithProviders(<AiSummaryModal onClose={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Confirm & generate summary' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Confirm & generate summary' }));
    expect(await screen.findByText('No channel synced')).toBeInTheDocument();
  });
});

describe('TaskDivisionModal', () => {
  it('renders capability cards for managers and approves all', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.spyOn(api.tasks, 'listTasks').mockResolvedValue([
      {
        id: 1,
        title: 'API work',
        projectId: 1,
        description: '',
        assigneeId: 7,
        status: 'on-going',
        dueDate: null,
        purpose: null,
        sprint: null,
        isPersonal: false,
        parentId: null,
        childId: null,
        sprint_id: null,
        purpose_id: null,
        assignedDate: null,
      },
    ]);
    const confirmSpy = vi.spyOn(api.extraction, 'confirmAllExtracted').mockResolvedValue(1);

    renderWithProviders(<TaskDivisionModal onClose={onClose} />);
    expect(await screen.findByText('Manager (Backend)')).toBeInTheDocument();
    expect(screen.getByText('92% match')).toBeInTheDocument();
    expect(await screen.findByText('1 active tasks')).toBeInTheDocument();
    expect(screen.getByText('Python')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Approve & sync to task board' }));
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledWith(7, 1));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows manager-only notice for non-manager members', () => {
    mockRole.isManager = false;
    mockRole.role = 'member' as unknown as 'manager';
    renderWithProviders(<TaskDivisionModal onClose={vi.fn()} />);
    expect(
      screen.getByText('Only project managers can access task allocation.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Approve & sync to task board' }),
    ).not.toBeInTheDocument();
  });
});

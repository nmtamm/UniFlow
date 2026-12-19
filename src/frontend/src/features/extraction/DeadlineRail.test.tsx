import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeadlineRail } from './DeadlineRail';
import type { DeadlineItem } from './logic';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

const mockRole = { isManager: true, member: { id: 10, name: 'Alex' } };
vi.mock('@/hooks/useRole', () => ({ useRole: () => mockRole }));

const members: Record<number, { id: number; name: string; fullName: string; initials: string; avatarColor: string }> = {
  10: { id: 10, name: 'Alex', fullName: 'Alex', initials: 'AL', avatarColor: '#4361ee' },
  20: { id: 20, name: 'Sam', fullName: 'Sam', initials: 'SA', avatarColor: '#10b981' },
};
vi.mock('@/hooks/useWorkspace', () => ({
  useMemberLookup: () => (id: number | null) => (id ? members[id] : undefined),
}));

beforeEach(() => {
  mockNavigate.mockReset();
  mockRole.isManager = true;
  mockRole.member = { id: 10, name: 'Alex' };
});

const sampleItems: DeadlineItem[] = [
  { id: 1, title: 'Ship API', dueDate: '2026-12-22', assigneeId: 10, confirmed: true, memberReady: true },
  { id: 2, title: 'Write docs', dueDate: '2026-12-25', assigneeId: 20, confirmed: false, memberReady: false },
  { id: 3, title: 'Triage backlog', dueDate: null, assigneeId: null, confirmed: false, memberReady: false },
];

describe('DeadlineRail', () => {
  it('renders empty state for manager and member', () => {
    const { rerender } = render(
      <MemoryRouter>
        <DeadlineRail items={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Deadlines from the chat')).toBeInTheDocument();
    expect(
      screen.getByText('No tasks were found in these messages. Summarize new messages to look again.'),
    ).toBeInTheDocument();

    mockRole.isManager = false;
    rerender(
      <MemoryRouter>
        <DeadlineRail items={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Your deadlines from the chat')).toBeInTheDocument();
    expect(
      screen.getByText('Nothing from the chat is assigned to you right now.'),
    ).toBeInTheDocument();
  });

  it('renders grouped deadlines for manager and navigates to /extraction', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DeadlineRail items={sampleItems} />
      </MemoryRouter>,
    );

    expect(screen.getByText('3 tasks')).toBeInTheDocument();
    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getAllByText('Needs your review')).toHaveLength(2);
    expect(screen.getByText('No one assigned')).toBeInTheDocument();
    expect(screen.getByText('No deadline in the chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review tasks' }));
    expect(mockNavigate).toHaveBeenCalledWith('/extraction');
  });

  it('filters to member tasks and navigates to /notifications', async () => {
    mockRole.isManager = false;
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DeadlineRail items={[sampleItems[0], { ...sampleItems[1], assigneeId: 10 }]} />
      </MemoryRouter>,
    );

    expect(screen.getByText('2 tasks')).toBeInTheDocument();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText('Waiting for you')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open my tasks' }));
    expect(mockNavigate).toHaveBeenCalledWith('/notifications');
  });
});

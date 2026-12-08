import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { CycleTrackingSnapshot } from '@/types';
import { MemberWorkspace } from './MemberWorkspace';

it('keeps assignments editable during peer_reviewing regardless of skipped and auto-saves drafts', async () => {
  const user = userEvent.setup();
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-test',
      projectId: 1,
      name: 'Quarterly review',
      timeSpan: 'Jan – Mar',
      startDate: '2027-01-01',
      endDate: '2027-03-31',
      deadline: '2027-04-19',
      status: 'peer_reviewing',
      targetCount: 2,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '1',
        name: 'Alex',
        isSelf: true,
        submitted: false,
        skipped: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: 'Saved self-review',
      },
      {
        id: '2',
        name: 'Sam',
        isSelf: false,
        submitted: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: '',
      },
    ],
  };
  const onSaveReport = vi.fn().mockResolvedValue(undefined);
  const onGenerateAiReport = vi.fn();
  render(
    <MemberWorkspace
      snapshot={snapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={onSaveReport}
      onGenerateAiReport={onGenerateAiReport}
    />,
  );

  const editor = within(screen.getByRole('region', { name: 'Markdown Report Editor' }));
  expect(editor.queryByText('Skipped')).not.toBeInTheDocument();
  expect(editor.getByRole('textbox')).toHaveValue('Saved self-review');
  expect(editor.getByRole('textbox')).not.toHaveAttribute('readonly');
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeEnabled();
  expect(editor.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();
  expect(screen.getByText('2 remaining')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Sam.*Peer Review/ }));
  expect(editor.getByText('All changes saved · Auto-save on')).toBeInTheDocument();
  await user.type(editor.getByRole('textbox'), 'Peer draft');
  expect(editor.getByText('Unsaved changes · Saving automatically...')).toBeInTheDocument();
  await waitFor(
    () => {
      expect(onSaveReport).toHaveBeenCalledWith({
        targetUserId: '2',
        kind: 'peer',
        markdown: 'Peer draft',
        submit: false,
      });
    },
    { timeout: 2000 },
  );
  expect(await editor.findByText(/All changes saved automatically/)).toBeInTheDocument();
  await user.click(editor.getByRole('button', { name: 'Submit Review' }));
  expect(onSaveReport).toHaveBeenCalledWith({
    targetUserId: '2',
    kind: 'peer',
    markdown: 'Peer draft',
    submit: true,
  });
});

it('shows only MarkdownPreview without AI or edit/submit controls when cycle is manager_reviewing', () => {
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-locked',
      projectId: 1,
      name: 'Oct Calibration',
      timeSpan: 'Oct 1 – Oct 31',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      deadline: '2026-11-15T16:59:00Z',
      status: 'manager_reviewing',
      targetCount: 1,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '2',
        name: 'Sam',
        isSelf: false,
        submitted: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: '### Final Summary\n- Delivered all milestones.',
      },
    ],
  };

  render(
    <MemberWorkspace
      snapshot={snapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  const editor = within(screen.getByRole('region', { name: 'Markdown Report Editor' }));
  expect(editor.queryByRole('textbox')).not.toBeInTheDocument();
  expect(editor.getByRole('heading', { name: 'Final Summary' })).toBeInTheDocument();
  expect(editor.getByText('Delivered all milestones.')).toBeInTheDocument();

  for (const name of [
    'Generate new report',
    'Polish my report',
    'Edit Markdown',
    'Split View',
    'Preview Markdown',
    'Submit Review',
    'Edit Review',
    'Update Review',
  ]) {
    expect(editor.queryByRole('button', { name })).not.toBeInTheDocument();
  }
});

it('locks submitted reviews until Edit Review is clicked and then shows Update Review', async () => {
  const user = userEvent.setup();
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-submitted',
      projectId: 1,
      name: 'Sprint Review',
      timeSpan: 'Dec 1 – Dec 8',
      startDate: '2026-12-01',
      endDate: '2026-12-08',
      deadline: '2026-12-10T10:00:00Z',
      status: 'peer_reviewing',
      targetCount: 1,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '2',
        name: 'Sam',
        isSelf: false,
        submitted: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: 'Initial submitted review',
      },
    ],
  };

  const onSaveReport = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberWorkspace
      snapshot={snapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={onSaveReport}
      onGenerateAiReport={vi.fn()}
    />,
  );

  const editor = within(screen.getByRole('region', { name: 'Markdown Report Editor' }));
  expect(editor.getByRole('textbox')).toHaveAttribute('readonly');
  expect(editor.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();

  await user.click(editor.getByRole('button', { name: 'Edit Review' }));
  expect(editor.getByRole('textbox')).not.toHaveAttribute('readonly');

  await user.clear(editor.getByRole('textbox'));
  await user.type(editor.getByRole('textbox'), 'Updated submitted review');
  await user.click(editor.getByRole('button', { name: 'Update Review' }));

  expect(onSaveReport).toHaveBeenCalledTimes(1);
  expect(onSaveReport).toHaveBeenCalledWith({
    targetUserId: '2',
    kind: 'peer',
    markdown: 'Updated submitted review',
    submit: true,
  });
  expect(editor.getByRole('textbox')).toHaveAttribute('readonly');
  expect(editor.getByRole('button', { name: 'Edit Review' })).toBeInTheDocument();
});

it('renders Review Workspace header inside ws-sheet and uses official Avatar', () => {
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-avatar',
      projectId: 1,
      name: 'Sprint Review',
      timeSpan: 'Dec 1 – Dec 8',
      startDate: '2026-12-01',
      endDate: '2026-12-08',
      deadline: '2026-12-10T10:00:00Z',
      status: 'peer_reviewing',
      targetCount: 1,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '10',
        name: 'Hoang Duc Hung Phat',
        isSelf: true,
        submitted: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: '',
      },
    ],
  };

  const { container } = render(
    <MemberWorkspace
      snapshot={snapshot}
      members={[
        {
          id: 10,
          name: 'hdhphat',
          fullName: 'Hoang Duc Hung Phat',
          initials: 'HP',
          avatarColor: '#7209B7',
        },
      ]}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  const sheet = container.querySelector('.ws-sheet');
  expect(sheet).not.toBeNull();
  const sheetWithin = within(sheet as HTMLElement);
  expect(sheetWithin.getByRole('heading', { name: 'Review Workspace: Sprint Review' })).toBeInTheDocument();
  expect(sheetWithin.getByRole('button', { name: 'Return to cycle overview' })).toBeInTheDocument();

  const avatars = sheet!.querySelectorAll('.avatar');
  expect(avatars.length).toBe(2);
  expect(avatars[0]).toHaveTextContent('HP');
  expect(avatars[0]).toHaveStyle({ background: '#7209B7' });
  expect(avatars[1]).toHaveClass('avatar-lg');
  expect(avatars[1]).toHaveTextContent('HP');
});

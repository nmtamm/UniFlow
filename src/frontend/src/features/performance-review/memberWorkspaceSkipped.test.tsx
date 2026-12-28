import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { CycleTrackingSnapshot } from '@/types';
import { MemberWorkspace } from './MemberWorkspace';
import { AiActivityContext, type AiActivity } from '@/hooks/useAiActivity';

function reviewingSnapshot(): CycleTrackingSnapshot {
  return {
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
        draftMarkdown:
          'Saved self-review covering sprint deliverables, code reviews, and team collaboration.',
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
}

it('restores AI progress only for the active review target after reload', async () => {
  const user = userEvent.setup();
  const snapshot = reviewingSnapshot();
  const view = (jobs: AiActivity[]) => (
    <AiActivityContext.Provider value={{ checking: false, jobs }}>
      <MemberWorkspace snapshot={snapshot} onReturnOverview={vi.fn()} onUpdateSelfWeight={vi.fn()}
        onSaveReport={vi.fn()} onGenerateAiReport={vi.fn()} />
    </AiActivityContext.Provider>
  );
  const { rerender } = render(view([{
    projectId: 1, cycleId: 'cycle-test', targetId: '2', mode: 'generate', kind: 'review',
  }]));
  expect(screen.getByRole('button', { name: 'Generate new report' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /Sam/ }));
  expect(screen.getByRole('button', { name: 'Generating...' })).toBeDisabled();
  rerender(view([]));
  expect(screen.getByRole('button', { name: 'Generate new report' })).toBeEnabled();
});

it('keeps assignments editable during peer_reviewing regardless of skipped and auto-saves drafts', async () => {
  const user = userEvent.setup();
  const snapshot = reviewingSnapshot();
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
  expect(editor.getByRole('textbox')).toHaveValue(
    'Saved self-review covering sprint deliverables, code reviews, and team collaboration.',
  );
  expect(editor.getByRole('textbox')).not.toHaveAttribute('readonly');
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeEnabled();
  expect(editor.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();
  expect(screen.queryByText('2 remaining')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Sam/ }));
  expect(editor.getByText('All changes saved · Auto-save on')).toBeInTheDocument();
  const validPeerDraft =
    'Peer draft covering sprint deliverables, code reviews, and team collaboration.';
  await user.type(editor.getByRole('textbox'), validPeerDraft);
  expect(editor.getByText('Unsaved changes · Saving automatically...')).toBeInTheDocument();
  await waitFor(
    () => {
      expect(onSaveReport).toHaveBeenCalledWith({
        targetUserId: '2',
        kind: 'peer',
        markdown: validPeerDraft,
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
    markdown: validPeerDraft,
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
  expect(editor.queryByRole('textbox')).not.toBeInTheDocument();
  expect(editor.getByText('Initial submitted review')).toBeInTheDocument();
  for (const label of ['View Markdown', 'Edit Markdown', 'Split View', 'Preview Markdown']) {
    expect(editor.queryByRole('button', { name: label })).not.toBeInTheDocument();
  }
  expect(editor.queryByRole('button', { name: 'Save Draft' })).not.toBeInTheDocument();

  await user.click(editor.getByRole('button', { name: 'Edit Review' }));
  expect(editor.getByRole('textbox')).not.toHaveAttribute('readonly');
  expect(editor.getByRole('button', { name: 'Split View' })).toBeInTheDocument();

  const updatedPeerDraft =
    'Updated submitted review covering sprint deliverables, code reviews, and collaboration.';
  await user.clear(editor.getByRole('textbox'));
  await user.type(editor.getByRole('textbox'), updatedPeerDraft);
  await user.click(editor.getByRole('button', { name: 'Update Review' }));

  expect(onSaveReport).toHaveBeenCalledTimes(1);
  expect(onSaveReport).toHaveBeenCalledWith({
    targetUserId: '2',
    kind: 'peer',
    markdown: updatedPeerDraft,
    submit: true,
  });
  expect(editor.queryByRole('textbox')).not.toBeInTheDocument();
  expect(editor.queryByRole('button', { name: 'Split View' })).not.toBeInTheDocument();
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

it('opens evidence immediately and hides all weight controls on peer review', async () => {
  const user = userEvent.setup();
  const onUpdateSelfWeight = vi.fn().mockResolvedValue(undefined);
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-chips',
      projectId: 1,
      name: 'Sprint Review',
      timeSpan: 'Dec 1 – Dec 8',
      startDate: '2026-12-01',
      endDate: '2026-12-08',
      deadline: '2026-12-10T16:59:00Z',
      status: 'peer_reviewing',
      targetCount: 2,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '10',
        name: 'Alex',
        isSelf: true,
        submitted: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 101,
            title: 'Implement OAuth flow',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2026-12-05',
            completionTime: '2026-12-04',
            managerReview: 'Clean implementation.',
          },
        ],
        draftMarkdown: '',
      },
      {
        id: '11',
        name: 'Sam',
        isSelf: false,
        submitted: false,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 202,
            title: 'Refactor API client',
            status: 'On-Time',
            selfWeight: 'heavy',
            managerWeight: 'heavy',
            deadline: '2026-12-06',
            completionTime: '2026-12-05',
            managerReview: 'Solid refactor.',
          },
        ],
        draftMarkdown: '',
      },
    ],
  };

  render(
    <MemberWorkspace
      snapshot={snapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={onUpdateSelfWeight}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Assigned tasks (1)' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Sort tasks' })).toHaveTextContent('On-time first');
  const selfChip = screen.getByRole('button', { name: /Implement OAuth flow/ });
  expect(selfChip).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Clean implementation.')).toBeInTheDocument();
  const weightGroup = screen.getByRole('group', { name: 'Self scope weight' });
  await user.click(within(weightGroup).getByRole('button', { name: /Heavy/ }));
  expect(onUpdateSelfWeight).toHaveBeenCalledWith('10', 101, 'heavy');

  // A peer can inspect evidence, including with keyboard navigation.
  await user.click(screen.getByRole('button', { name: /Sam/ }));
  const peerChip = screen.getByRole('button', { name: /Refactor API client/ });
  expect(screen.getByText('Solid refactor.')).toBeVisible();
  await user.click(peerChip);
  await user.keyboard('3');
  expect(onUpdateSelfWeight).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Task Points')).toBeInTheDocument();
  expect(screen.getByText('Solid refactor.')).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Self scope weight' })).not.toBeInTheDocument();
});

it('disables Submit Review and Update Review when review markdown is empty or whitespace-only', async () => {
  const user = userEvent.setup();
  const onSaveReport = vi.fn().mockResolvedValue(undefined);
  const snapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-empty-guard',
      projectId: 1,
      name: 'Sprint Review',
      timeSpan: 'Dec 1 – Dec 8',
      startDate: '2026-12-01',
      endDate: '2026-12-08',
      deadline: '2026-12-10T10:00:00Z',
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
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: '   ',
      },
      {
        id: '2',
        name: 'Sam',
        isSelf: false,
        submitted: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [],
        draftMarkdown: 'Existing peer review',
      },
    ],
  };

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
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeDisabled();
  expect(editor.getByText('0/50 non-space chars minimum')).toBeInTheDocument();

  // Short text (< 50 non-space chars, even with spaces) remains disabled
  await user.type(editor.getByRole('textbox'), 'Short text   with spaces');
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeDisabled();

  // Typing enough non-whitespace characters enables Submit Review
  await user.type(
    editor.getByRole('textbox'),
    ' and detailed feedback on deliverables and collaboration.',
  );
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeEnabled();

  // Undo/Redo buttons restore previous draft and re-apply it
  const undoBtn = editor.getByRole('button', { name: 'Undo' });
  const redoBtn = editor.getByRole('button', { name: 'Redo' });
  expect(screen.getByText('Undo (Ctrl + Z)')).toBeInTheDocument();
  expect(screen.getByText('Redo (Ctrl + Y)')).toBeInTheDocument();
  expect(undoBtn).toBeEnabled();
  await user.click(undoBtn);
  expect(editor.getByRole('textbox')).toHaveValue('   ');
  expect(redoBtn).toBeEnabled();
  await user.click(redoBtn);
  expect(editor.getByRole('button', { name: 'Submit Review' })).toBeEnabled();

  await user.click(screen.getByRole('button', { name: /Sam/ }));
  await user.click(editor.getByRole('button', { name: 'Edit Review' }));
  await user.clear(editor.getByRole('textbox'));
  await user.type(editor.getByRole('textbox'), 'Too short');
  expect(editor.getByRole('button', { name: 'Update Review' })).toBeDisabled();
  expect(onSaveReport).not.toHaveBeenCalledWith(expect.objectContaining({ submit: true }));
});

it('disables changes to task weight while submitted or in manager reviewing', async () => {
  const user = userEvent.setup();
  const onUpdateSelfWeight = vi.fn().mockResolvedValue(undefined);
  const submittedSnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-weight-lock',
      projectId: 1,
      name: 'Quarterly review',
      timeSpan: 'Jan – Mar',
      startDate: '2027-01-01',
      endDate: '2027-03-31',
      deadline: '2027-04-19',
      status: 'peer_reviewing',
      targetCount: 1,
      memberSubmitted: true,
      hasPending: false,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [
      {
        id: '10',
        name: 'Alex',
        isSelf: true,
        submitted: true,
        stats: { completion: '100%', onTime: '100%' },
        tasks: [
          {
            id: 101,
            title: 'Implement OAuth login',
            status: 'On-Time',
            selfWeight: 'normal',
            managerWeight: 'normal',
            deadline: '2027-03-10',
            completionTime: '2027-03-09',
            managerReview: 'Clean implementation.',
          },
        ],
        draftMarkdown: 'Submitted self review '.repeat(4),
      },
    ],
  };

  const { rerender } = render(
    <MemberWorkspace
      snapshot={submittedSnapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={onUpdateSelfWeight}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  await user.click(screen.getByRole('button', { name: /Implement OAuth login/ }));
  const weightGroup = screen.getByRole('group', { name: 'Self scope weight' });
  await user.click(within(weightGroup).getByRole('button', { name: /Heavy/ }));

  expect(onUpdateSelfWeight).not.toHaveBeenCalled();
  expect(within(weightGroup).getByRole('button', { name: /Heavy/ })).toBeDisabled();

  rerender(
    <MemberWorkspace
      snapshot={{ ...submittedSnapshot, cycle: { ...submittedSnapshot.cycle, status: 'manager_reviewing' } }}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={onUpdateSelfWeight}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  await user.click(within(screen.getByRole('group', { name: 'Self scope weight' })).getByRole('button', { name: /Light/ }));
  expect(onUpdateSelfWeight).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Light/ })).toBeDisabled();
});

it('transitions cleanly from empty memberAssignments to populated assignments without hook-order crash', () => {
  const emptySnapshot: CycleTrackingSnapshot = {
    cycle: {
      id: 'cycle-hydrate',
      projectId: 1,
      name: 'First Session Cycle',
      timeSpan: 'Jan – Mar',
      startDate: '2027-01-01',
      endDate: '2027-03-31',
      deadline: '2027-04-10T16:59:00Z',
      status: 'peer_reviewing',
      targetCount: 1,
      memberSubmitted: false,
      hasPending: true,
    },
    reviewees: [],
    pendingReviewers: [],
    memberAssignments: [],
  };

  const populatedSnapshot: CycleTrackingSnapshot = {
    ...emptySnapshot,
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

  const { rerender } = render(
    <MemberWorkspace
      snapshot={emptySnapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  expect(screen.getByText('No review assignments found for this cycle.')).toBeInTheDocument();

  rerender(
    <MemberWorkspace
      snapshot={populatedSnapshot}
      onReturnOverview={vi.fn()}
      onUpdateSelfWeight={vi.fn()}
      onSaveReport={vi.fn()}
      onGenerateAiReport={vi.fn()}
    />,
  );

  expect(screen.getByRole('heading', { name: 'Hoang Duc Hung Phat' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Markdown Report Editor' })).toBeInTheDocument();
});

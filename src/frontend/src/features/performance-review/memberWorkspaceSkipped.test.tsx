import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { CycleTrackingSnapshot } from '@/types';
import { MemberWorkspace } from './MemberWorkspace';

it('shows saved text for a skipped assignment and keeps an active peer review editable', async () => {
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
      status: 'deadline_extended',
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
  expect(editor.getByText('Skipped', { exact: true })).toBeInTheDocument();
  expect(editor.getByRole('textbox')).toHaveValue('Saved self-review');
  expect(editor.getByRole('textbox')).toHaveAttribute('readonly');
  for (const name of ['Save Draft', 'Submit Self-Review', 'Generate new report', 'Polish my report']) {
    const button = editor.getByRole('button', { name });
    expect(button).toBeDisabled();
    await user.click(button);
  }
  expect(onSaveReport).not.toHaveBeenCalled();
  expect(onGenerateAiReport).not.toHaveBeenCalled();
  expect(screen.getByText('1 remaining')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Sam.*Peer Review/ }));
  await user.type(editor.getByRole('textbox'), 'Peer draft');
  await user.click(editor.getByRole('button', { name: 'Save Draft' }));
  expect(onSaveReport).toHaveBeenCalledWith({
    targetUserId: '2', kind: 'peer', markdown: 'Peer draft', submit: false,
  });
});

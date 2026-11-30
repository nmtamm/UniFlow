import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBoard } from '@/features/tasks/boardTestUtils';
import { api } from '@/services/api';

afterEach(() => vi.restoreAllMocks());

describe('Extraction to task board handoff', () => {
  it('supports the provided promotion API when it acknowledges success without an ID', async () => {
    renderBoard({ path: '/extraction', showExtraction: true, legacyTaskApi: true });
    expect(await api.extraction.setExtractedConfirmed(7, 15, 1)).toBeNull();
  });

  it('approves a candidate into Pending and accepts the same saved task into To Do', async () => {
    const { post, rows } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Confirm Prepare release notes' }));
    await waitFor(() =>
      expect(screen.queryByText('Prepare release notes')).not.toBeInTheDocument(),
    );
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/7\/projects\/1\/extracted-tasks\/15\/promote$/),
      undefined,
      expect.objectContaining({ headers: { Authorization: 'Bearer board-test-session' } }),
    );
    expect(await api.extraction.setExtractedConfirmed(7, 15, 1)).toBe(16);
    expect(rows.filter((row) => row.id === 16)).toHaveLength(1);

    await user.click(screen.getByRole('link', { name: 'Open task board' }));
    const pending = await screen.findByRole('region', { name: 'Pending column' });
    const card = (await within(pending).findByText('Prepare release notes')).closest('article')!;
    await user.click(card);
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('link', { name: 'https://example.com/release' }),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Accept task' }));
    const todo = await screen.findByRole('region', { name: 'To Do column' });
    expect(await within(todo).findByText('Prepare release notes')).toBeVisible();
    expect(post).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/16\/accept$/),
      undefined,
      expect.anything(),
    );
  });

  it('persists assignee, purpose and sprint edits with the original offset deadline', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    const edit = await screen.findByRole('button', { name: 'Edit Prepare release notes' });
    const assignee = screen.getByLabelText('Assignee for Prepare release notes');
    expect(assignee).toBeDisabled();
    await user.click(edit);
    await user.selectOptions(assignee, '8');
    await user.selectOptions(screen.getByLabelText('Sprint'), '');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(assignee).toBeDisabled());
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/extracted-tasks\/15$/),
      expect.objectContaining({
        user_id: 8,
        purpose_id: 21,
        sprint_id: null,
        due_date: '2026-11-21T17:00:00+07:00',
      }),
      expect.anything(),
    );
  });
});

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropTask } from '@/features/tasks/boardDragTestUtils';
import { CANDIDATE_DUE_DATE, renderBoard } from '@/features/tasks/boardTestUtils';
import { today } from '@/utils/date';
import { api } from '@/services/api';

afterEach(() => vi.restoreAllMocks());

/**
 * Open the candidate's edit form: the task form itself, which takes the dialog over while
 * it is open rather than nesting inside the candidate's detail.
 */
async function openEditForm(user: ReturnType<typeof userEvent.setup>, detail: HTMLElement) {
  await user.click(within(detail).getByRole('button', { name: 'Edit' }));
  return screen.findByRole('dialog', { name: 'Edit extracted task' });
}

async function selectOption(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  label: string | RegExp,
  optionLabel: string,
) {
  await user.click(within(form).getByLabelText(label));
  await user.click(await screen.findByRole('option', { name: optionLabel }));
}

describe('Extraction to task board handoff', () => {
  it('supports the provided promotion API when it acknowledges success without an ID', async () => {
    renderBoard({ path: '/extraction', showExtraction: true, legacyTaskApi: true });
    expect(await api.extraction.setExtractedConfirmed(7, 15, 1)).toBeNull();
  });

  it('approves a candidate into Pending and accepts the same saved task into To Do', async () => {
    const { post, rows } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    // A candidate opens in the same dialog as any other task, and that is where it is
    // confirmed or discarded; the card in the list is only a preview.
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const candidate = await screen.findByRole('dialog');
    await user.click(
      within(candidate).getByRole('button', { name: 'Confirm Prepare release notes' }),
    );
    // Confirming creates a task and tells a person about it, so it asks first — the same
    // step the board takes before it accepts that task, further down this test.
    const promote = await screen.findByRole('dialog', { name: 'Confirm this task?' });
    await user.click(within(promote).getByRole('button', { name: 'Confirm task' }));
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
    await user.keyboard('{Escape}');
    dropTask(16, 'pending-accept', 'to-do');
    const confirm = await screen.findByRole('dialog');
    await user.click(within(confirm).getByRole('button', { name: 'Accept task' }));
    const todo = await screen.findByRole('region', { name: 'To Do column' });
    expect(await within(todo).findByText('Prepare release notes')).toBeVisible();
    expect(post).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/tasks\/16\/accept$/),
      undefined,
      expect.anything(),
    );
  });

  it('asks before discarding a candidate, and does nothing if the question is cancelled', async () => {
    const { del } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const candidate = await screen.findByRole('dialog');
    await user.click(
      within(candidate).getByRole('button', { name: 'Discard Prepare release notes' }),
    );

    // Cancelling leaves the candidate exactly where it was, dialog included.
    const first = await screen.findByRole('dialog', { name: 'Discard this candidate?' });
    await user.click(within(first).getByRole('button', { name: 'Cancel' }));
    expect(del).not.toHaveBeenCalled();
    expect(
      await within(await screen.findByRole('dialog')).findByRole('button', {
        name: 'Discard Prepare release notes',
      }),
    ).toBeVisible();

    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Discard Prepare release notes',
      }),
    );
    const second = await screen.findByRole('dialog', { name: 'Discard this candidate?' });
    await user.click(within(second).getByRole('button', { name: 'Discard candidate' }));

    expect(del).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/7\/projects\/1\/extracted-tasks\/15$/),
      expect.anything(),
    );
    expect(await screen.findByText('No tasks waiting for review')).toBeVisible();
  });

  it('omits the attachment card when the chat has no resources', async () => {
    renderBoard({ path: '/extraction', showExtraction: true, candidateAttachments: [] });
    await userEvent.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('region', { name: 'Candidate details' })).toBeNull();
  });

  it('refuses to confirm a candidate whose deadline has already passed', async () => {
    // Confirming would create a task the assignee is already late on, and the board's
    // forward-only status trigger gives no way back, so the deadline has to be edited first.
    renderBoard({ path: '/extraction', showExtraction: true, candidateDueDate: '2020-01-01' });
    const user = userEvent.setup();
    expect(await screen.findByText('Overdue')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const candidate = await screen.findByRole('dialog');
    expect(
      within(candidate).getByRole('button', { name: 'Confirm Prepare release notes' }),
    ).toBeDisabled();
    // Discarding it is still allowed.
    expect(
      within(candidate).getByRole('button', { name: 'Discard Prepare release notes' }),
    ).toBeEnabled();
  });

  it('shows only the first invalid field and allows a deadline of today', async () => {
    const overdue = '2020-01-01T16:59:00+00:00';
    const { post } = renderBoard({
      path: '/extraction',
      showExtraction: true,
      candidateDueDate: overdue,
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const form = await openEditForm(user, await screen.findByRole('dialog'));
    await selectOption(user, form, /^Assignee/, 'Robin Tran');
    const save = within(form).getByRole('button', { name: 'Save changes' });
    const title = within(form).getByLabelText(/^Task title/);
    const description = within(form).getByLabelText(/^Description/);
    const deadline = within(form).getByLabelText(/^Deadline/);
    expect(deadline).toHaveAttribute('min', today());
    expect(within(form).getByLabelText('Project')).toHaveValue('First Project');
    await user.clear(title);
    await user.type(title, '   ');
    await user.clear(description);
    const checkError = async (message: string) => {
      expect(save).toBeDisabled();
      await user.hover(save.parentElement!);
      expect(within(form).getByRole('tooltip', { hidden: true })).toHaveTextContent(message);
    };
    await checkError('Enter a task title.');
    await user.type(title, 'Release');
    await checkError('Choose today or a later deadline.');
    await user.clear(deadline);
    await checkError('Choose a deadline.');
    fireEvent.submit(deadline.closest('form')!);
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(deadline, { target: { value: today() } });
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() => expect(post).toHaveBeenCalled());
  });

  it('omits the attachment card when the chat has no resources', async () => {
    renderBoard({ path: '/extraction', showExtraction: true, candidateAttachments: [] });
    await userEvent.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('region', { name: 'Candidate details' })).toBeNull();
  });

  it('refuses to confirm a candidate the chat gave no deadline', async () => {
    // This was the bug behind the green border: a candidate with no deadline at all passed
    // the overdue check, so the card looked ready while a field was still missing.
    renderBoard({ path: '/extraction', showExtraction: true, candidateDueDate: null });
    const user = userEvent.setup();
    const card = (await screen.findByText('No deadline')).closest('li')!;
    expect(card).not.toHaveClass('is-confirmable');
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const candidate = await screen.findByRole('dialog');
    expect(
      within(candidate).getByRole('button', { name: 'Confirm Prepare release notes' }),
    ).toBeDisabled();
  });

  it('paints the card green only once nothing is left to fill in', async () => {
    renderBoard({ path: '/extraction', showExtraction: true });
    const card = (await screen.findByText('Prepare release notes')).closest('li')!;
    expect(card).toHaveClass('is-confirmable');
    expect(card).not.toHaveClass('needs-assignee');
  });

  it('shows the attachments a candidate was extracted with, and sends them back on save', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    // The card says how many there are; the dialog shows them. Neither did before: the
    // attachments arrived from the server and nothing rendered them.
    expect(await screen.findByText('1 attachment')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('link', { name: 'https://example.com/release' }),
    ).toBeVisible();
    const editButton = within(dialog).getByRole('button', { name: 'Edit' });
    const confirmButton = within(dialog).getByRole('button', {
      name: 'Confirm Prepare release notes',
    });
    expect(confirmButton.closest('.modal-footer')).toContainElement(editButton);
    expect(within(dialog).queryByText('Feedback')).not.toBeInTheDocument();

    const form = await openEditForm(user, dialog);
    await selectOption(user, form, /^Assignee/, 'Robin Tran');
    await selectOption(user, form, /^Sprint/, 'Unsprinted');
    await selectOption(user, form, /^Purpose/, 'No purpose');
    const save = within(form).getByRole('button', { name: 'Save changes' });
    const description = within(form).getByLabelText('Description');
    expect(description).not.toBeRequired();
    await user.clear(description);
    await user.type(description, '   ');
    expect(save).toBeEnabled();
    await user.click(save);

    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/extracted-tasks\/15$/),
      expect.objectContaining({
        user_id: 8,
        description: 'Prepare release notes',
        purpose_id: null,
        sprint_id: null,
        // Was the fixture's fixed date, kept for the record; the candidate's deadline now
        // moves with the clock so the promotion test does not go overdue:
        // due_date: '2026-11-21T17:00:00+07:00',
        due_date: CANDIDATE_DUE_DATE,
        attachments: ['https://example.com/release'],
      }),
      expect.anything(),
    );
  });

  it('attaches a file to a candidate and uploads it with the saved link list', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    const form = await openEditForm(user, dialog);

    // A candidate takes files as well as links now, the way the manual task modal does.
    await user.click(within(form).getByRole('button', { name: 'Attach a file' }));
    const file = new File(['release checklist'], 'checklist.pdf', { type: 'application/pdf' });
    await user.upload(within(form).getByLabelText('Files to attach'), file);

    // Staged, not sent: the file is listed and Save is what uploads it.
    expect(within(form).getByText('checklist.pdf')).toBeVisible();
    expect(within(form).getByText('1 unsaved change')).toBeVisible();
    expect(post).not.toHaveBeenCalled();

    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    const [url, body] = post.mock.calls.at(-1)!;
    expect(url).toMatch(/\/extracted-tasks\/15$/);
    // One multipart request carries the candidate and the file together.
    expect(body).toBeInstanceOf(FormData);
    const sent = body as FormData;
    expect(JSON.parse(String(sent.get('task')))).toMatchObject({
      id: 15,
      attachments: ['https://example.com/release'],
    });
    expect(sent.getAll('files')).toEqual([file]);

    // Saving closes the form and the candidate's detail shows the round trip: the server
    // stores an object key and signs it on the next read, which renders as the plain
    // filename, not a signed URL.
    const detail = await screen.findByRole('dialog', { name: /Prepare release notes/ });
    expect(await within(detail).findByRole('link', { name: 'checklist.pdf' })).toBeVisible();
    expect(await screen.findByText('2 attachments')).toBeVisible();
  });

  it('keeps the body plain JSON when a save attaches no file', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    const form = await openEditForm(user, dialog);
    const title = within(form).getByLabelText(/^Task title/);
    const save = within(form).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription('Make a change before saving.');
    await user.type(title, 'x');
    expect(save).toBeEnabled();
    await user.keyboard('{Backspace}');
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription('Make a change before saving.');
    await user.type(title, ' v2');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls.at(-1)![1]).not.toBeInstanceOf(FormData);
  });

  it('refuses to save a link that was typed but never added', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    const form = await openEditForm(user, dialog);
    await selectOption(user, form, /^Assignee/, 'Robin Tran');
    await user.type(within(form).getByLabelText('Link to add'), 'https://example.com/notes');
    const save = within(form).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription('Add or clear this link before saving.');
    await user.type(within(form).getByLabelText('Link to add'), ' with spaces');
    await user.click(within(form).getByRole('button', { name: 'Add link' }));
    expect(save).toBeDisabled();
    expect(save.parentElement).toHaveAccessibleDescription(
      'Enter a complete HTTP or HTTPS link without spaces.',
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('removes an attachment and adds one, and replaces the whole list in one request', async () => {
    const { post } = renderBoard({ path: '/extraction', showExtraction: true });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open Prepare release notes' }));
    const dialog = await screen.findByRole('dialog');
    const form = await openEditForm(user, dialog);

    await user.click(
      within(form).getByRole('button', { name: 'Remove link https://example.com/release' }),
    );
    await user.type(within(form).getByLabelText('Link to add'), 'https://example.com/notes');
    await user.click(within(form).getByRole('button', { name: 'Add link' }));
    // Nothing is sent until Save, so the removed link is still on screen, struck through.
    expect(within(form).getByRole('link', { name: 'https://example.com/release' })).toBeVisible();
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/extracted-tasks\/15$/),
      expect.objectContaining({ attachments: ['https://example.com/notes'] }),
      expect.anything(),
    );
  });
});

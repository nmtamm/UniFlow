import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { api } from '@/services/api';
import { renderApp } from '@/test/renderApp';

describe('Notifications and Manage task', () => {
  it('shows a manager task and feedback cards, and lets them resend a task', async () => {
    renderApp('/notifications', 'manager');
    expect(await screen.findByRole('button', { name: 'Feedback 1' })).toBeInTheDocument();

    await userEvent.click(
      await screen.findByRole('button', { name: /Trung Hau sent feedback on a task/ }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Set up PA1 sprint board & repository secrets' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Waiting for the assignee')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Resend' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resend task' }));
    expect(await screen.findByText('Task resent to Trung Hau.')).toBeInTheDocument();
  });

  it('sends the assignee a task card when the manager confirms in Task extraction', async () => {
    renderApp('/extraction', 'manager');
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Confirm Review interactive prototype HTML draft',
      }),
    );
    expect((await api.inbox.listInbox('u_anh')).map((item) => item.taskTitle)).toContain(
      'Review interactive prototype HTML draft',
    );
  });

  it('shows a member only task cards and lets them send feedback', async () => {
    await api.extraction.setExtractedConfirmed('ext-2', true);
    renderApp('/notifications', 'member');
    await screen.findByRole('button', { name: /^Tasks/ });
    expect(screen.queryByRole('button', { name: /^Feedback/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/sent feedback on a task/)).not.toBeInTheDocument();

    await userEvent.click(
      await screen.findByRole('button', { name: /Review interactive prototype HTML draft/ }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Send feedback' }));
    const form = screen.getByRole('heading', { name: 'Send feedback' }).closest('form')!;
    await userEvent.click(within(form).getByRole('button', { name: 'Scope' }));
    await userEvent.type(within(form).getByLabelText('Message'), 'Which browsers should I test?');
    await userEvent.click(within(form).getByRole('button', { name: 'Send feedback' }));

    expect(await screen.findByText('Feedback sent to your manager.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your feedback' })).toBeInTheDocument();
    expect(screen.getByText('Waiting for manager')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend' })).not.toBeInTheDocument();
  });

  it('lets the assignee accept a confirmed task, which moves it to the board', async () => {
    await api.extraction.setExtractedConfirmed('ext-2', true);
    renderApp('/manage/ext-2', 'member');
    await userEvent.click(await screen.findByRole('button', { name: 'Accept task' }));
    expect(await screen.findByText('Task accepted.')).toBeInTheDocument();
    expect(await screen.findByText('To do')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept task' })).not.toBeInTheDocument();
  });

  it('does not notify or ask for feedback when a manager takes a task themself', async () => {
    const before = (await api.inbox.listInbox('u_tam')).length;
    await api.extraction.setExtractedAssignee('ext-1', 'u_tam');
    await api.extraction.setExtractedConfirmed('ext-1', true);
    expect((await api.inbox.listInbox('u_tam')).length).toBe(before);

    renderApp('/manage/ext-1', 'manager');
    expect(
      await screen.findByRole('heading', { name: 'Write User Interview section in PA0 report' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send feedback' })).not.toBeInTheDocument();
  });
});

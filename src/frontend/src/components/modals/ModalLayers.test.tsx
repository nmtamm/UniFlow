import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Modal } from './Modal';

it('does not send Escape to the older modal while a reminder is open', async () => {
  const close = vi.fn();
  render(<><Modal open onClose={close} title="Older dialog">Background</Modal><Modal open onClose={vi.fn()} className="checkin-modal" title="Your reminders" closeDisabled footer={<button>View task</button>}>Reminder</Modal></>);
  const user = userEvent.setup();
  await user.keyboard('{Escape}');
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Your reminders' })).toBeInTheDocument();
});

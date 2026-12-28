import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RequiredMark, TaskSubmitButton } from './TaskFormControls';

describe('TaskFormControls', () => {
  it('renders RequiredMark as aria-hidden asterisk', () => {
    render(<RequiredMark />);
    const mark = screen.getByText('*');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders enabled submit button when not busy, disabled, or invalid', () => {
    render(
      <TaskSubmitButton
        formId="task-form"
        label="Save task"
        busyLabel="Saving..."
        busy={false}
      />,
    );

    const button = screen.getByRole('button', { name: 'Save task' });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveAttribute('form', 'task-form');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('disables button and exposes accessible tooltip when error is provided', () => {
    render(
      <TaskSubmitButton
        formId="task-form"
        label="Create task"
        busyLabel="Creating..."
        busy={false}
        error="Title is required"
      />,
    );

    const button = screen.getByRole('button', { name: 'Create task' });
    expect(button).toBeDisabled();

    const group = screen.getByRole('group', { name: 'Create task' });
    expect(group).toHaveAttribute('tabindex', '0');
    expect(group).toHaveAttribute('aria-describedby', 'task-form-error');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Title is required');
  });

  it('shows busyLabel and suppresses error tooltip while submitting', () => {
    render(
      <TaskSubmitButton
        formId="task-form"
        label="Save task"
        busyLabel="Saving..."
        busy
        error="Stale validation message"
      />,
    );

    const button = screen.getByRole('button', { name: 'Saving...' });
    expect(button).toBeDisabled();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});

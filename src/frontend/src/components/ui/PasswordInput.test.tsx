import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PasswordInput, PasswordStrengthMeter } from './PasswordInput';

describe('password input and guidance', () => {
  it('lets keyboard users toggle visibility without changing the value', async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Password" defaultValue="  a long password  " />);
    await user.tab();
    expect(screen.getByLabelText('Password')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Password')).toHaveValue('  a long password  ');
    await user.keyboard(' ');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('separates required rules from optional suggestions', () => {
    render(<PasswordStrengthMeter password={'a'.repeat(15)} />);
    const required = screen.getByText('Required').parentElement!.parentElement!;
    const optional = screen.getByText('Suggestions · optional').parentElement!;
    expect(within(required).getByText('At least 15 characters')).toBeInTheDocument();
    expect(within(required).queryByText('A number')).not.toBeInTheDocument();
    expect(within(optional).getByText('A number')).toBeInTheDocument();
    expect(screen.getByText('15 characters · 15/72 bytes')).toBeInTheDocument();
  });
});

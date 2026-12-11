import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileCard } from './ProfileCard';

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), reset: vi.fn() }));
vi.mock('@/hooks/useRole', () => ({
  useRole: () => ({
    member: { id: 1, name: 'alice', fullName: 'Alice Bob', initials: 'AB', avatarColor: '#4361EE' },
    isManager: false,
  }),
}));
vi.mock('@/hooks/useToast', () => ({ useToast: () => vi.fn() }));
vi.mock('./useAccount', () => ({
  useAccount: () => ({ data: { id: 1, full_name: 'Alice Bob' } }),
  useUpdateProfile: () => ({ mutate: mocks.mutate, reset: mocks.reset, isPending: false }),
}));

describe('profile full name', () => {
  beforeEach(() => mocks.mutate.mockReset());
  it('labels the field as Full name and links invalid input to its error', async () => {
    render(<ProfileCard />);
    const input = screen.getByLabelText('Full name');
    expect(input).toHaveAttribute('autocomplete', 'name');
    fireEvent.change(input, { target: { value: 'Nguyen123' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Full name can only contain Latin letters');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(/Full name can only contain Latin letters/);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('counts normalized characters and submits NFC text', async () => {
    render(<ProfileCard />);
    const name = 'Nguyễn Chánh Chương';
    fireEvent.change(screen.getByLabelText('Full name'), {
      target: { value: `  ${name}  `.normalize('NFD') },
    });
    expect(screen.getByText(`${Array.from(name).length}/50`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(mocks.mutate).toHaveBeenCalledWith({ id: 1, full_name: name });
  });
});

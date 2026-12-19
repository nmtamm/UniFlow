import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';

const mockScope = { activeProject: undefined as { id: number; name: string } | undefined, isAll: false };

vi.mock('@/components/layout', () => ({
  Topbar: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/hooks/useProjectScope', () => ({
  useProjectScope: () => mockScope,
}));

vi.mock('@/features/project-settings', () => ({
  ProjectSettingsScreen: ({ userId, projectId }: { userId: number; projectId: number }) => (
    <div data-testid="settings-screen">
      Settings for {userId}/{projectId}
    </div>
  ),
}));

import { ProjectSettingsPage } from './ProjectSettingsPage';

afterEach(() => {
  cleanup();
  useSessionStore.setState({ session: null });
  mockScope.activeProject = undefined;
  mockScope.isAll = false;
});

describe('ProjectSettingsPage', () => {
  it('throws when no user is signed in', () => {
    expect(() =>
      render(
        <MemoryRouter>
          <ProjectSettingsPage />
        </MemoryRouter>,
      ),
    ).toThrow('User ID is not available in session');
  });

  it('renders ProjectSettingsScreen when an active project is selected', () => {
    useSessionStore.getState().setSession({
      role: 'manager',
      token: 'tok',
      member: { id: 7, name: 'Alex', fullName: 'Alex', initials: 'A', avatarColor: '' },
    });
    mockScope.activeProject = { id: 5, name: 'UniFlow' };

    render(
      <MemoryRouter>
        <ProjectSettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Project settings' })).toBeVisible();
    expect(screen.getByTestId('settings-screen')).toHaveTextContent('Settings for 7/5');
  });

  it('prompts user to pick one project when in All projects scope', () => {
    useSessionStore.getState().setSession({
      role: 'manager',
      token: 'tok',
      member: { id: 7, name: 'Alex', fullName: 'Alex', initials: 'A', avatarColor: '' },
    });
    mockScope.isAll = true;

    render(
      <MemoryRouter>
        <ProjectSettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByText('Pick one project first')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });

  it('prompts user to create a project when no project exists', () => {
    useSessionStore.getState().setSession({
      role: 'manager',
      token: 'tok',
      member: { id: 7, name: 'Alex', fullName: 'Alex', initials: 'A', avatarColor: '' },
    });

    render(
      <MemoryRouter>
        <ProjectSettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByText('No project to configure')).toBeVisible();
  });
});

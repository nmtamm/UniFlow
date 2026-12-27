import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { api } from '@/services/api';
import { useSessionStore } from '@/stores/sessionStore';
import type { ProjectSettings } from '@/types';
import { DeleteProjectSection } from './DeleteProjectSection';

function makeSettings(overrides: Partial<ProjectSettings> = {}): ProjectSettings {
  return {
    projectId: 12,
    name: 'Apollo',
    platform: 'Discord',
    channel: '#general',
    memberCount: 1,
    autoSummaryEnabled: false,
    autoSummaryIntervalMinutes: 60,
    autoExtractEnabled: false,
    autoExtractIntervalMinutes: 60,
    llmCooldownMinutes: 30,
    reminderIntervalMinutes: 60,
    maxMessagesPerLlmRun: 50,
    aiLimitsUnlocked: false,
    ...overrides,
  } as ProjectSettings;
}

function renderSection(settings: ProjectSettings, preview = false) {
  useSessionStore.getState().setSession({
    role: 'manager',
    token: 'tok',
    member: { id: 7, name: 'mgr', fullName: 'Manager', initials: 'MG', avatarColor: '#000' },
  });
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter initialEntries={['/project-settings']}>
        <Routes>
          <Route
            path="/project-settings"
            element={<DeleteProjectSection settings={settings} preview={preview} />}
          />
          <Route path="/dashboard" element={<div>Dashboard Home</div>} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('DeleteProjectSection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows preview copy and handles deleting a project with exact confirmation', async () => {
    const user = userEvent.setup();
    const delSpy = vi.spyOn(api.projectSettings, 'deleteProject').mockResolvedValue(undefined);
    renderSection(makeSettings({ memberCount: 1, channel: '#eng' }), true);

    expect(screen.getByText(/In preview the project comes back/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete project' }));

    expect(screen.getByText(/all 1 member/i)).toBeInTheDocument();
    expect(screen.getByText(/Discord channel #eng/i)).toBeInTheDocument();

    const submit = screen.getByRole('button', { name: /Delete permanently/i });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/project name/i), 'Apollo');
    expect(submit).toBeEnabled();
    await user.click(submit);

    expect(delSpy).toHaveBeenCalledWith(7, 12);
    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument();
  });

  it('shows live copy, plural member consequences without channel, and displays API errors', async () => {
    const user = userEvent.setup();
    vi.spyOn(api.projectSettings, 'deleteProject').mockRejectedValue(new Error('Delete blocked'));
    renderSection(makeSettings({ memberCount: 4, channel: '' }), false);

    expect(screen.getByText(/Permanently remove this project/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete project' }));

    expect(screen.getByText(/all 4 members/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/project name/i), 'Apollo');
    await user.click(screen.getByRole('button', { name: /Delete permanently/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/./);
    // Changing input clears the error banner
    await user.type(screen.getByLabelText(/project name/i), '!');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

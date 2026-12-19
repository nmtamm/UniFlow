import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers/AppProviders';
import { createQueryClient } from '@/app/queryClient';
import { api } from '@/services/api';
import type { ProjectApiKeys } from '@/types';
import {
  addProjectApiKey,
  listProjectApiKeys,
  removeProjectApiKey,
} from '@/services/api/projectApiKey';
import { resetProjectApiKeyMock } from '@/services/api/projectApiKey.mock';
import { getProjectSettings, updateProjectSettings } from '@/services/api/projectSettings';
import { useModalsStore } from '@/stores/modalsStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { AiLimitsResetModal } from './AiLimitsResetModal';
import { ProjectSettingsScreen } from './ProjectSettingsScreen';
import { useAiQuotaWatch } from './useAiQuotaWatch';

function renderSettings(projectId = 1) {
  if (!useSessionStore.getState().session) {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: {
        id: 7,
        name: 'manager',
        fullName: 'Minh Tâm',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'test-token',
    });
  }
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter>
        <ProjectSettingsScreen userId={7} projectId={projectId} />
      </MemoryRouter>
    </AppProviders>,
  );
}

const savebar = () => screen.getByRole('region', { name: 'Unsaved changes' });
const aiLimits = () => within(screen.getByRole('region', { name: 'AI usage limits' }));

/** Types one value into a duration field whose unit has been switched to minutes. */
async function setMinutes(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  await user.click(screen.getByLabelText(`Unit for ${label.toLowerCase()}`));
  await user.click(screen.getByRole('option', { name: 'minutes' }));
  const field = screen.getByLabelText(label);
  await user.clear(field);
  await user.type(field, value);
  return field;
}

describe('AI limits follow the project’s own quota', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_SETTINGS_API', 'false');
    vi.stubEnv('VITE_PROJECT_API_KEY_API', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetProjectApiKeyMock();
  });

  it('holds a project with no key of its own to 30 minutes, and says what lifts it', async () => {
    const user = userEvent.setup();
    renderSettings();
    await screen.findByLabelText('Project name');
    await setMinutes(user, 'LLM cooldown', '5');

    expect(aiLimits().getByRole('alert')).toHaveTextContent(
      "LLM cooldown must be at least 30 minutes while this project runs on UniFlow's shared AI quota. Add your own AI key to go lower.",
    );
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();

    // The card's help says the same thing before anyone types; it lives in a tooltip.
    await user.hover(screen.getByRole('button', { name: 'Help for AI usage limits' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      "On UniFlow's shared AI quota the minimum is 30 minutes. Add your own AI key below to go lower.",
    );
  });

  describe('with a key that still has quota', () => {
    beforeEach(() => {
      vi.stubEnv('VITE_PROJECT_API_KEY_SEED', 'true');
      resetProjectApiKeyMock();
    });

    afterEach(() => vi.unstubAllEnvs());

    it('takes a five-minute cooldown and saves it', async () => {
      const user = userEvent.setup();
      renderSettings();
      // The limits open only once the keys have been read, so wait for the card.
      await screen.findByText('2 of 10');
      await setMinutes(user, 'LLM cooldown', '5');

      expect(aiLimits().queryByRole('alert')).not.toBeInTheDocument();
      await user.click(within(savebar()).getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    });

    it('still holds reminders to 30 minutes, because they send no AI request', async () => {
      const user = userEvent.setup();
      renderSettings();
      await screen.findByText('2 of 10');
      await setMinutes(user, 'Check for inactive tasks every', '5');

      expect(await screen.findByText(/Reminders must be at least 30 minutes/)).toBeInTheDocument();
    });

    it('still caps a run at 200 messages', async () => {
      const user = userEvent.setup();
      renderSettings();
      await screen.findByText('2 of 10');
      const field = aiLimits().getByLabelText('Maximum messages per run');
      await user.clear(field);
      await user.type(field, '400');

      expect(aiLimits().getByRole('alert')).toHaveTextContent('Enter 200 messages or fewer.');
    });
  });

  it('refuses a cooldown longer than an automation that is on, naming that automation', async () => {
    const user = userEvent.setup();
    renderSettings();
    await screen.findByLabelText('Project name');
    await user.click(screen.getByRole('switch', { name: 'Task suggestions' }));
    await setMinutes(user, 'LLM cooldown', '120');

    expect(aiLimits().getByRole('alert')).toHaveTextContent(
      'LLM cooldown cannot be longer than Task suggestions, which runs every 1 hour.',
    );
    expect(within(savebar()).getByRole('button', { name: 'Save changes' })).toBeDisabled();

    // Turning that automation off removes the conflict: its interval is then idle.
    await user.click(screen.getByRole('switch', { name: 'Task suggestions' }));
    expect(aiLimits().queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('losing the quota that bought a limit', () => {
  /** A key of the shape Google issues, so the preview's probe accepts it. */
  const studioKey = `AIza${'Q'.repeat(31)}7fQ2`;

  beforeEach(() => {
    vi.stubEnv('VITE_PROJECT_SETTINGS_API', 'false');
    vi.stubEnv('VITE_PROJECT_API_KEY_API', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetProjectApiKeyMock();
  });

  it('sends a limit the project may no longer hold to one hour, and leaves the rest', async () => {
    await addProjectApiKey(1, 1, studioKey);
    await updateProjectSettings(1, 1, {
      // Only legal while the project pays for its own AI.
      llmCooldownMinutes: 5,
      extractIntervalMinutes: 10,
      // Legal with or without a key, so nothing should touch it.
      summaryIntervalMinutes: 180,
    });

    const { keys } = await listProjectApiKeys(1, 1);
    await removeProjectApiKey(1, 1, keys[0].id);
    const settings = await getProjectSettings(1, 1);

    expect(settings.llmCooldownMinutes).toBe(60);
    expect(settings.extractIntervalMinutes).toBe(60);
    expect(settings.summaryIntervalMinutes).toBe(180);
  });

  it('refreshes the open form after key removal and preserves pending edits', async () => {
    const user = userEvent.setup();
    await addProjectApiKey(1, 1, studioKey);
    await updateProjectSettings(1, 1, { llmCooldownMinutes: 5 });

    renderSettings();
    const cooldown = await screen.findByLabelText('LLM cooldown');
    expect(cooldown).toHaveValue(5);
    const name = screen.getByLabelText('Project name');
    await user.clear(name);
    await user.type(name, 'New project name');
    await user.click(await screen.findByRole('button', { name: 'Remove key AIza…7fQ2' }));

    await waitFor(() => expect(cooldown).toHaveValue(1));
    expect(screen.getByLabelText('Unit for llm cooldown')).toHaveTextContent('hours');
    expect(name).toHaveValue('New project name');
    expect(savebar()).toHaveTextContent('1 unsaved change');
  });

  it('keeps the reset cooldown within the shortest enabled interval', async () => {
    await addProjectApiKey(1, 1, studioKey);
    await updateProjectSettings(1, 1, {
      llmCooldownMinutes: 5,
      autoExtractEnabled: true,
      extractIntervalMinutes: 30,
      autoSummaryEnabled: true,
      summaryIntervalMinutes: 10,
    });
    const { keys } = await listProjectApiKeys(1, 1);
    await removeProjectApiKey(1, 1, keys[0].id);

    expect(await getProjectSettings(1, 1)).toMatchObject({
      llmCooldownMinutes: 30,
      extractIntervalMinutes: 30,
      summaryIntervalMinutes: 60,
    });
  });
});

describe('the dialog raised when a project’s keys run dry', () => {
  it('names the defaults the project was reset to, and offers the keys card', () => {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: {
        id: 7,
        name: 'manager',
        fullName: 'Minh Tâm',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'test-token',
    });
    render(
      <AppProviders queryClient={createQueryClient()}>
        <MemoryRouter>
          <AiLimitsResetModal projectId={1} onClose={() => { }} />
        </MemoryRouter>
      </AppProviders>,
    );
    const dialog = within(screen.getByRole('dialog'));

    expect(dialog.getByText('Your AI limits were reset')).toBeInTheDocument();
    expect(dialog.getByText(/A cooldown below/)).toHaveTextContent(
      'A cooldown below 30 minutes resets to 1 hour or the shortest enabled interval',
    );
    expect(dialog.getByText(/200 messages/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Review AI keys' })).toBeEnabled();
  });
});

describe('useAiQuotaWatch', () => {
  const collection = (limitsUnlocked: boolean): ProjectApiKeys => ({
    limitsUnlocked,
    keys: [{ id: 4, keyHint: 'AIza…7fQ2' }],
  });

  function watch() {
    return render(
      <AppProviders queryClient={createQueryClient()}>
        <MemoryRouter>
          <Watcher />
        </MemoryRouter>
      </AppProviders>,
    );
  }

  beforeEach(() => {
    // One second a poll, so the transition arrives without fake timers.
    vi.stubEnv('VITE_AI_QUOTA_WATCH_SECONDS', '1');
    useProjectScopeStore.getState().setScope(1);
    useSessionStore.getState().setSession({
      role: 'manager',
      member: { id: 7, name: 'manager', fullName: 'Minh Tâm' },
      token: 'test-token',
    } as never);
    vi.spyOn(api.projects, 'listProjects').mockResolvedValue([
      { id: 1, name: 'UniFlow Release', shortName: 'UR', platform: 'Discord' },
    ] as never);
    vi.spyOn(api.projects, 'getProjectRole').mockResolvedValue({ role: 'manager' } as never);
    useModalsStore.getState().resetModals();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    useModalsStore.getState().resetModals();
  });

  it('opens the reset dialog the first time the last key with quota runs dry', async () => {
    const list = vi
      .spyOn(api.projectApiKey, 'listProjectApiKeys')
      .mockResolvedValueOnce(collection(true))
      .mockResolvedValue(collection(false));
    watch();

    await waitFor(
      () =>
        expect(useModalsStore.getState().modal).toEqual({
          id: 'aiLimitsReset',
          projectId: 1,
        }),
      { timeout: 8000 },
    );
    // Dismissing it must not bring it back on the next poll.
    const polls = list.mock.calls.length;
    useModalsStore.getState().closeModal();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(polls + 1), {
      timeout: 8000,
    });
    expect(useModalsStore.getState().modal).toBeNull();
  });

  it('says nothing when the manager removed the last key themselves', async () => {
    const list = vi
      .spyOn(api.projectApiKey, 'listProjectApiKeys')
      .mockResolvedValueOnce(collection(true))
      .mockResolvedValue({ limitsUnlocked: false, keys: [] });
    watch();

    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(2), { timeout: 8000 });
    expect(useModalsStore.getState().modal).toBeNull();
  });

  it('says nothing to a member, who cannot change these limits anyway', async () => {
    vi.spyOn(api.projects, 'getProjectRole').mockResolvedValue({ role: 'member' } as never);
    const list = vi
      .spyOn(api.projectApiKey, 'listProjectApiKeys')
      .mockResolvedValueOnce(collection(true))
      .mockResolvedValue(collection(false));
    watch();

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(list).not.toHaveBeenCalled();
    expect(useModalsStore.getState().modal).toBeNull();
  });
});

/** Mounts the watch on its own, the way ModalsProvider does. */
function Watcher() {
  useAiQuotaWatch();
  return null;
}

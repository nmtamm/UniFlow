import { installSettingsTransport, restoreSettingsTransport } from '@/test/settingsTransport';
import axios, { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/sessionStore';
import { apiRoot } from './client';
import {
  addProjectMember,
  addProjectMembers,
  deleteProject,
  deleteProjectError,
  getProjectSettings,
  listPlatformMembers,
  listSettingsMembers,
  listPendingInvitations,
  removeProjectMember,
  searchUsernames,
  settingsError,
  updateProjectSettings,
  type ProjectMemberResponse,
  type ProjectSettingsErrorResponse,
  type ProjectSettingsResponse,
} from './projectSettings';

const settingsUrl = `${apiRoot}/1/projects/1/settings`;
const membersUrl = `${apiRoot}/1/projects/1/members`;
const memberListUrl = `${apiRoot}/7/projects/1/members`;
const auth = { headers: { Authorization: 'Bearer settings-test-token' } };
const settings: ProjectSettingsResponse = {
  project_id: 1,
  name: 'Research Lab',
  platform: 'Telegram',
  channel: null,
  member_count: 2,
  auto_extract_enabled: false,
  auto_extract_interval_minutes: 60,
  auto_summary_enabled: true,
  auto_summary_interval_minutes: 60,
  max_messages_per_llm_run: 200,
  llm_cooldown_minutes: 30,
  reminder_interval_minutes: 1440,
};
const manager = {
  user_id: 7,
  username: 'manager',
  fullname: 'Minh Tâm',
  messaging_account_id: '1007',
  role: 'manager',
} satisfies ProjectMemberResponse;
const member = {
  user_id: 12,
  username: 'duy',
  fullname: null,
  messaging_account_id: '1012',
  role: 'member',
} satisfies ProjectMemberResponse;

function responseError(status: number, data: ProjectSettingsErrorResponse) {
  const headers = new AxiosHeaders();
  const config = { headers };
  return new AxiosError(data.detail, AxiosError.ERR_BAD_REQUEST, config, undefined, {
    data,
    status,
    statusText: String(status),
    headers,
    config,
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Project settings REST adapter', () => {
  beforeEach(() => {
    useSessionStore.getState().setSession({
      role: 'manager',
      member: {
        id: 7,
        name: 'manager',
        fullName: 'Minh Tâm',
        initials: 'MT',
        avatarColor: '#4361ee',
      },
      token: 'settings-test-token',
    });
  });

  it('reads the authenticated project and maps every configuration field', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: settings });

    expect(await getProjectSettings(1, 1)).toEqual({
      projectId: 1,
      name: 'Research Lab',
      platform: 'Telegram',
      channel: null,
      memberCount: 2,
      autoExtractEnabled: false,
      extractIntervalMinutes: 60,
      autoSummaryEnabled: true,
      summaryIntervalMinutes: 60,
      maxMessagesPerRun: 200,
      llmCooldownMinutes: 30,
      reminderIntervalMinutes: 1440,
    });
    expect(get).toHaveBeenCalledWith(settingsUrl, auth);
  });

  it('sends a partial PATCH preserving false and maps the saved configuration', async () => {
    const patch = vi.spyOn(axios, 'patch').mockResolvedValue({
      data: {
        ...settings,
        auto_summary_enabled: false,
        max_messages_per_llm_run: 80,
        llm_cooldown_minutes: 45,
      },
    });

    expect(
      await updateProjectSettings(1, 1, {
        autoSummaryEnabled: false,
        maxMessagesPerRun: 80,
        llmCooldownMinutes: 45,
        reminderIntervalMinutes: undefined,
      }),
    ).toMatchObject({
      autoSummaryEnabled: false,
      maxMessagesPerRun: 80,
      llmCooldownMinutes: 45,
      memberCount: 2,
    });
    expect(patch).toHaveBeenCalledWith(
      settingsUrl,
      { auto_summary_enabled: false, max_messages_per_llm_run: 80, llm_cooldown_minutes: 45 },
      auth,
    );
  });

  it('lists authenticated members in response order', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: [manager, member] });

    expect(await listSettingsMembers(7, 1)).toEqual([
      {
        userId: 7,
        username: 'manager',
        messagingAccountId: '1007',
        fullName: 'Minh Tâm',
        role: 'manager',
      },
      {
        userId: 12,
        username: 'duy',
        messagingAccountId: '1012',
        fullName: null,
        role: 'member',
      },
    ]);
    expect(get).toHaveBeenCalledWith(memberListUrl, auth);
  });

  it('searches the same username directory as project creation', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: ['duy'] });
    expect(await searchUsernames(' duy ')).toEqual(['duy']);
    expect(post).toHaveBeenCalledWith(`${apiRoot}/users/autocomplete`, null, {
      ...auth,
      params: { query: 'duy' },
    });
  });

  it('fetches platform accounts and posts a batch of selected members', async () => {
    const accounts = [{ id: '1012', name: 'duy', roles: ['Member'] }];
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: accounts });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      status: 201,
      data: [member],
    });

    await expect(listPlatformMembers(1, 1)).resolves.toEqual(accounts);
    await expect(
      addProjectMembers(1, 1, [{ username: ' duy ', messagingAccountId: '1012' }]),
    ).resolves.toEqual([
      {
        userId: 12,
        username: 'duy',
        messagingAccountId: '1012',
        fullName: null,
        role: 'member',
      },
    ]);
    expect(get).toHaveBeenCalledWith(`${apiRoot}/1/projects/1/platform-members`, auth);
    expect(post).toHaveBeenCalledWith(
      membersUrl,
      { members: [{ username: 'duy', messaging_account_id: '1012' }] },
      auth,
    );
  });

  it('posts a trimmed username and maps the 201 response', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ status: 201, data: [member] });

    expect(await addProjectMember(1, 1, ' duy ', '1012')).toEqual({
      userId: 12,
      username: 'duy',
      messagingAccountId: '1012',
      fullName: null,
      role: 'member',
    });
    expect(post).toHaveBeenCalledWith(
      membersUrl,
      { members: [{ username: 'duy', messaging_account_id: '1012' }] },
      auth,
    );
  });

  it('sends DELETE and resolves a 204 without a response body', async () => {
    const del = vi.spyOn(axios, 'delete').mockResolvedValue({ status: 204 });

    await expect(removeProjectMember(1, 1, 12)).resolves.toBeUndefined();
    expect(del).toHaveBeenCalledWith(`${membersUrl}/12`, auth);
  });

  it.each([
    [401, 'The session has expired.'],
    [403, 'Only project managers can view these settings.'],
    [404, 'Project not found.'],
  ])('preserves the GET error and message for HTTP %i', async (status, detail) => {
    const error = responseError(status, { detail });
    vi.spyOn(axios, 'get').mockRejectedValue(error);

    await expect(getProjectSettings(1, 1)).rejects.toBe(error);
    expect(settingsError(error, 'Fallback')).toBe(detail);
  });

  it.each([
    [409, 'A project with that name already exists.', { name: 'Existing project' }],
    [422, 'max_messages_per_llm_run must be between 1 and 200.', { maxMessagesPerRun: 201 }],
  ])('preserves the PATCH error and message for HTTP %i', async (status, detail, draft) => {
    const error = responseError(status, { detail });
    vi.spyOn(axios, 'patch').mockRejectedValue(error);

    await expect(updateProjectSettings(1, 1, draft)).rejects.toBe(error);
    expect(settingsError(error, 'Fallback')).toBe(detail);
  });

  it('preserves the duplicate membership conflict', async () => {
    const error = responseError(409, { detail: 'This account is already a project member.' });
    vi.spyOn(axios, 'post').mockRejectedValue(error);

    await expect(addProjectMember(1, 1, 'duy', '1012')).rejects.toBe(error);
    expect(settingsError(error, 'Fallback')).toBe('This account is already a project member.');
  });

  it('removes a project member without requiring task transfer', async () => {
    vi.spyOn(axios, 'delete').mockResolvedValue({ status: 204 });

    await expect(removeProjectMember(1, 1, 12)).resolves.toBeUndefined();
    expect(axios.delete).toHaveBeenCalledWith(
      expect.stringContaining('/projects/1/members/12'),
      expect.any(Object),
    );
  });

  it('deletes a project with the bearer token and keeps the 204 body empty', async () => {
    vi.spyOn(axios, 'delete').mockResolvedValue({ status: 204, data: '' });

    await expect(deleteProject(1, 1)).resolves.toBeUndefined();
    expect(axios.delete).toHaveBeenCalledWith(`${apiRoot}/1/projects/1`, auth);
  });

  it('shows the server sentence when a project cannot be deleted', async () => {
    const error = responseError(409, { detail: 'Archive the sprint before deleting.' });
    vi.spyOn(axios, 'delete').mockRejectedValue(error);

    await expect(deleteProject(1, 1)).rejects.toBe(error);
    expect(deleteProjectError(error)).toBe('Archive the sprint before deleting.');
  });

  it('names the reason per status when the failure carries no detail', () => {
    expect(deleteProjectError(responseError(403, { detail: '' }))).toBe(
      'You no longer manage this project, so you cannot delete it.',
    );
    expect(deleteProjectError(responseError(404, { detail: '' }))).toBe(
      'This project has already been deleted.',
    );
    expect(deleteProjectError(new Error('socket hang up'))).toBe(
      'Could not delete this project. Try again.',
    );
  });
});

it('uses HTTP for every operation with an isolated test transport', async () => {
  installSettingsTransport();
  const http = [
    vi.spyOn(axios, 'get'),
    vi.spyOn(axios, 'patch'),
    vi.spyOn(axios, 'post'),
    vi.spyOn(axios, 'delete'),
  ];

  const before = await getProjectSettings(1, 1);
  const saved = await updateProjectSettings(1, 1, { maxMessagesPerRun: 80 });
  expect(saved).toEqual({ ...before, maxMessagesPerRun: 80 });
  const reminderSaved = await updateProjectSettings(1, 1, { reminderIntervalMinutes: 30 });
  expect(reminderSaved.reminderIntervalMinutes).toBe(30);
  await expect(updateProjectSettings(1, 1, { reminderIntervalMinutes: 29 })).rejects.toMatchObject({
    response: { status: 422 },
  });

  const initialTeam = await listSettingsMembers(7, 1);
  const platformMembers = await listPlatformMembers(1, 1);
  expect(platformMembers.map(({ id }) => id)).toContain('1012');
  const addedMembers = await addProjectMembers(1, 1, [
    { username: 'duy', messagingAccountId: '1012' },
  ]);
  expect(await listPendingInvitations(7, 1)).toEqual(addedMembers);
  expect(await getProjectSettings(1, 1)).toMatchObject({ memberCount: initialTeam.length });
  await expect(
    addProjectMembers(1, 1, [{ username: 'duy', messagingAccountId: '1012' }]),
  ).rejects.toMatchObject({ response: { status: 409 } });
  expect(await listSettingsMembers(7, 1)).toEqual(initialTeam);
  await expect(deleteProject(1, 1)).resolves.toBeUndefined();
  http.forEach((method) => expect(method).toHaveBeenCalled());
});

afterEach(restoreSettingsTransport);

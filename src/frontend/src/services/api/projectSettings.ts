import axios from 'axios';
import type {
  Project,
  ProjectSettings,
  ProjectSettingsDraft,
  ProjectSettingsMember,
  SocialAccount,
} from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  toProjectSettings,
  toProjectSettingsMember,
  type ProjectMemberResponse,
  type ProjectMemberAssignment,
  type ProjectSettingsErrorResponse,
  type ProjectSettingsPatch,
  type ProjectSettingsResponse,
} from './dto/projectSettings.dto';
import {
  mockListPendingInvitations,
  mockGetProjectSettings,
  mockListProjectMembers,
  mockListPlatformMembers,
  mockAddProjectMembers,
  mockDeleteProject,
  mockPatchProjectSettings,
  mockRemoveProjectMember,
  mockSearchUsernames,
} from './projectSettings.mock';

export type * from './dto/projectSettings.dto';

/**
 * Enable only on a backend that implements
 * prepared_docs/api-contract/project-settings-api-contract.md. While this is off the
 * settings screen runs against the in-memory mock beside this module.
 */
export function projectSettingsApiEnabled(): boolean {
  return import.meta.env.VITE_PROJECT_SETTINGS_API === 'true';
}

/** Turns the camelCase draft into the snake_case patch the contract defines. */
export function toSettingsPatch(draft: Partial<ProjectSettingsDraft>): ProjectSettingsPatch {
  const patch: ProjectSettingsPatch = {};
  if (draft.name !== undefined) patch.name = draft.name;
  if (draft.autoExtractEnabled !== undefined) {
    patch.auto_extract_enabled = draft.autoExtractEnabled;
  }
  if (draft.extractIntervalMinutes !== undefined) {
    patch.auto_extract_interval_minutes = draft.extractIntervalMinutes;
  }
  if (draft.autoSummaryEnabled !== undefined) {
    patch.auto_summary_enabled = draft.autoSummaryEnabled;
  }
  if (draft.summaryIntervalMinutes !== undefined) {
    patch.auto_summary_interval_minutes = draft.summaryIntervalMinutes;
  }
  if (draft.maxMessagesPerRun !== undefined) {
    patch.max_messages_per_llm_run = draft.maxMessagesPerRun;
  }
  if (draft.llmCooldownMinutes !== undefined) {
    patch.llm_cooldown_minutes = draft.llmCooldownMinutes;
  }
  if (draft.reminderIntervalMinutes !== undefined) {
    patch.reminder_interval_minutes = draft.reminderIntervalMinutes;
  }
  return patch;
}

/** Reads one project's name, platform and automation config. Managers only. */
export async function getProjectSettings(
  userId: number,
  projectId: number,
  previewProject?: Project,
): Promise<ProjectSettings> {
  if (!projectSettingsApiEnabled()) {
    return toProjectSettings(await mockGetProjectSettings(projectId, previewProject));
  }
  const { data } = await axios.get<ProjectSettingsResponse>(
    `${API_URL}/${userId}/projects/${projectId}/settings`,
    sessionConfig(),
  );
  return toProjectSettings(data);
}

/** Writes only the fields that changed. All-or-nothing: a bad value writes nothing. */
export async function updateProjectSettings(
  userId: number,
  projectId: number,
  changes: Partial<ProjectSettingsDraft>,
): Promise<ProjectSettings> {
  const patch = toSettingsPatch(changes);
  if (!projectSettingsApiEnabled()) {
    return toProjectSettings(await mockPatchProjectSettings(projectId, patch));
  }
  const { data } = await axios.patch<ProjectSettingsResponse>(
    `${API_URL}/${userId}/projects/${projectId}/settings`,
    patch,
    sessionConfig(),
  );
  return toProjectSettings(data);
}

/** The project's members, managers first. */
export async function listSettingsMembers(user_id: number, projectId: number): Promise<ProjectSettingsMember[]> {
  if (!projectSettingsApiEnabled()) {
    return (await mockListProjectMembers(projectId)).map(toProjectSettingsMember);
  }
  const { data } = await axios.get<ProjectMemberResponse[]>(
    `${API_URL}/${user_id}/projects/${projectId}/members`,
    sessionConfig(),
  );
  return data.map(toProjectSettingsMember).sort((a, b) => {
    const aIsManager = a.role === 'manager';
    const bIsManager = b.role === 'manager';

    if (aIsManager !== bIsManager) {
      return aIsManager ? -1 : 1;
    }

    return a.username.localeCompare(b.username);
  });
}

/** Fetches the connected platform's members for a manager to add to this project. */
export async function listPlatformMembers(userId: number, projectId: number): Promise<SocialAccount[]> {
  if (!projectSettingsApiEnabled()) {
    return mockListPlatformMembers(projectId);
  }
  const { data } = await axios.get<SocialAccount[]>(
    `${API_URL}/${userId}/projects/${projectId}/platform-members`,
    sessionConfig(),
  );
  return data;
}

export async function listPendingInvitations(userId: number, projectId: number): Promise<ProjectSettingsMember[]> {
  if (!projectSettingsApiEnabled()) {
    return mockListPendingInvitations(projectId).map(toProjectSettingsMember);
  }
  const { data } = await axios.get<ProjectMemberResponse[]>(
    `${API_URL}/${userId}/projects/${projectId}/invitations`,
    sessionConfig(),
  );
  return data.map(toProjectSettingsMember);
}

/** Invites one account to join the project. */
export async function addProjectMember(
  userId: number,
  projectId: number,
  username: string,
  messagingAccountId: string,
): Promise<ProjectSettingsMember> {
  const [invited] = await addProjectMembers(userId, projectId, [{ username, messagingAccountId }]);
  return invited;
}

/** Sends invitations to a selected set of platform accounts atomically. */
export async function addProjectMembers(
  userId: number,
  projectId: number,
  members: ProjectMemberAssignment[],
): Promise<ProjectSettingsMember[]> {
  const request = members.map(({ username, messagingAccountId }) => ({
    username: username.trim(),
    messaging_account_id: messagingAccountId,
  }));
  if (!projectSettingsApiEnabled()) {
    return (await mockAddProjectMembers(projectId, members)).map(toProjectSettingsMember);
  }
  const { data } = await axios.post<ProjectMemberResponse[]>(
    `${API_URL}/${userId}/projects/${projectId}/members`,
    { members: request },
    sessionConfig(),
  );
  return data.map(toProjectSettingsMember);
}

/** Removes one member. The server rejects removal while that member has open project tasks. */
export async function removeProjectMember(userId: number, projectId: number, target_userId: number): Promise<void> {
  if (!projectSettingsApiEnabled()) {
    await mockRemoveProjectMember(projectId, target_userId);
    return;
  }
  await axios.delete(`${API_URL}/${userId}/projects/${projectId}/members/${target_userId}`, sessionConfig());
}

/** Account names matching what the manager has typed into the add field. */
export async function searchUsernames(query: string): Promise<string[]> {
  if (!projectSettingsApiEnabled()) return mockSearchUsernames(query);
  const { data } = await axios.post<{ usernames?: string[] } | string[]>(
    `${API_URL}/users/autocomplete`,
    null,
    { ...sessionConfig(), params: { query: query.trim() } },
  );
  return Array.isArray(data) ? data : (data.usernames ?? []);
}

export async function deleteProject(userId: number, projectId: number): Promise<void> {
  if (!projectSettingsApiEnabled()) {
    await mockDeleteProject(projectId);
    return;
  }
  await axios.delete(`${API_URL}/${userId}/projects/${projectId}`, sessionConfig());
}

/**
 * The sentence to show when deleting a project fails. The server's own `detail` wins;
 * these fallbacks cover a response that carries none, per status in the contract.
 */
export function deleteProjectError(error: unknown): string {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  const fallbacks: Record<number, string> = {
    401: 'Your session has expired. Sign in again to delete this project.',
    403: 'You no longer manage this project, so you cannot delete it.',
    404: 'This project has already been deleted.',
    409: 'This project cannot be deleted yet.',
    503: 'The server could not reach the database. Try again in a moment.',
  };
  return settingsError(
    error,
    (status && fallbacks[status]) || 'Could not delete this project. Try again.',
  );
}

/** The sentence to show the person when a settings call fails. */
export function settingsError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ProjectSettingsErrorResponse>(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
  }
  return fallback;
}

/** The policy may change after the settings form was opened. */
export function settingsAiLimitsLocked(error: unknown): boolean {
  return (
    axios.isAxiosError<ProjectSettingsErrorResponse>(error) &&
    error.response?.status === 422 &&
    error.response.data?.code === 'ai_limits_locked'
  );
}

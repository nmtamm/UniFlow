import axios from 'axios';
import type {
  Project,
  ProjectSettings,
  ProjectSettingsDraft,
  ProjectSettingsMember,
} from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  toProjectSettings,
  toProjectSettingsMember,
  type ProjectMemberResponse,
  type ProjectSettingsErrorResponse,
  type ProjectSettingsPatch,
  type ProjectSettingsResponse,
} from './dto/projectSettings.dto';
import {
  mockAddProjectMember,
  mockGetProjectSettings,
  mockListProjectMembers,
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
    patch.extract_interval_minutes = draft.extractIntervalMinutes;
  }
  if (draft.autoSummaryEnabled !== undefined) {
    patch.auto_summary_enabled = draft.autoSummaryEnabled;
  }
  if (draft.summaryIntervalMinutes !== undefined) {
    patch.summary_interval_minutes = draft.summaryIntervalMinutes;
  }
  if (draft.maxMessagesPerRun !== undefined) {
    patch.max_messages_per_run = draft.maxMessagesPerRun;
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
  projectId: number,
  previewProject?: Project,
): Promise<ProjectSettings> {
  if (!projectSettingsApiEnabled()) {
    return toProjectSettings(await mockGetProjectSettings(projectId, previewProject));
  }
  const { data } = await axios.get<ProjectSettingsResponse>(
    `${API_URL}/projects/${projectId}/settings`,
    sessionConfig(),
  );
  return toProjectSettings(data);
}

/** Writes only the fields that changed. All-or-nothing: a bad value writes nothing. */
export async function updateProjectSettings(
  projectId: number,
  changes: Partial<ProjectSettingsDraft>,
): Promise<ProjectSettings> {
  const patch = toSettingsPatch(changes);
  if (!projectSettingsApiEnabled()) {
    return toProjectSettings(await mockPatchProjectSettings(projectId, patch));
  }
  const { data } = await axios.patch<ProjectSettingsResponse>(
    `${API_URL}/projects/${projectId}/settings`,
    patch,
    sessionConfig(),
  );
  return toProjectSettings(data);
}

/** The project's members, managers first. */
export async function listSettingsMembers(projectId: number): Promise<ProjectSettingsMember[]> {
  if (!projectSettingsApiEnabled()) {
    return (await mockListProjectMembers(projectId)).map(toProjectSettingsMember);
  }
  const { data } = await axios.get<ProjectMemberResponse[]>(
    `${API_URL}/projects/${projectId}/members`,
    sessionConfig(),
  );
  return data.map(toProjectSettingsMember);
}

/** Adds one account to the project as a member. */
export async function addProjectMember(
  projectId: number,
  username: string,
): Promise<ProjectSettingsMember> {
  if (!projectSettingsApiEnabled()) {
    return toProjectSettingsMember(await mockAddProjectMember(projectId, username));
  }
  const { data } = await axios.post<ProjectMemberResponse>(
    `${API_URL}/projects/${projectId}/members`,
    { username: username.trim() },
    sessionConfig(),
  );
  return toProjectSettingsMember(data);
}

/** Removes one member. The server rejects removal while that member has open project tasks. */
export async function removeProjectMember(projectId: number, userId: number): Promise<void> {
  if (!projectSettingsApiEnabled()) {
    await mockRemoveProjectMember(projectId, userId);
    return;
  }
  await axios.delete(`${API_URL}/projects/${projectId}/members/${userId}`, sessionConfig());
}

/** Account names matching what the manager has typed into the add field. */
export async function searchUsernames(query: string): Promise<string[]> {
  if (!projectSettingsApiEnabled()) return mockSearchUsernames(query);
  const { data } = await axios.post<{ usernames?: string[] } | string[]>(
    `${API_URL}/query-username`,
    null,
    { ...sessionConfig(), params: { query: query.trim() } },
  );
  return Array.isArray(data) ? data : (data.usernames ?? []);
}

/** The sentence to show the person when a settings call fails. */
export function settingsError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ProjectSettingsErrorResponse>(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) return detail;
  }
  return fallback;
}

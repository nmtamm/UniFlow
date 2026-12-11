// Supplies sample projects and membership for the frontend preview.
import { AxiosError, AxiosHeaders } from 'axios';
import type { Project, SocialAccount } from '@/types';
import { respond } from './client';
import { previewLimitsUnlocked } from './projectApiKey.mock';
import type {
  ProjectMemberResponse,
  ProjectMemberAssignment,
  ProjectSettingsResponse,
  ProjectSettingsPatch,
} from './dto/projectSettings.dto';

/** Mirrors the demo accounts so the prototype's team card names the same people. */
const DIRECTORY: ProjectMemberResponse[] = [
  {
    user_id: 7,
    username: 'manager',
    fullname: 'Minh Tâm',
    messaging_account_id: '1007',
    role: 'manager',
  },
  {
    user_id: 8,
    username: 'member',
    fullname: 'Thu Linh',
    messaging_account_id: '1008',
    role: 'member',
  },
  {
    user_id: 9,
    username: 'khang',
    fullname: 'Minh Khang',
    messaging_account_id: '1009',
    role: 'member',
  },
  {
    user_id: 10,
    username: 'ngoc',
    fullname: 'Ngọc Linh',
    messaging_account_id: '1010',
    role: 'member',
  },
  {
    user_id: 11,
    username: 'phat',
    fullname: 'Hoàng Phát',
    messaging_account_id: '1011',
    role: 'member',
  },
  {
    user_id: 12,
    username: 'duy',
    fullname: 'Quang Duy',
    messaging_account_id: '1012',
    role: 'member',
  },
  { user_id: 13, username: 'an', fullname: null, messaging_account_id: '1013', role: 'member' },
];

function defaults(projectId: number, previewProject?: Project): ProjectSettingsResponse {
  const telegram = projectId === 2;
  return {
    project_id: projectId,
    name:
      previewProject?.name ??
      { 1: 'UniFlow Release', 2: 'Mobile Prototype', 3: 'Design Review' }[projectId] ??
      `Project ${projectId}`,
    platform: previewProject?.platform ?? (telegram ? 'Telegram' : 'Discord'),
    channel: previewProject
      ? previewProject.channel || null
      : telegram
        ? 'UniFlow Mobile'
        : '#general',
    member_count: 5,
    auto_extract_enabled: false,
    // The seed keeps `llm_cooldown_minutes` at or under both intervals, so turning an
    // automation on in the preview does not land on the cooldown rule straight away.
    auto_extract_interval_minutes: 60,
    auto_summary_enabled: false,
    auto_summary_interval_minutes: 60,
    max_messages_per_llm_run: 200,
    llm_cooldown_minutes: 30,
    reminder_interval_minutes: 1440,
  };
}

interface MockProjectState {
  settings: ProjectSettingsResponse;
  members: ProjectMemberResponse[];
}

/** Kept per project for the life of the tab, so edits survive navigating away and back. */
const states = new Map<number, MockProjectState>();

/** Drops every edit, so each test starts from the seeded project. Called by test/setup.ts. */
export function resetProjectSettingsMock() {
  states.clear();
}

function stateFor(projectId: number, previewProject?: Project): MockProjectState {
  let state = states.get(projectId);
  if (!state) {
    state = {
      settings: defaults(projectId, previewProject),
      members: DIRECTORY.slice(0, 5).map((m) => ({ ...m })),
    };
    state.settings.member_count = state.members.length;
    states.set(projectId, state);
  }
  return state;
}

function httpError(status: number, detail: string, code?: string): AxiosError {
  const headers = new AxiosHeaders();
  const config = { headers };
  const data = code ? { detail, code } : { detail };
  return new AxiosError(
    detail,
    status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    { data, status, statusText: String(status), headers, config, request: {} },
  );
}

function reject(status: number, detail: string, code?: string): Promise<never> {
  return Promise.reject(httpError(status, detail, code));
}

/**
 * Shared limits apply when the project loses its own quota. The one-hour cooldown
 * reset respects any shorter enabled schedule.
 * See prepared_docs/api-contract/project-settings-api-contract.md. Applied on read, so
 * a preview whose keys ran dry tells the same story the quota pop-up tells.
 *
 * `trg_Project_EnforceNoApiKeyDefaults` in src/database/trigger.sql still writes 1440
 * and 30 instead; that is the gap the key contract records for the backend side.
 */
function resetToDefaults(settings: ProjectSettingsResponse): ProjectSettingsResponse {
  // Only a value the project may no longer hold is rewritten. A cadence already at or
  // above the floor was legal without a key and stays exactly as the manager set it.
  const limit = (minutes: number) => (minutes < SHARED_QUOTA_FLOOR ? RESET_TO_MINUTES : minutes);
  const extractInterval = limit(settings.auto_extract_interval_minutes);
  const summaryInterval = limit(settings.auto_summary_interval_minutes);
  const resetCooldown = Math.min(
    RESET_TO_MINUTES,
    settings.auto_extract_enabled ? extractInterval : RESET_TO_MINUTES,
    settings.auto_summary_enabled ? summaryInterval : RESET_TO_MINUTES,
  );
  return {
    ...settings,
    auto_extract_interval_minutes: extractInterval,
    auto_summary_interval_minutes: summaryInterval,
    llm_cooldown_minutes:
      settings.llm_cooldown_minutes < SHARED_QUOTA_FLOOR
        ? resetCooldown
        : settings.llm_cooldown_minutes,
    max_messages_per_llm_run: Math.min(MAX_MESSAGES, settings.max_messages_per_llm_run),
  };
}

export function mockGetProjectSettings(
  projectId: number,
  previewProject?: Project,
): Promise<ProjectSettingsResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const state = stateFor(projectId, previewProject);
  // The database does this itself the moment the project has no quota of its own, so a
  // read after the keys ran dry must not still report the limits they bought.
  if (!previewLimitsUnlocked(projectId)) state.settings = resetToDefaults(state.settings);
  return respond(state.settings, 180);
}

/** The shared-quota floor, and the one a project with its own live key answers to. */
const SHARED_QUOTA_FLOOR = 30;
const OWN_KEY_FLOOR = 1;
const MAX_MESSAGES = 200;
/**
 * What an AI limit becomes when the project loses the quota that bought it: one hour.
 * Chosen over the 30-minute floor so the reset reads as a deliberate, safe cadence
 * rather than as "the fastest we still allow", and over a day so a project does not go
 * quiet for one.
 */
const RESET_TO_MINUTES = 60;

/**
 * Applies the same field rules the contract puts on the server — including the ones
 * that depend on the project's own AI keys, because a server that only checked the
 * fixed floors would accept a 5-minute interval from a project with no quota to run it.
 */
export function mockPatchProjectSettings(
  projectId: number,
  patch: ProjectSettingsPatch,
): Promise<ProjectSettingsResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const state = stateFor(projectId);

  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name || name.length > 60) return reject(422, 'name must be 1 to 60 characters.');
  }
  const aiFloor = previewLimitsUnlocked(projectId) ? OWN_KEY_FLOOR : SHARED_QUOTA_FLOOR;
  const floors = [
    ['auto_extract_interval_minutes', aiFloor],
    ['llm_cooldown_minutes', aiFloor],
    ['auto_summary_interval_minutes', aiFloor],
    // A reminder calls no model, so its floor does not move with the project's quota.
    ['reminder_interval_minutes', SHARED_QUOTA_FLOOR],
  ] as const;
  for (const [field, floor] of floors) {
    const value = patch[field];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < floor) {
      return reject(
        422,
        `${field} must be at least ${floor} minutes.`,
        floor === SHARED_QUOTA_FLOOR &&
          aiFloor === SHARED_QUOTA_FLOOR &&
          field !== 'reminder_interval_minutes'
          ? 'ai_limits_locked'
          : undefined,
      );
    }
  }
  const maxMessages = patch.max_messages_per_llm_run;
  if (
    maxMessages !== undefined &&
    (!Number.isInteger(maxMessages) || maxMessages < 1 || maxMessages > MAX_MESSAGES)
  ) {
    return reject(422, `max_messages_per_llm_run must be between 1 and ${MAX_MESSAGES}.`);
  }

  const merged: ProjectSettingsResponse = {
    ...state.settings,
    ...patch,
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
  };

  // `llm_cooldown_minutes` must not exceed the interval of an automation that is on,
  // or the cooldown would swallow that automation's runs. Checked on the merged record
  // because a PATCH may carry the cooldown, the interval, the toggle, or any two.
  const ceilings = [
    [
      merged.auto_extract_enabled,
      merged.auto_extract_interval_minutes,
      'auto_extract_interval_minutes',
    ],
    [
      merged.auto_summary_enabled,
      merged.auto_summary_interval_minutes,
      'auto_summary_interval_minutes',
    ],
  ] as const;
  for (const [enabled, interval, field] of ceilings) {
    if (enabled && merged.llm_cooldown_minutes > interval) {
      return reject(
        422,
        `llm_cooldown_minutes must not exceed ${field} (${interval}) while that automation is on.`,
        'llm_cooldown_above_interval',
      );
    }
  }

  state.settings = merged;
  return respond(state.settings, 320);
}

export function mockListProjectMembers(projectId: number): Promise<ProjectMemberResponse[]> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const members = [...stateFor(projectId).members].sort((a, b) =>
    a.role === b.role ? a.username.localeCompare(b.username) : a.role === 'manager' ? -1 : 1,
  );
  return respond(members, 180);
}

export function mockListPlatformMembers(projectId: number): SocialAccount[] {
  if (!Number.isInteger(projectId) || projectId < 1) return [];
  const isTelegram = stateFor(projectId).settings.platform === 'Telegram';
  const accounts = isTelegram ? DIRECTORY.slice(5) : DIRECTORY;
  return accounts.map(({ messaging_account_id, username, role }) => ({
    id: messaging_account_id,
    name: username,
    roles: [isTelegram ? 'administrator' : role],
  }));
}

export function mockAddProjectMembers(
  projectId: number,
  assignments: ProjectMemberAssignment[],
): Promise<ProjectMemberResponse[]> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const state = stateFor(projectId);
  const resolved = assignments.map((assignment) => {
    const user = DIRECTORY.find(
      ({ username }) => username.toLowerCase() === assignment.username.trim().toLowerCase(),
    );
    if (!user) throw httpError(404, 'Username not found.');
    if (
      state.members.some((member) => member.user_id === user.user_id) ||
      state.members.some((member) => member.messaging_account_id === assignment.messagingAccountId)
    ) {
      throw httpError(409, 'This account is already a project member.');
    }
    return {
      ...user,
      messaging_account_id: assignment.messagingAccountId,
      role: 'member' as const,
    };
  });
  if (
    new Set(resolved.map(({ user_id }) => user_id)).size !== resolved.length ||
    new Set(resolved.map(({ messaging_account_id }) => messaging_account_id)).size !==
      resolved.length
  ) {
    return reject(409, 'A selected member appears more than once.');
  }
  state.members.push(...resolved);
  state.settings.member_count = state.members.length;
  return respond(resolved, 280);
}

export function mockAddProjectMember(
  projectId: number,
  username: string,
  messagingAccountId: string,
): Promise<ProjectMemberResponse> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const wanted = username.trim().toLowerCase();
  if (!wanted) return reject(422, 'username is required.');
  const state = stateFor(projectId);
  const found = DIRECTORY.find((m) => m.username.toLowerCase() === wanted);
  if (!found) return reject(404, `No account is named ${username.trim()}.`);
  if (state.members.some(({ user_id }) => user_id === found.user_id)) {
    return reject(409, `${found.fullname ?? found.username} is already in this project.`);
  }
  const added: ProjectMemberResponse = {
    ...found,
    messaging_account_id: messagingAccountId,
    role: 'member',
  };
  state.members.push(added);
  state.settings = { ...state.settings, member_count: state.members.length };
  return respond(added, 280);
}

export function mockRemoveProjectMember(projectId: number, userId: number): Promise<void> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  const state = stateFor(projectId);
  const index = state.members.findIndex(({ user_id }) => user_id === userId);
  if (index === -1) return reject(404, 'That person is not in this project.');
  const managers = state.members.filter(({ role }) => role === 'manager');
  if (managers.length === 1 && managers[0].user_id === userId) {
    return reject(409, 'A project needs at least one manager.');
  }
  state.members.splice(index, 1);
  state.settings = { ...state.settings, member_count: state.members.length };
  return respond(undefined, 240);
}

/** Deletes the whole project, so the preview switcher drops it like the live endpoint would. */
export function mockDeleteProject(projectId: number): Promise<void> {
  if (!Number.isInteger(projectId) || projectId < 1) return reject(404, 'Project not found.');
  if (!states.has(projectId)) stateFor(projectId);
  states.delete(projectId);
  return respond(undefined, 320);
}

/** Names the add field can complete, so the prototype shows the directory it is matching. */
export function mockSearchUsernames(query: string): Promise<string[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return respond([], 0);
  return respond(
    DIRECTORY.filter(
      ({ username, fullname }) =>
        username.toLowerCase().includes(needle) || (fullname ?? '').toLowerCase().includes(needle),
    ).map(({ username }) => username),
    140,
  );
}

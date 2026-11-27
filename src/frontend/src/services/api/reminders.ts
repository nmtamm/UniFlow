import axios from 'axios';
import type { CheckInResponse, PendingCheckIn, ReminderSettings, TaskStatus } from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  REMINDER_ANSWER,
  toPendingCheckIn,
  toReminderSettings,
  type ReminderResponse,
  type ReminderSettingsResponse,
  type RespondInput,
  type RespondResponse,
} from './dto/reminder.dto';
import {
  mockListReminders,
  mockReminderSettings,
  mockRespondToReminder,
  mockUpdateReminderSettings,
} from './reminders.mock';

export type * from './dto/reminder.dto';
export { cadenceLabel, timeAgo } from './dto/reminder.dto';

/** The cadence a project starts on, and the floor a manager may set. */
export const DEFAULT_INTERVAL_MINUTES = 1440;
export const MIN_INTERVAL_MINUTES = 30;
export const MAX_INTERVAL_MINUTES = 43200;

/**
 * Enable only on a backend that implements
 * prepared_docs/api-contract/proactive-notification-api-contract.md.
 * While this is off the check-in prompt runs on in-memory reminders.
 */
export function proactiveApiEnabled(): boolean {
  return import.meta.env.VITE_PROACTIVE_API === 'true';
}

export interface CheckInScope {
  projectId?: number;
  /** 'team' is the manager window: the tasks waiting for their review. */
  scope?: 'self' | 'team';
}

/** The reminders currently aimed at this user, newest-assigned first. */
export async function listPendingCheckIns(
  userId: number,
  options: CheckInScope = {},
): Promise<PendingCheckIn[]> {
  if (!proactiveApiEnabled()) {
    return (await mockListReminders(userId, options)).map(toPendingCheckIn);
  }
  const { data } = await axios.get<ReminderResponse[]>(`${API_URL}/${userId}/reminders`, {
    ...sessionConfig(),
    params: {
      ...(options.projectId !== undefined && { project_id: options.projectId }),
      ...(options.scope && { scope: options.scope }),
    },
  });
  return (Array.isArray(data) ? data : []).map(toPendingCheckIn);
}

export interface CheckInResult {
  checkIn: PendingCheckIn;
  /** The task's status after the answer was recorded. */
  taskStatus: TaskStatus;
}

/**
 * Records the assignee's answer. 'working' confirms activity and promotes a to-do task to
 * on-going; 'blocked' records a note for the project's managers and leaves the task alone.
 * A manager's review reminder cannot be answered this way — the backend returns 403.
 */
export async function respondToCheckIn(
  userId: number,
  taskId: number,
  response: CheckInResponse,
  note?: string,
): Promise<CheckInResult> {
  const body: RespondInput = { response: REMINDER_ANSWER[response], note: note?.trim() || null };
  const data = proactiveApiEnabled()
    ? (
        await axios.post<RespondResponse>(
          `${API_URL}/${userId}/reminders/${taskId}/respond`,
          body,
          sessionConfig(),
        )
      ).data
    : await mockRespondToReminder(userId, taskId, body);
  return { checkIn: toPendingCheckIn(data.reminder), taskStatus: data.task_status };
}

/** The project's reminder cadence. Managers only; the backend answers 403 otherwise. */
export async function getReminderSettings(
  userId: number,
  projectId: number,
): Promise<ReminderSettings> {
  if (!proactiveApiEnabled()) {
    return toReminderSettings(await mockReminderSettings(projectId));
  }
  const { data } = await axios.get<ReminderSettingsResponse>(
    `${API_URL}/${userId}/projects/${projectId}/reminder-settings`,
    sessionConfig(),
  );
  return toReminderSettings(data);
}

/** Changes the cadence. Minute-accurate, and never below MIN_INTERVAL_MINUTES. */
export async function updateReminderSettings(
  userId: number,
  projectId: number,
  intervalMinutes: number,
): Promise<ReminderSettings> {
  const body = { interval_minutes: intervalMinutes };
  if (!proactiveApiEnabled()) {
    return toReminderSettings(await mockUpdateReminderSettings(projectId, intervalMinutes));
  }
  const { data } = await axios.patch<ReminderSettingsResponse>(
    `${API_URL}/${userId}/projects/${projectId}/reminder-settings`,
    body,
    sessionConfig(),
  );
  return toReminderSettings(data);
}

export function reminderError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const detail = error.response?.data?.detail;
    return typeof detail === 'string' ? detail : fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

/** True when the task already moved on, e.g. answered from the chat bot. */
export function isCheckInConflict(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 409;
}

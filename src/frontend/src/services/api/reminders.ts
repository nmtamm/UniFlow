import axios from 'axios';
import type { PendingCheckIn, ReminderSettings } from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  toPendingCheckIn,
  toReminderSettings,
  type ReminderResponse,
  type ReminderSettingsResponse,
} from './dto/reminder.dto';
import {
  mockListReminders,
  mockReminderSettings,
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
  return true;
}

export interface CheckInScope {
  projectId?: number;
  /** 'self' is member window (to-do / on-going); 'team' is manager window (in-review). */
  scope?: 'self' | 'team';
}

/** The read-only reminders currently aimed at this user within their scope. */
export async function listPendingCheckIns(
  userId: number,
  options: CheckInScope = {},
): Promise<PendingCheckIn[]> {
  // if (!proactiveApiEnabled()) {
  //   return (await mockListReminders(userId, options)).map(toPendingCheckIn);
  // }
  console.log('listPendingCheckIns', userId, options);
  const { data } = await axios.get<ReminderResponse[]>(`${API_URL}/${userId}/reminders`, {
    ...sessionConfig(),
    params: {
      project_id: options.projectId,
      ...(options.scope && { scope: options.scope }),
    },
  });
  return (Array.isArray(data) ? data : []).map(toPendingCheckIn);
}

/** Marks reminders in the selected project scope as read for this user. */
export async function markRemindersRead(
  userId: number,
  projectId: number,
): Promise<void> {
  // if (!proactiveApiEnabled()) return;
  await axios.post(
    `${API_URL}/${userId}/projects/${projectId}/reminders/read`,
    undefined,
    {
      ...sessionConfig(),
    },
  );
}

export function reminderError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const detail = error.response?.data?.detail;
    return typeof detail === 'string' ? detail : fallback;
  }
  return error instanceof Error ? error.message : fallback;
}
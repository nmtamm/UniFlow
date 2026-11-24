import axios from 'axios';
import type { CheckInResponse, PendingCheckIn, TaskStatus } from '@/types';
import { apiRoot as API_URL, sessionConfig } from './client';
import {
  REMINDER_ANSWER,
  toPendingCheckIn,
  type ReminderResponse,
  type RespondInput,
  type RespondResponse,
  type SnoozeInput,
} from './dto/reminder.dto';
import { mockListReminders, mockRespondToReminder, mockSnoozeReminder } from './reminders.mock';

export type * from './dto/reminder.dto';

/** Default snooze window, matching the "Snooze 30m" button. */
export const SNOOZE_MINUTES = 30;

/**
 * Enable only on a backend that implements
 * docs/api-contract/proactive-notification-api-contract.md.
 * While this is off the check-in prompt runs on an in-memory reminder.
 */
export function proactiveApiEnabled(): boolean {
  return import.meta.env.VITE_PROACTIVE_API === 'true';
}

export interface CheckInScope {
  projectId?: number;
  /** 'team' is the manager's read-only view of their members' reminders. */
  scope?: 'self' | 'team';
}

/** Reminders still waiting for an answer, newest first. */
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
 * Records the assignee's answer. 'working' confirms activity and promotes the task to on-going;
 * 'blocked' is stored as a "No", which makes the scheduler re-send the reminder.
 * 'snooze' is not an answer — call `snoozeCheckIn` instead.
 */
export async function respondToCheckIn(
  reminderId: number,
  response: Exclude<CheckInResponse, 'snooze'>,
  note?: string,
): Promise<CheckInResult> {
  const answer = REMINDER_ANSWER[response];
  if (!answer) throw new Error(`'${response}' is not a recordable check-in answer.`);
  const body: RespondInput = { response: answer, note: note?.trim() || null };
  const data = proactiveApiEnabled()
    ? (
        await axios.post<RespondResponse>(
          `${API_URL}/reminders/${reminderId}/respond`,
          body,
          sessionConfig(),
        )
      ).data
    : await mockRespondToReminder(reminderId, body);
  return { checkIn: toPendingCheckIn(data.reminder), taskStatus: data.task_status };
}

/** Postpones the next reminder without recording an answer. */
export async function snoozeCheckIn(
  reminderId: number,
  minutes: number = SNOOZE_MINUTES,
): Promise<PendingCheckIn> {
  const body: SnoozeInput = { minutes };
  if (!proactiveApiEnabled()) {
    return toPendingCheckIn(await mockSnoozeReminder(reminderId, minutes));
  }
  const { data } = await axios.post<ReminderResponse>(
    `${API_URL}/reminders/${reminderId}/snooze`,
    body,
    sessionConfig(),
  );
  return toPendingCheckIn(data);
}

export function reminderError(error: unknown, fallback: string): string {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const detail = error.response?.data?.detail;
    return typeof detail === 'string' ? detail : fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

/** True when the reminder was already answered elsewhere, e.g. from the chat bot. */
export function isCheckInConflict(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 409;
}

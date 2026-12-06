// Wire shapes for prepared_docs/api-contract/project-settings-api-contract.md.
import type {
  Platform,
  ProjectSettings,
  ProjectSettingsMember,
  Role,
} from '@/types';

export interface ProjectSettingsResponse {
  project_id: number;
  name: string;
  platform: Platform;
  channel: string | null;
  member_count: number;
  auto_extract_enabled: boolean;
  extract_interval_minutes: number;
  auto_summary_enabled: boolean;
  summary_interval_minutes: number;
  max_messages_per_run: number;
  llm_cooldown_minutes: number;
  reminder_interval_minutes: number;
}

/** Only the fields a PATCH may carry, each optional. */
export interface ProjectSettingsPatch {
  name?: string;
  auto_extract_enabled?: boolean;
  extract_interval_minutes?: number;
  auto_summary_enabled?: boolean;
  summary_interval_minutes?: number;
  max_messages_per_run?: number;
  llm_cooldown_minutes?: number;
  reminder_interval_minutes?: number;
}

export interface ProjectMemberResponse {
  user_id: number;
  username: string;
  fullname: string | null;
  messaging_account_id: string;
  role: Role;
}

export interface ProjectMemberAssignment {
  username: string;
  messagingAccountId: string;
}

export interface ProjectSettingsErrorResponse {
  detail: string;
  code?: string;
  /** Present when code is open_tasks_require_transfer. */
  open_task_count?: number;
}

export function toProjectSettings(res: ProjectSettingsResponse): ProjectSettings {
  return {
    projectId: res.project_id,
    name: res.name,
    platform: res.platform === 'Telegram' ? 'Telegram' : 'Discord',
    channel: res.channel ?? null,
    memberCount: res.member_count,
    autoExtractEnabled: Boolean(res.auto_extract_enabled),
    extractIntervalMinutes: res.extract_interval_minutes,
    autoSummaryEnabled: Boolean(res.auto_summary_enabled),
    summaryIntervalMinutes: res.summary_interval_minutes,
    maxMessagesPerRun: res.max_messages_per_run,
    llmCooldownMinutes: res.llm_cooldown_minutes,
    reminderIntervalMinutes: res.reminder_interval_minutes,
  };
}

export function toProjectSettingsMember(res: ProjectMemberResponse): ProjectSettingsMember {
  return {
    userId: res.user_id,
    username: res.username,
    messagingAccountId: res.messaging_account_id,
    fullName: res.fullname ?? null,
    role: res.role === 'manager' ? 'manager' : 'member',
  };
}

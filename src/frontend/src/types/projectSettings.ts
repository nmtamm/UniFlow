import type { Platform } from './project';

/**
 * One project's configuration as the settings screen reads it.
 * Mirrors prepared_docs/api-contract/project-settings-api-contract.md.
 */
export interface ProjectSettings {
  projectId: number;
  name: string;
  platform: Platform;
  /** Null until the project is connected to a channel. */
  channel: string | null;
  memberCount: number;
  autoExtractEnabled: boolean;
  /** Minutes between two extraction runs. At least 30. */
  extractIntervalMinutes: number;
  autoSummaryEnabled: boolean;
  /** Minutes between two summaries. At least 30. */
  summaryIntervalMinutes: number;
  /** Maximum messages used by extraction or summarization in one run. */
  maxMessagesPerRun: number;
  /** Minimum wait between extraction and summarization AI requests, in minutes. */
  llmCooldownMinutes: number;
  /** Minutes between inactivity sweeps. Over 30; one day by default. */
  reminderIntervalMinutes: number;
}

/** The fields the project settings API accepts on update. */
export type ProjectSettingsDraft = Omit<
  ProjectSettings,
  'projectId' | 'platform' | 'channel' | 'memberCount'
>;

/** Someone on the project, as the team card lists them. */
export interface ProjectSettingsMember {
  userId: number;
  username: string;
  messagingAccountId: string;
  /** Null when the account has no display name; show `username` instead. */
  fullName: string | null;
  role: 'manager' | 'member';
}

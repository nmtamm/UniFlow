// In-memory store that stands in for the backend. Changes last until the page reloads.

import type {
  AppNotification,
  ConversationSummary,
  DivisionFeedback,
  ExtractedTask,
  InboxItem,
  Member,
  Project,
  ProjectId,
  ReportSnapshot,
  Role,
  SalaryProfile,
  SummarySettings,
  Task,
  TaskFeedback,
} from '@/types';
import * as seed from './data';

export interface CheckInRecord {
  taskId: string;
  memberId: string;
  assignedAgo: string;
}

export interface MockDb {
  members: Member[];
  projects: Project[];
  projectMembers: Record<ProjectId, string[]>;
  projectRoles: Record<ProjectId, Record<string, Role>>;
  tasks: Task[];
  pendingTasks: Task[];
  extractedTasks: ExtractedTask[];
  summaries: Record<ProjectId, ConversationSummary>;
  summarySettings: Record<ProjectId, SummarySettings>;
  divisionFeedback: DivisionFeedback[];
  notifications: AppNotification[];
  inbox: InboxItem[];
  taskFeedback: TaskFeedback[];
  /** Extracted task id to the board task it became once both sides confirmed. */
  promotedTasks: Record<string, string>;
  pendingCheckIns: CheckInRecord[];
  checkInLog: Array<{ taskId: string; memberId: string; response: string }>;
  crawlParticipants: Array<{ memberId: string; note: string }>;
  reportSnapshots: ReportSnapshot[];
  salaryProfiles: SalaryProfile[];
  sprint: { initialized: boolean; nextNumber: number };
  sequence: number;
  /**
   * User id to password (the User table's password column). Plain text only because this is
   * sample data; the backend stores a hash and never sends it to the client.
   */
  passwords: Record<string, string>;
}

function createDb(): MockDb {
  return structuredClone({
    members: seed.members,
    projects: seed.projects,
    projectMembers: seed.projectMembers,
    projectRoles: seed.projectRoles,
    tasks: seed.tasks,
    pendingTasks: [],
    extractedTasks: seed.extractedTasks,
    summaries: seed.summaries,
    summarySettings: seed.summarySettings,
    divisionFeedback: seed.divisionFeedback,
    notifications: seed.notifications,
    inbox: seed.inbox,
    taskFeedback: seed.taskFeedback,
    promotedTasks: {},
    pendingCheckIns: seed.pendingCheckIns,
    checkInLog: [],
    crawlParticipants: seed.crawlParticipants,
    reportSnapshots: seed.reportSnapshots,
    salaryProfiles: seed.salaryProfiles,
    sprint: { initialized: false, nextNumber: 3 },
    sequence: 300,
    passwords: Object.fromEntries(seed.members.map((m) => [m.id, seed.DEMO_PASSWORD])),
  });
}

export const db: MockDb = createDb();

/** Restores the sample data; used by tests. */
export function resetMockDb(): void {
  Object.assign(db, createDb());
}

export function nextId(prefix: string): string {
  db.sequence += 1;
  return `${prefix}${db.sequence}`;
}

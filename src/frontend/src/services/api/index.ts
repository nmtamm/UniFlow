// The only module the UI uses to read or change data. It serves sample data for now; swap the
// implementations for HTTP calls when the backend exists, keeping the same signatures.

import { db } from '@/services/mock';
import type { ReportSnapshot, SalaryProfile } from '@/types';
import * as auth from './auth';
import { respond } from './client';
import * as extraction from './extraction';
import * as inbox from './inbox';
import * as notifications from './notifications';
import * as projects from './projects';
import * as reminders from './reminders';
import * as summary from './summary';
import * as tasks from './tasks';

const reports = {
  listSnapshots: (): Promise<ReportSnapshot[]> => respond(db.reportSnapshots),
  listSalaryProfiles: (): Promise<SalaryProfile[]> => respond(db.salaryProfiles),
};

export const api = {
  auth,
  projects,
  tasks,
  extraction,
  inbox,
  notifications,
  reminders,
  reports,
  summary,
};

export * from './dto';
export { ApiError } from './client';
export { mutationKeys, queryKeys } from './queryKeys';
export type {
  Account,
  ChangePasswordInput,
  DeleteAccountInput,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from './auth';
export type { FetchResult, Scenario6Key, UpdateExtractedTaskInput } from './extraction';
export type { SendFeedbackInput, TaskDetail } from './inbox';
export type { CheckInResult, CheckInScope } from './reminders';
export type {
  CreateTaskInput,
  TaskResource,
} from './tasks';

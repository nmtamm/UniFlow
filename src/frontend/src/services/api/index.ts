// Runtime API boundary: reads and writes use backend HTTP endpoints.

import * as autoDivision from './autoDivision';
import * as auth from './auth';
import * as extraction from './extraction';
import * as inbox from './inbox';
import * as notifications from './notifications';
import * as performanceReview from './performanceReview';
import * as projects from './projects';
import * as projectApiKey from './projectApiKey';
import * as projectSettings from './projectSettings';
import * as reminders from './reminders';
import * as summary from './summary';
import * as tasks from './tasks';

export const api = {
  auth,
  autoDivision,
  projects,
  projectApiKey,
  projectSettings,
  tasks,
  extraction,
  inbox,
  notifications,
  performanceReview,
  reminders,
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
export type { UpdateExtractedTaskInput } from './extraction';
export type { SendFeedbackInput, TaskDetail } from './inbox';
export type {
  CreateTaskInput,
  TaskResource,
} from './tasks';

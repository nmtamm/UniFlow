import { db, nextId } from '@/services/mock';
import type {
  ExtractedTask,
  FeedbackReason,
  InboxEntry,
  ManagedTask,
  ProjectId,
  Task,
  TaskFeedback,
  TaskInboxEvent,
} from '@/types';
import { today } from '@/utils/date';
import { fail, respond } from './client';
const API_URL = 'http://localhost:8000/api';
import axios from 'axios';

export interface TaskDetail {
  task: ManagedTask;
  /** Every feedback on the task, newest first. The screen decides who may see which. */
  feedback: TaskFeedback[];
}

export interface SendFeedbackInput {
  taskId: number;
  fromId: number;
  reason: FeedbackReason;
  message: string;
  proposedDueDate: string | null;
}

/** Demo "now": the fixed demo date with the real clock time, 'YYYY-MM-DDTHH:MM'. */
function now(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${today()}T${hh}:${mm}`;
}

function managersOf(projectId: ProjectId): number[] {
  const roles = db.projectRoles[projectId] ?? {};
  return Object.entries(roles)
    .filter(([_, role]) => role === 'manager')
    .map(([memberId]) => Number(memberId));
}

type Found =
  | { source: 'extraction'; ext: ExtractedTask }
  | { source: 'pending'; task: Task }
  | { source: 'board'; task: Task };

/** An extracted task, a manual pending task, or the board task it was promoted to once both sides confirmed. */
async function findTask(user_id: number, project_id: number, taskId: number): Promise<Found | null> {
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/tasks/${taskId}`);
  if (response.data) {
    const task = {
      id: response.data.id,
      title: response.data.title,
      projectId: response.data.project_id,
      description: response.data.description,
      assigneeId: response.data.user_id,
      status: response.data.status,
      dueDate: response.data.due_date,
      purpose: null,
      sprint: null,
      isPersonal: response.data.personal,
      purpose_id: response.data.purpose_id,
      sprint_id: response.data.sprint_id,
      resources: response.data.attachments ?? [],
      parentId: null,
      childId: null
    }
    if (response.data.status === 'pending-accept') {
      return {
        source: 'pending', task: task
      };
    }
    else
      return { source: 'board', task: task };
  }
  return null;
}

function toManaged(found: Found): ManagedTask {
  if (found.source === 'extraction') {
    const { ext } = found;
    return {
      id: ext.id,
      projectId: ext.projectId,
      title: ext.title,
      description: ext.description,
      assigneeId: ext.assigneeId,
      dueDate: ext.dueDate,
      source: 'extraction',
      status: null,
      memberReady: ext.memberReady,
      purpose: null,
      sprint: null,
      resources: [],
      isRework: false,
      purpose_id: ext.purpose_id,
      sprint_id: ext.sprint_id,
    };
  }
  if (found.source === 'pending') {
    const { task } = found;
    return {
      id: task.id,
      projectId: task.projectId,
      title: task.title,
      description: task.description,
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      source: 'pending',
      status: task.status ?? 'pending',
      memberReady: false,
      purpose: task.purpose,
      sprint: task.sprint,
      resources: task.resources ?? [],
      isRework: task.parentId !== null,
      purpose_id: task.purpose_id,
      sprint_id: task.sprint_id,
    };
  }
  const { task } = found;
  return {
    id: task.id,
    projectId: task.projectId,
    title: task.title,
    description: task.description,
    assigneeId: task.assigneeId,
    dueDate: task.dueDate,
    source: 'board',
    status: task.status,
    memberReady: true,
    purpose: task.purpose,
    sprint: task.sprint,
    resources: task.resources ?? [],
    isRework: task.parentId !== null,
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
  };
}

async function pushTaskItem(
  recipientId: number,
  task: { id: number; projectId: ProjectId },
  event: TaskInboxEvent,
  actorId: number,
  note: string | null,
): Promise<any> {
  const response = await axios.post(`${API_URL}/${recipientId}/notifications`, {
    content: note ? note : `You have a new task notification for task #${task.id}`,
    date: new Date().toISOString(),
    project_id: task.projectId,
    task_id: task.id,
    event: event,
  });
  console.log('pushTaskItem response:', response.data);
  return response.data;
}

/**
 * Called by Task extraction when the manager confirms a task: the assignee gets a task card.
 * This is the only place new task cards come from.
 */
export function notifyTaskConfirmed(ext: ExtractedTask): void {
  if (!ext.assigneeId) return;
  // A manager who takes the task themself already knows about it.
  if (managersOf(ext.projectId).includes(ext.assigneeId)) return;
  const actorId = managersOf(ext.projectId)[0] ?? ext.assigneeId;
  pushTaskItem(ext.assigneeId, ext, 'assigned', actorId, null);
}

/** Keeps cards pointing at a task when it moves from Task extraction to the board. */
export function notifyTaskPromoted(extId: number, boardId: number): void {

}

/** The signed-in person's task and feedback cards, newest first, with each task's title. */
export async function listInbox(userId: number): Promise<InboxEntry[]> {
  const response = await axios.get(
    `${API_URL}/${userId}/notifications`
  );
  console.log('listInbox response:', response.data);
  const notifications = await Promise.all(
    response.data.map(async (item: any): Promise<InboxEntry | null> => {
      const found = await findTask(
        userId,
        item.project_id,
        item.task_id
      );

      if (!found) return null;

      // Handle the three possible task sources
      let taskTitle: string;
      let dueDate: string | null;

      switch (found.source) {
        case 'extraction':
          taskTitle = found.ext.title;
          dueDate = found.ext.dueDate;
          break;

        case 'pending':
        case 'board':
          taskTitle = found.task.title;
          dueDate = found.task.dueDate;
          break;
      }

      const base = {
        id: item.id,
        recipientId: item.user_id,
        projectId: item.project_id,
        taskId: item.task_id,
        createdAt: item.created_at,
        unread: item.unread,
        taskTitle,
        dueDate,
      };

      if (item.kind === 'task') {
        return {
          ...base,
          kind: 'task',
          event: item.event,
          actorId: item.actor_id,
          note: item.note,
        };
      }

      return {
        ...base,
        kind: 'feedback',
        feedbackId: item.feedback_id,
      };
    })
  );

  return notifications
    .filter((item): item is InboxEntry => item !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listTaskFeedback(user_id: number): Promise<TaskFeedback[]> {
  const response = await axios.get(`${API_URL}/${user_id}/feedbacks`);
  const feedbacks: TaskFeedback[] = response.data.map((f: any) => ({
    id: f.id,
    taskId: f.task_id,
    projectId: f.project_id,
    fromId: f.requester_id,
    reason: f.reason,
    message: f.member_feedback,
    proposedDueDate: f.requested_due_date,
    status: f.status,
    reply: f.manager_response,
  }));
  return feedbacks;
}

export async function markInboxRead(user_id: number, project_id: number, ids: number[]): Promise<any> {
  const response = await axios.post(`${API_URL}/${user_id}/projects/${project_id}/notifications/mark-all-read`)

  if (response.data.success === false) {
    throw new Error(response.data.message);
  }

}

export async function getTaskDetail(user_id: number, project_id: number, taskId: number): Promise<TaskDetail> {
  const found = await findTask(user_id, project_id, taskId);
  if (!found) {
    throw new Error('This task no longer exists.');
  }
  const task = toManaged(found);
  const feedbacks = await listTaskFeedback(user_id);
  const taskFeedbacks = feedbacks.filter((f) => f.taskId === task.id);
  return { task, feedback: taskFeedbacks };
}

/** The assignee reports a problem; every manager of the project gets a feedback card. */
export async function sendTaskFeedback(user_id: number, project_id: number, input: SendFeedbackInput): Promise<void> {
  const found = await findTask(user_id, project_id, input.taskId);
  if (!found) return fail('This task no longer exists.');
  const task = toManaged(found);
  if (task.assigneeId !== input.fromId) return fail('Only the assignee can send feedback.');
  if (managersOf(task.projectId).includes(input.fromId))
    return fail('Managers change their own tasks directly instead of sending feedback.');
  if (!input.message.trim()) return fail('Write what is wrong before sending.');

  await axios.post(`${API_URL}/${user_id}/projects/${project_id}/tasks/${task.id}/feedbacks`, {
    task_id: task.id,
    project_id: task.projectId,
    requester_id: input.fromId,
    reason: input.reason,
    member_feedback: input.message.trim(),
    requested_due_date: input.reason === 'deadline' ? input.proposedDueDate : null,
    status: 'open',
    manager_response: null,
    id: null,
  });
}

async function openFeedback(project_id: number, task_id: number, feedbackId: number, user_id: number) {
  // Check if the feedback exists and is open and the manager is allowed to answer it
  const response = await axios.get(`${API_URL}/${user_id}/projects/${project_id}/tasks/${task_id}/feedbacks/${feedbackId}`);
  if (response.data.success === false) {
    throw new Error(response.data.message);
  }

  // Get out the task details
  const task = await findTask(user_id, project_id, task_id);
  if (!task) {
    throw new Error('This task no longer exists.');
  }

  // Get the feedback details
  const feedbacks = await listTaskFeedback(user_id);
  const feedback = feedbacks.find((f) => f.id === feedbackId);
  if (!feedback) {
    throw new Error('This feedback no longer exists.');
  }
  return { feedback: feedback, task: toManaged(task) };
}

/** The manager updates the task (here, its deadline) and sends it back to the member. */
export async function resendTask(
  feedbackId: number,
  user_id: number,
  changes: {
    title: string;
    description: string;
    assigneeId: number;
    purpose_id: number | null;
    sprint_id: number | null;
    dueDate: string | null;
    note: string;
  },
  project_id: number,
  task_id: number,
): Promise<void> {

  // Step 1: Open the feedback and get the task
  const found = await openFeedback(project_id, task_id, feedbackId, user_id);
  const { feedback, task } = found;

  // Step 2: Update the task's due date
  task.dueDate = changes.dueDate;

  // Step 3: Update the feedback's status and reply
  feedback.status = 'resent';
  feedback.reply = changes.note.trim() || null;


  // Step 4: Update the assignee if provided
  if (changes.assigneeId !== task.assigneeId) {
    task.assigneeId = changes.assigneeId;
  }

  // Step 5: Update the purpose and sprint if provided
  if (changes.purpose_id !== null) {
    task.purpose_id = changes.purpose_id;
  }

  if (changes.sprint_id !== null) {
    task.sprint_id = changes.sprint_id;
  }

  // Step 6: Update the title and description if provided
  if (changes.title.trim() !== task.title) {
    task.title = changes.title.trim();
  }
  if (changes.description.trim() !== task.description) {
    task.description = changes.description.trim();
  }

  // Step 4: Save update task to backend  
  await axios.post(`${API_URL}/${user_id}/projects/${project_id}/tasks/${task.id}`, {
    task: {
      id: task.id,
      project_id: task.projectId,
      description: task.description,
      due_date: task.dueDate,
      personal: false,
      purpose_id: task.purpose_id,
      sprint_id: task.sprint_id,
      attachments: task.resources,
      status: task.status,
      title: task.title,
      assigned_time: null,
      user_id: task.assigneeId,
    },
    feedback: {
      id: feedback.id,
      task_id: feedback.taskId,
      project_id: feedback.projectId,
      requester_id: feedback.fromId,
      reason: feedback.reason,
      member_feedback: feedback.message,
      requested_due_date: feedback.proposedDueDate,
      status: feedback.status,
      manager_response: feedback.reply,
    },
  });
}

/** The manager keeps the task as it is; the member is told why. */
export async function rejectFeedback(
  feedbackId: number,
  user_id: number,
  note: string,
  project_id: number,
  task_id: number,
): Promise<void> {
  const found = await openFeedback(project_id, task_id, feedbackId, user_id);
  const { feedback, task } = found;
  feedback.status = 'rejected';
  feedback.reply = note.trim() || null;
  task.status = 'to-do';
  await axios.post(`${API_URL}/${user_id}/projects/${project_id}/tasks/${task.id}`, {
    task: {
      id: task.id,
      project_id: task.projectId,
      description: task.description,
      due_date: task.dueDate,
      personal: false,
      purpose_id: task.purpose_id,
      sprint_id: task.sprint_id,
      attachments: task.resources,
      status: task.status,
      title: task.title,
      assigned_time: null,
      user_id: task.assigneeId,
    },
    feedback: {
      id: feedback.id,
      task_id: feedback.taskId,
      project_id: feedback.projectId,
      requester_id: feedback.fromId,
      reason: feedback.reason,
      member_feedback: feedback.message,
      requested_due_date: feedback.proposedDueDate,
      status: feedback.status,
      manager_response: feedback.reply,
    },
  });
}

/** The assignee accepts an assigned task; it moves to the board. */
export async function acceptTask(user_id: number, project_id: number, task_id: number): Promise<void> {
  const found = await findTask(user_id, project_id, task_id);
  if (!found) return fail('This task no longer exists.');
  const task = toManaged(found);

  // Update task status to "to-do"
  task.status = 'to-do';

  const response = await axios.post(`${API_URL}/${user_id}/projects/${project_id}/tasks/${task_id}/accept`, {
    id: task.id,
    title: task.title,
    project_id: task.projectId,
    description: task.description,
    due_date: task.dueDate,
    personal: false,
    purpose_id: task.purpose_id,
    sprint_id: task.sprint_id,
    attachments: task.resources,
    status: task.status,
    assigned_time: null,
    user_id: task.assigneeId,
  });
}

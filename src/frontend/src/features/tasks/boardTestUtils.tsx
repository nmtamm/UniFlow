import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import axios, { AxiosError } from 'axios';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { ToastProvider } from '@/app/providers/ToastProvider';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import { addDays, today } from '@/utils/date';
import type { TaskFeedback, TaskStatus } from '@/types';
import { NotificationsPage } from '@/pages/Notifications/NotificationsPage';
import { ExtractedTaskList } from '@/features/extraction';
import { TaskBoardView } from './TaskBoardView';

function task(id: number, title: string, status: TaskStatus, projectId = 1, userId = 7) {
  return {
    id,
    title,
    status,
    project_id: projectId,
    user_id: userId,
    description: 'Deliver the assigned work.',
    personal: false,
    assigned_time: '2026-11-19T08:00:00',
    due_date: '2026-11-21T17:00:00+07:00' as string | null,
    sprint_id: 11 as number | null,
    purpose_id: 21 as number | null,
    parent_task_id: null as number | null,
    attachments: [] as string[],
    review: null as string | null,
  };
}

/** What a presigned Backblaze URL looks like, so attachment rows render as they really do. */
const B2_HOST = 'https://s3.us-west-000.backblazeb2.com/uniflow';
const B2_QUERY = '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=sig';

/**
 * The extraction candidate's deadline: still in time, whenever the suite runs. A candidate
 * whose deadline has passed cannot be confirmed, so a fixed date here would turn the
 * promotion test red once the calendar passed it.
 */
export const CANDIDATE_DUE_DATE = `${addDays(today(), 14)}T17:00:00+07:00`;

export function renderBoard(
  options: {
    role?: 'manager' | 'member';
    scope?: number | 'ALL';
    path?: string;
    feedback?: TaskFeedback[];
    showNotifications?: boolean;
    wrappedNotifications?: boolean;
    /** Extra rows served by GET /{user}/notifications, e.g. inactivity reminders. */
    extraNotifications?: Array<Record<string, unknown>>;
    showExtraction?: boolean;
    legacyTaskApi?: boolean;
    memberId?: number;
    managerId?: number;
    extraTasks?: ReturnType<typeof task>[];
    sprints?: Array<{ id: number; name: string; project_id?: number }>;
    purposes?: Array<{ id: number; description: string }>;
    candidateAttachments?: string[];
    /** The extraction candidate's deadline; defaults to one still in time. */
    candidateDueDate?: string | null;
  } = {},
) {
  const {
    role = 'manager',
    scope = 1,
    path = '/tasks',
    feedback = [],
    showNotifications = false,
    wrappedNotifications = false,
    extraNotifications = [],
    showExtraction = false,
    legacyTaskApi = false,
    memberId = 7,
    managerId = role === 'manager' ? memberId : undefined,
    extraTasks = [],
    sprints = [{ id: 11, name: 'Sprint 1' }],
    purposes = [{ id: 21, description: 'Backend' }],
    candidateAttachments = ['https://example.com/release'],
    candidateDueDate = CANDIDATE_DUE_DATE,
  } = options;
  useSessionStore.getState().setSession({
    role,
    token: 'board-test-session',
    member: {
      id: memberId,
      name: 'Alex',
      fullName: 'Alex Nguyen',
      initials: 'AN',
      avatarColor: '',
    },
  });
  useProjectScopeStore.getState().setScope(scope);
  const rows = [
    task(1, 'Awaiting acceptance', 'pending-accept', 2),
    task(2, 'Build project board', 'to-do'),
    task(3, 'Connect APIs', 'on-going'),
    task(4, 'Review prototype', 'in-review', 1, 8),
    task(5, 'Set up repository', 'done'),
    { ...task(6, 'Private in second project', 'to-do', 2, 8), personal: true },
    {
      ...task(7, 'Uncategorized task', 'to-do'),
      purpose_id: null,
      sprint_id: null,
      due_date: null,
    },
    task(8, 'Peer task in second project', 'in-review', 2, 8),
    task(9, 'My review in second project', 'in-review', 2),
    task(11, 'Device rollout', 'pending-accept', 1, 8),
    ...extraTasks,
  ];
  const candidate = {
    ...task(15, 'Prepare release notes', 'pending-accept', 1),
    due_date: candidateDueDate,
    parent_ref: null,
  };
  candidate.attachments = candidateAttachments;
  let promoted = false;
  let discarded = false;
  const feedbackRows = feedback.map((entry) => ({ ...entry }));
  // Resource rows carry the id that removing a link needs; the task's attachments stay in step.
  const resourceRows = rows.flatMap((row) =>
    row.attachments.map((link, index) => ({
      id: 400 + row.id * 10 + index,
      task_id: row.id,
      link,
    })),
  );
  const response = (data: unknown) => Promise.resolve({ data });
  const serializeFeedback = (entry: TaskFeedback) => ({
    id: entry.id,
    task_id: entry.taskId,
    project_id: entry.projectId,
    requester_id: entry.fromId,
    reason: entry.reason,
    member_feedback: entry.message,
    requested_due_date: entry.proposedDueDate,
    manager_response: entry.reply,
    status: entry.status,
  });
  const get = vi.spyOn(axios, 'get').mockImplementation((url: string) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (path === `/api/${memberId}/projects`)
      return response([
        { id: 1, name: 'First Project', platform: 'Discord' },
        { id: 2, name: 'Second Project', platform: 'Telegram' },
      ]);
    if (path === '/api/7/projects/1/extracted-tasks') {
      return response(promoted || discarded ? [] : [{ ...candidate, project_id: undefined }]);
    }
    if (path.endsWith('/member-ids')) return response([7, 8]);
    const rolePath = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/role$/);
    if (rolePath) {
      return response(
        rolePath[2] === '1' && Number(rolePath[1]) === managerId ? 'manager' : 'member',
      );
    }
    if (path.endsWith('/members'))
      return response([
        { user_id: 7, username: 'Alex', fullname: 'Alex Nguyen' },
        { user_id: 8, username: 'Robin', fullname: 'Robin Tran' },
      ]);
    if (path.endsWith('/purposes')) return response(purposes);
    const projectSprints = path.match(/\/projects\/(\d+)\/sprints$/);
    if (projectSprints) {
      return response(
        sprints.filter(
          (sprint) =>
            sprint.project_id === undefined || sprint.project_id === Number(projectSprints[1]),
        ),
      );
    }
    if (path === '/api/7/notifications') {
      const notifications: Array<Record<string, unknown>> = feedbackRows
        .filter((entry) => entry.projectId === 1 && role === 'manager')
        .map((entry) => ({
          id: entry.id + 100,
          user_id: 7,
          project_id: entry.projectId,
          task_id: entry.taskId,
          created_at: '2026-11-20T14:30:00Z',
          unread: true,
          task_title: rows.find((row) => row.id === entry.taskId)?.title,
          due_date: null,
          kind: 'feedback',
          event: 'feedback_received',
          actor_id: entry.fromId,
          note: entry.message,
          feedback_id: entry.id,
          feedback_reason: entry.reason,
        }));
      notifications.push(...extraNotifications);
      return response(wrappedNotifications ? { success: true, notifications } : notifications);
    }
    // The server serves every feedback the person can see; the client filters by task.
    if (path === `/api/${memberId}/feedbacks`) {
      return response(feedbackRows.map(serializeFeedback));
    }
    const taskPath = path.match(/^\/api\/\d+\/projects\/(\d+)\/tasks(?:\/(\d+))?$/);
    if (taskPath) {
      const tasks = rows.filter((row) => row.project_id === Number(taskPath[1]));
      return response(taskPath[2] ? tasks.find((row) => row.id === Number(taskPath[2])) : tasks);
    }
    const resourceList = path.match(/^\/api\/\d+\/projects\/\d+\/tasks\/(\d+)\/resources$/);
    if (resourceList) {
      const taskId = Number(resourceList[1]);
      return response(resourceRows.filter((row) => row.task_id === taskId));
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  const post = vi.spyOn(axios, 'post').mockImplementation((url, data) => {
    const body = data as
      | {
          title?: string;
          description?: string;
          user_id?: number;
          personal?: boolean;
          is_rework?: boolean;
          parent_task_id?: number | null;
          resources?: string[];
          reason?: TaskFeedback['reason'];
          member_feedback?: string;
          requested_due_date?: string;
          task?: {
            status: TaskStatus;
            review?: string | null;
            title?: string;
            description?: string;
            due_date?: string | null;
            user_id?: number;
            sprint_id?: number | null;
            purpose_id?: number | null;
          };
          feedback?: {
            id: number;
            manager_response: string | null;
            status: TaskFeedback['status'];
          };
        }
      | undefined;
    const path = new URL(url, 'http://localhost').pathname;
    const edit = path.match(/^\/api\/7\/projects\/(\d+)\/tasks\/(\d+)$/);
    if (legacyTaskApi && edit && body?.task) {
      const row = rows.find(
        ({ id, project_id }) => id === Number(edit[2]) && project_id === Number(edit[1]),
      );
      if (row) {
        row.status = body.task.status;
        if (body.task.review !== undefined) row.review = body.task.review;
      }
      return response({ success: Boolean(row) });
    }
    if (path.endsWith('/extracted-tasks/15/promote')) {
      if (!promoted) {
        const fresh = { ...candidate, id: 16 };
        rows.push(fresh);
        // A promoted task's links have to exist for the resources endpoint too, not only in
        // its attachments: the two are one list on the server, and an edit view reads the
        // endpoint because that is the only place the id for removing a link comes from.
        resourceRows.push(
          ...fresh.attachments.map((link, index) => ({
            id: 400 + fresh.id * 10 + index,
            task_id: fresh.id,
            link,
          })),
        );
      }
      promoted = true;
      return response(legacyTaskApi ? { success: true } : { success: true, task_id: 16 });
    }
    if (path.endsWith('/extracted-tasks/15')) {
      // A candidate's edit carries files when any were attached, so it arrives as a
      // multipart form with the candidate itself as a JSON part — the same shape manual
      // task creation uses. The server uploads each file, stores its Backblaze object key
      // and hands back a presigned URL on the next read; the mock reproduces both halves,
      // because the clean filename the dialog shows is derived from that URL.
      if (data instanceof FormData) {
        const parsed = JSON.parse(String(data.get('task'))) as Record<string, unknown>;
        const uploaded = data.getAll('files').filter((item): item is File => item instanceof File);
        Object.assign(candidate, parsed, {
          attachments: [
            ...((parsed.attachments as string[] | undefined) ?? []),
            ...uploaded.map(
              (file) => `${B2_HOST}/tasks/${'a1b2c3d4'.repeat(4)}_${file.name}${B2_QUERY}`,
            ),
          ],
        });
        return response({ success: true });
      }
      Object.assign(candidate, body);
      return response({ success: true });
    }
    const accept = path.match(/\/tasks\/(\d+)\/accept$/);
    if (accept) {
      const task = rows.find(({ id }) => id === Number(accept[1]))!;
      task.status = 'to-do';
      return response(task);
    }
    const feedbackMatch = path.match(/\/projects\/(\d+)\/tasks\/(\d+)\/feedbacks$/);
    if (feedbackMatch && body?.reason && body.member_feedback) {
      const row = rows.find(({ id }) => id === Number(feedbackMatch[2]))!;
      const item: TaskFeedback = {
        id: 20 + feedbackRows.length,
        taskId: row.id,
        projectId: row.project_id,
        fromId: memberId,
        reason: body.reason,
        message: body.member_feedback,
        proposedDueDate: body.requested_due_date ?? null,
        status: 'open',
        reply: null,
      };
      feedbackRows.push(item);
      return response({ success: true, message: 'Assignment feedback created successfully.' });
    }

    // A manager answers: reply and reject go to the feedback, resending also saves the task.
    const replyMatch = path.match(/\/projects\/(\d+)\/feedbacks\/(\d+)\/reply$/);
    if (replyMatch) {
      const item = feedbackRows.find(({ id }) => id === Number(replyMatch[2]))!;
      const answer = body as unknown as {
        manager_feedback: string;
        status: TaskFeedback['status'];
      };
      item.reply = answer.manager_feedback || null;
      item.status = answer.status;
      return response({ success: true, message: 'Replied to assignment feedback.' });
    }
    const resendMatch = path.match(/^\/api\/\d+\/projects\/(\d+)\/tasks\/(\d+)$/);
    if (resendMatch && body?.feedback) {
      const item = feedbackRows.find(({ id }) => id === body.feedback!.id)!;
      item.reply = body.feedback.manager_response ?? null;
      item.status = body.feedback.status;
      const row = rows.find(({ id }) => id === Number(resendMatch[2]))!;
      const wasPending = row.status === 'pending-accept';
      Object.assign(row, {
        title: body.task?.title ?? row.title,
        description: body.task?.description ?? row.description,
        due_date: body.task?.due_date ?? row.due_date,
        user_id: body.task?.user_id ?? row.user_id,
        sprint_id: body.task?.sprint_id ?? row.sprint_id,
        purpose_id: body.task?.purpose_id ?? row.purpose_id,
        status: body.task?.status ?? row.status,
      });
      // trg_UniFlow_Notifications_And_Workflows section 5 clears a task's feedback once it is
      // accepted, which is what leaving pending-accept means.
      if (wasPending && row.status === 'to-do') {
        for (let index = feedbackRows.length - 1; index >= 0; index -= 1) {
          if (feedbackRows[index].taskId === row.id) feedbackRows.splice(index, 1);
        }
      }
      return response({ success: true, message: 'Task edited successfully.' });
    }
    const addResource = path.match(/^\/api\/\d+\/projects\/\d+\/tasks\/(\d+)\/resources$/);
    if (addResource) {
      const taskId = Number(addResource[1]);
      const row = rows.find(({ id }) => id === taskId)!;
      // The same route takes a pasted link as JSON and uploaded files as a multipart form,
      // because the browser cannot know the object key a file is stored under. The mock
      // reproduces both halves of an upload: the key is stored, and a read hands back a
      // presigned URL, which is what the clean filename on screen is derived from.
      if (data instanceof FormData) {
        const created = data
          .getAll('files')
          .filter((item): item is File => item instanceof File)
          .map((file, index) => ({
            id: 500 + resourceRows.length + index,
            task_id: taskId,
            link: `${B2_HOST}/tasks/${'a1b2c3d4'.repeat(4)}_${file.name}${B2_QUERY}`,
          }));
        resourceRows.push(...created);
        row.attachments = [...row.attachments, ...created.map(({ link }) => link)];
        return Promise.resolve({ status: 201, data: created });
      }
      const link = (data as { link: string }).link;
      const fresh = { id: 500 + resourceRows.length, task_id: taskId, link };
      resourceRows.push(fresh);
      row.attachments = [...row.attachments, fresh.link];
      return Promise.resolve({ status: 201, data: fresh });
    }
    if (path.endsWith('/notifications/mark-all-read')) return response({ success: true });
    if (/^\/api\/(?:\d+\/)?projects\/1\/tasks$/.test(path)) {
      const payload =
        data instanceof FormData
          ? (JSON.parse(String(data.get('task'))) as typeof body)
          : body;
      // The server stores the title it was sent, and only falls back to the description.
      const title = payload?.title || (payload?.description?.split('\n\n')[0] ?? '');
      const fresh = task(10, title, 'to-do', 1, payload?.user_id);
      fresh.parent_task_id = payload?.parent_task_id ?? null;
      fresh.attachments = payload?.resources ?? [];
      rows.push(fresh);
      return Promise.resolve({ status: 201, data: fresh });
    }
    return Promise.reject(new Error(`Unexpected POST ${url}`));
  });
  const patch = vi.spyOn(axios, 'patch').mockImplementation((url, data) => {
    const path = new URL(url, 'http://localhost').pathname;
    const status = path.match(/\/tasks\/(\d+)\/status$/);
    if (status) {
      const row = rows.find(({ id }) => id === Number(status[1]))!;
      const payload = data as { status: TaskStatus; review?: string };
      row.status = payload.status;
      if (payload.review !== undefined) row.review = payload.review;
      return response(row);
    }
    const metadata = path.match(/^\/api\/(?:\d+\/projects\/\d+\/)?tasks\/(\d+)$/);
    if (metadata) {
      const row = rows.find(({ id }) => id === Number(metadata[1]))!;
      // The server refuses the edit once the task is under review or signed off.
      if (row.status === 'in-review' || row.status === 'done') {
        return Promise.reject(
          new AxiosError('Conflict', '409', undefined, null, {
            status: 409,
            data: { detail: 'A task in review or done can no longer be edited.' },
          } as never),
        );
      }
      Object.assign(row, data as Record<string, unknown>);
      return response(row);
    }
    return Promise.reject(new Error(`Unexpected PATCH ${url}`));
  });
  const del = vi.spyOn(axios, 'delete').mockImplementation((url) => {
    const path = new URL(url, 'http://localhost').pathname;
    const taskMatch = path.match(/^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)$/);
    if (taskMatch) {
      const userId = Number(taskMatch[1]);
      const projectId = Number(taskMatch[2]);
      const id = Number(taskMatch[3]);
      const index = rows.findIndex(
        (row) =>
          row.id === id &&
          row.project_id === projectId &&
          (!row.personal || row.user_id === userId),
      );
      if (index === -1) return Promise.reject(new Error(`Task ${id} not found or inaccessible`));
      rows.splice(index, 1);
      return Promise.resolve({ status: 204, data: undefined });
    }
    const dropResource = path.match(/^\/api\/\d+\/projects\/\d+\/tasks\/(\d+)\/resources\/(\d+)$/);
    if (dropResource) {
      const taskId = Number(dropResource[1]);
      const index = resourceRows.findIndex(
        (row) => row.id === Number(dropResource[2]) && row.task_id === taskId,
      );
      if (index === -1) return Promise.reject(new Error('Resource not found for this task'));
      const [gone] = resourceRows.splice(index, 1);
      const row = rows.find(({ id }) => id === taskId)!;
      row.attachments = row.attachments.filter((link) => link !== gone.link);
      return Promise.resolve({ status: 204, data: undefined });
    }
    if (path.match(/^\/api\/\d+\/projects\/\d+\/extracted-tasks\/15$/)) {
      discarded = true;
      return Promise.resolve({ status: 200, data: { success: true } });
    }
    return Promise.reject(new Error(`Unexpected DELETE ${url}`));
  });
  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          {showNotifications || showExtraction ? (
            <Routes>
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route
                path="/extraction"
                element={
                  <>
                    <ExtractedTaskList />
                    <Link to="/tasks">Open task board</Link>
                  </>
                }
              />
              <Route path="/tasks" element={<TaskBoardView />} />
            </Routes>
          ) : (
            <TaskBoardView />
          )}
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, rows, get, post, patch, del };
}

import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { ToastProvider } from '@/app/providers/ToastProvider';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { useSessionStore } from '@/stores/sessionStore';
import type { TaskStatus } from '@/types';
import { DashboardCalendar } from './DashboardCalendar';

const MEMBER_ID = 7;

/**
 * A task row as the API serves it: `due_date` carries a time and an offset, which is exactly what
 * the calendar has to survive.
 */
export function row(
  id: number,
  title: string,
  dueDate: string | null,
  options: { status?: TaskStatus; projectId?: number; userId?: number; personal?: boolean } = {},
) {
  const { status = 'to-do', projectId = 1, userId = MEMBER_ID, personal = false } = options;
  return {
    id,
    title,
    status,
    project_id: projectId,
    user_id: userId,
    description: 'Deliver the assigned work.',
    personal,
    assigned_time: '2026-11-02T08:00:00',
    due_date: dueDate,
    sprint_id: null as number | null,
    purpose_id: null as number | null,
    parent_task_id: null as number | null,
    attachments: [] as string[],
    review: null as string | null,
  };
}

/** Renders the dashboard calendar against mocked project, role and task endpoints. */
export function renderCalendar(
  options: {
    role?: 'manager' | 'member';
    scope?: number | 'ALL';
    rows?: ReturnType<typeof row>[];
  } = {},
) {
  const { role = 'manager', scope = 1, rows = [] } = options;
  vi.stubEnv('VITE_TASK_BOARD_API', 'contract');
  useSessionStore.getState().setSession({
    role,
    token: 'calendar-test-session',
    member: {
      id: MEMBER_ID,
      name: 'Alex',
      fullName: 'Alex Nguyen',
      initials: 'AN',
      avatarColor: '',
    },
  });
  useProjectScopeStore.getState().setScope(scope);

  const response = (data: unknown) => Promise.resolve({ data });
  const get = vi.spyOn(axios, 'get').mockImplementation((url: string) => {
    const path = new URL(url).pathname;
    if (path === `/api/${MEMBER_ID}/projects`)
      return response([
        { id: 1, name: 'First Project', short_name: 'ONE', platform: 'Discord' },
        { id: 2, name: 'Second Project', short_name: 'TWO', platform: 'Telegram' },
      ]);
    if (path.endsWith('/role')) return response(role);
    if (path.endsWith('/members'))
      return response([
        { user_id: 7, username: 'Alex', fullname: 'Alex Nguyen' },
        { user_id: 8, username: 'Robin', fullname: 'Robin Tran' },
      ]);
    const tasks = path.match(/^\/api\/projects\/(\d+)\/tasks$/);
    if (tasks) return response(rows.filter((item) => item.project_id === Number(tasks[1])));
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });

  const view = render(
    <QueryClientProvider client={createQueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <DashboardCalendar />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...view, get };
}

import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { Purpose } from '@/types';
import type {
  PurposeProposal,
  PurposeProposalDraft,
  SprintProposal,
  SprintProposalDraft,
  TaskResponse,
} from '@/services/api/dto/task.dto';

export const PROTOTYPE_MANAGER = {
  id: 7,
  name: 'manager_dev',
  fullName: 'Nguyen Minh Tam',
  initials: 'MT',
  avatarColor: '#4361ee',
};

export const PROTOTYPE_MEMBER = {
  id: 8,
  name: 'member_dev',
  fullName: 'Doan Tuan Anh',
  initials: 'TA',
  avatarColor: '#0e6655',
};

function isoDateOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

interface PrototypeState {
  nextId: number;
  projects: Array<{ id: number; name: string; platform: string }>;
  members: Array<{ user_id: number; username: string; fullname: string }>;
  sprints: Array<{
    id: number;
    project_id: number;
    name: string;
    description: string;
    start_date: string;
    end_date: string;
  }>;
  purposes: Array<Purpose & { project_id: number }>;
  tasks: TaskResponse[];
  sprintProposals: Record<string, SprintProposal>;
  purposeProposals: Record<string, PurposeProposal>;
}

function createInitialState(): PrototypeState {
  const today = isoDateOffset(0);
  const nextWeek = isoDateOffset(7);
  const twoWeeks = isoDateOffset(14);
  return {
    nextId: 200,
    projects: [
      { id: 1, name: 'UniFlow Release', platform: 'Discord' },
      { id: 2, name: 'Mobile Prototype', platform: 'Telegram' },
      { id: 3, name: 'Design Review', platform: 'Discord' },
    ],
    members: [
      { user_id: 7, username: 'minhtam', fullname: 'Nguyen Minh Tam' },
      { user_id: 8, username: 'tuananh', fullname: 'Doan Tuan Anh' },
      { user_id: 9, username: 'hungphat', fullname: 'Hoang Duc Hung Phat' },
      { user_id: 10, username: 'chanhchuong', fullname: 'Nguyen Chanh Chuong' },
    ],
    sprints: [
      {
        id: 11,
        project_id: 1,
        name: 'Sprint 1 · Core Board',
        description: 'Kanban board, filters, and task creation flow.',
        start_date: isoDateOffset(-5),
        end_date: isoDateOffset(2),
      },
      {
        id: 12,
        project_id: 1,
        name: 'Sprint 2 · AI & QA',
        description: 'AI summary, extraction, and end-to-end verification.',
        start_date: isoDateOffset(3),
        end_date: isoDateOffset(10),
      },
      {
        id: 13,
        project_id: 2,
        name: 'Sprint 1 · Mobile Shell',
        description: 'Responsive navigation and offline prototype.',
        start_date: today,
        end_date: nextWeek,
      },
    ],
    purposes: [
      { id: 21, project_id: 1, description: 'UI/UX & Frontend' },
      { id: 22, project_id: 1, description: 'AI & LLM Pipeline' },
      { id: 23, project_id: 1, description: 'QA & Verification' },
      { id: 24, project_id: 2, description: 'Mobile Layout' },
    ],
    tasks: [
      {
        id: 101,
        project_id: 1,
        title: 'Finalize Clay Select dropdowns',
        description: 'Unify task creation and board filter dropdowns.',
        status: 'done',
        user_id: 7,
        personal: false,
        assigned_time: `${isoDateOffset(-4)}T09:00:00Z`,
        due_date: `${today}T17:00:00+07:00`,
        sprint_id: 11,
        purpose_id: 21,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 102,
        project_id: 1,
        title: 'Review AI prompt benchmarks',
        description: 'Compare extraction precision across sprint threads.',
        status: 'in-review',
        user_id: 8,
        personal: false,
        assigned_time: `${isoDateOffset(-3)}T10:00:00Z`,
        due_date: `${isoDateOffset(1)}T17:00:00+07:00`,
        sprint_id: 11,
        purpose_id: 22,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 103,
        project_id: 1,
        title: 'Implement sprint assignment API',
        description: 'Wire POST /projects/{id}/sprint-assignments on backend.',
        status: 'on-going',
        user_id: 9,
        personal: false,
        assigned_time: `${isoDateOffset(-2)}T08:30:00Z`,
        due_date: `${isoDateOffset(4)}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: null,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 104,
        project_id: 1,
        title: 'Write regression tests for Organize tasks',
        description: 'Cover manual and AI-suggested sprint & purpose flows.',
        status: 'to-do',
        user_id: 8,
        personal: false,
        assigned_time: `${isoDateOffset(-1)}T11:00:00Z`,
        due_date: `${isoDateOffset(5)}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: null,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 105,
        project_id: 1,
        title: 'Prepare release checklist & demo script',
        description: 'Coordinate stakeholder walkthrough for Sprint 2.',
        status: 'to-do',
        user_id: 10,
        personal: false,
        assigned_time: `${today}T08:00:00Z`,
        due_date: `${nextWeek}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: null,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 106,
        project_id: 1,
        title: 'Audit mobile modal spacing at 375px',
        description: 'Verify touch targets and scroll behavior in dialogs.',
        status: 'pending-accept',
        user_id: 7,
        personal: false,
        assigned_time: `${today}T09:15:00Z`,
        due_date: `${twoWeeks}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: 21,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 107,
        project_id: 2,
        title: 'Polish bottom sheet drawer gestures',
        description: 'Smooth swipe-to-dismiss on mobile viewports.',
        status: 'to-do',
        user_id: 9,
        personal: false,
        assigned_time: `${today}T10:00:00Z`,
        due_date: `${nextWeek}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: null,
        parent_task_id: null,
        attachments: [],
      },
      {
        id: 108,
        project_id: 3,
        title: 'Collect typography feedback',
        description: 'Review contrast ratios across light cards.',
        status: 'to-do',
        user_id: 7,
        personal: false,
        assigned_time: `${today}T10:30:00Z`,
        due_date: `${nextWeek}T17:00:00+07:00`,
        sprint_id: null,
        purpose_id: null,
        parent_task_id: null,
        attachments: [],
      },
    ],
    sprintProposals: {},
    purposeProposals: {},
  };
}

function parseJsonBody(data: unknown): Record<string, unknown> {
  if (!data) return {};
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof FormData !== 'undefined' && data instanceof FormData) {
    const record: Record<string, unknown> = {};
    data.forEach((value, key) => {
      if (key === 'resources') {
        const list = (record.resources as string[] | undefined) ?? [];
        list.push(String(value));
        record.resources = list;
      } else if (!(value instanceof File)) {
        record[key] = value;
      }
    });
    return record;
  }
  return data as Record<string, unknown>;
}

function buildSprintProposal(state: PrototypeState, projectId: number): SprintProposal {
  const existing = state.sprints.filter((s) => s.project_id === projectId);
  const unsprinted = state.tasks.filter(
    (t) => t.project_id === projectId && !t.personal && t.sprint_id == null,
  );
  const firstExisting = existing[0];
  const newKey = 'new-sprint-1';
  const sprints: SprintProposal['sprints'] = [
    ...(firstExisting
      ? [
          {
            sprint_key: `sprint-${firstExisting.id}`,
            sprint_id: firstExisting.id,
            name: firstExisting.name,
            description: firstExisting.description ?? '',
            start_date: firstExisting.start_date.slice(0, 10),
            end_date: firstExisting.end_date.slice(0, 10),
          },
        ]
      : []),
    {
      sprint_key: newKey,
      sprint_id: null,
      name: `Sprint ${existing.length + 1} · Follow-up`,
      description: 'Auto-grouped upcoming deliverables from backlog.',
      start_date: isoDateOffset(7),
      end_date: isoDateOffset(14),
    },
  ];
  const assignments = unsprinted.map((task, idx) => ({
    task_id: task.id,
    sprint_key: idx === 0 && firstExisting ? `sprint-${firstExisting.id}` : newKey,
    reason:
      idx === 0 && firstExisting
        ? `Fits ${firstExisting.name} timeline and active scope.`
        : 'Scheduled into the next sprint window based on due date.',
  }));
  const proposal_id = `proto-sprint-${++state.nextId}`;
  const proposal: SprintProposal = { proposal_id, sprints, assignments };
  state.sprintProposals[proposal_id] = proposal;
  return proposal;
}

function buildPurposeProposal(state: PrototypeState, projectId: number): PurposeProposal {
  const existing = state.purposes.filter((p) => p.project_id === projectId);
  const unpurposed = state.tasks.filter(
    (t) => t.project_id === projectId && !t.personal && t.purpose_id == null,
  );
  const newKey = 'new-purpose-1';
  const purposes: PurposeProposal['purposes'] = [
    ...existing.slice(0, 2).map((p) => ({
      purpose_key: `purpose-${p.id}`,
      purpose_id: p.id,
      description: p.description,
    })),
    {
      purpose_key: newKey,
      purpose_id: null,
      description: 'Release & Documentation',
    },
  ];
  const assignments = unpurposed.map((task, idx) => {
    const target = purposes[idx % purposes.length];
    return {
      task_id: task.id,
      purpose_key: target.purpose_key,
      reason: `Matches "${target.description}" workstream.`,
    };
  });
  const proposal_id = `proto-purpose-${++state.nextId}`;
  const proposal: PurposeProposal = { proposal_id, purposes, assignments };
  state.purposeProposals[proposal_id] = proposal;
  return proposal;
}

export function installPrototypeMockAdapter() {
  const state = createInitialState();

  const resolveRequest = (config: InternalAxiosRequestConfig): { status: number; data: unknown } | null => {
    const method = (config.method ?? 'get').toUpperCase();
    const rawUrl = config.url ?? '';
    let pathname = rawUrl;
    try {
      pathname = new URL(rawUrl, 'http://localhost').pathname;
    } catch {
      pathname = rawUrl.split('?')[0];
    }

    if (method === 'GET' && /^\/api\/\d+\/projects$/.test(pathname)) {
      return { status: 200, data: state.projects };
    }
    const roleMatch = pathname.match(/^\/api\/(\d+)\/projects\/(\d+)\/role$/);
    if (method === 'GET' && roleMatch) {
      const uid = Number(roleMatch[1]);
      const pid = Number(roleMatch[2]);
      if (uid === PROTOTYPE_MEMBER.id) return { status: 200, data: 'member' };
      return { status: 200, data: pid === 3 ? 'member' : 'manager' };
    }
    if (method === 'GET' && /^\/api\/\d+\/projects\/[^/]+\/members$/.test(pathname)) {
      return { status: 200, data: state.members };
    }
    if (method === 'GET' && /^\/api\/\d+\/projects\/[^/]+\/member-ids$/.test(pathname)) {
      return { status: 200, data: state.members.map((m) => m.user_id) };
    }
    const sprintsGet = pathname.match(/^\/api\/\d+\/projects\/(\d+)\/sprints$/);
    if (method === 'GET' && sprintsGet) {
      const pid = Number(sprintsGet[1]);
      return { status: 200, data: state.sprints.filter((s) => s.project_id === pid) };
    }
    const purposesGet = pathname.match(/^\/api\/\d+\/projects\/(\d+)\/purposes$/);
    if (method === 'GET' && purposesGet) {
      const pid = Number(purposesGet[1]);
      return { status: 200, data: state.purposes.filter((p) => p.project_id === pid) };
    }
    const tasksGet = pathname.match(/^\/api\/\d+\/projects\/([^/]+)\/tasks$/);
    if (method === 'GET' && tasksGet) {
      const pid = Number(tasksGet[1]);
      return {
        status: 200,
        data: Number.isFinite(pid) ? state.tasks.filter((t) => t.project_id === pid) : state.tasks,
      };
    }
    if (method === 'GET' && /^\/api\/\d+\/projects\/[^/]+\/extracted-tasks$/.test(pathname)) {
      return { status: 200, data: [] };
    }
    if (method === 'GET' && /^\/api\/\d+\/(notifications|feedbacks)$/.test(pathname)) {
      return { status: 200, data: [] };
    }
    if (method === 'GET' && /^\/api\/\d+\/reminders$/.test(pathname)) {
      return { status: 200, data: { reminders: [] } };
    }

    const createSprintMatch = pathname.match(/^\/api\/projects\/(\d+)\/sprints$/);
    if (method === 'POST' && createSprintMatch) {
      const pid = Number(createSprintMatch[1]);
      const body = parseJsonBody(config.data);
      const id = ++state.nextId;
      state.sprints.push({
        id,
        project_id: pid,
        name: String(body.name ?? `Sprint ${id}`),
        description: String(body.description ?? ''),
        start_date: String(body.start_date ?? isoDateOffset(0)),
        end_date: String(body.end_date ?? isoDateOffset(7)),
      });
      return { status: 201, data: { id, project_id: pid } };
    }

    const createPurposeMatch = pathname.match(/^\/api\/projects\/(\d+)\/purposes$/);
    if (method === 'POST' && createPurposeMatch) {
      const pid = Number(createPurposeMatch[1]);
      const body = parseJsonBody(config.data);
      const id = ++state.nextId;
      state.purposes.push({
        id,
        project_id: pid,
        description: String(body.description ?? `Purpose ${id}`),
      });
      return { status: 201, data: { id, project_id: pid } };
    }

    const createTaskMatch = pathname.match(/^\/api\/projects\/(\d+)\/tasks$/);
    if (method === 'POST' && createTaskMatch) {
      const pid = Number(createTaskMatch[1]);
      const body = parseJsonBody(config.data);
      const id = ++state.nextId;
      const personal = body.personal === true || body.personal === 'true';
      const isRework = body.is_rework === true || body.is_rework === 'true';
      const created: TaskResponse = {
        id,
        project_id: pid,
        title: String(body.title ?? 'New task'),
        description: String(body.description ?? ''),
        status: personal || isRework ? 'to-do' : 'pending-accept',
        user_id: Number(body.user_id ?? PROTOTYPE_MANAGER.id),
        personal,
        assigned_time: new Date().toISOString(),
        due_date: body.due_date ? String(body.due_date) : null,
        sprint_id: body.sprint_id ? Number(body.sprint_id) : null,
        purpose_id: body.purpose_id ? Number(body.purpose_id) : null,
        parent_task_id: body.parent_task_id ? Number(body.parent_task_id) : null,
        attachments: Array.isArray(body.resources) ? body.resources.map(String) : [],
      };
      state.tasks.unshift(created);
      return { status: 201, data: created };
    }

    const sprintAssignMatch = pathname.match(/^\/api\/projects\/(\d+)\/sprint-assignments$/);
    if (method === 'POST' && sprintAssignMatch) {
      const pid = Number(sprintAssignMatch[1]);
      const body = parseJsonBody(config.data);
      const sprintId = Number(body.sprint_id);
      const taskIds = new Set((body.task_ids as number[]) ?? []);
      for (const t of state.tasks) {
        if (t.project_id === pid && taskIds.has(t.id)) t.sprint_id = sprintId;
      }
      return { status: 204, data: undefined };
    }

    const purposeAssignMatch = pathname.match(/^\/api\/projects\/(\d+)\/purpose-assignments$/);
    if (method === 'POST' && purposeAssignMatch) {
      const pid = Number(purposeAssignMatch[1]);
      const body = parseJsonBody(config.data);
      const purposeId = Number(body.purpose_id);
      const taskIds = new Set((body.task_ids as number[]) ?? []);
      for (const t of state.tasks) {
        if (t.project_id === pid && taskIds.has(t.id)) t.purpose_id = purposeId;
      }
      return { status: 204, data: undefined };
    }

    const sprintPropMatch = pathname.match(/^\/api\/projects\/(\d+)\/sprint-proposals$/);
    if (method === 'POST' && sprintPropMatch) {
      return { status: 200, data: buildSprintProposal(state, Number(sprintPropMatch[1])) };
    }

    const sprintApplyMatch = pathname.match(
      /^\/api\/projects\/(\d+)\/sprint-proposals\/[^/]+\/apply$/,
    );
    if (method === 'POST' && sprintApplyMatch) {
      const pid = Number(sprintApplyMatch[1]);
      const draft = parseJsonBody(config.data) as unknown as SprintProposalDraft;
      const keyToId = new Map<string, number>();
      for (const s of draft.sprints ?? []) {
        if (s.sprint_id != null) {
          keyToId.set(s.sprint_key, s.sprint_id);
        } else {
          const id = ++state.nextId;
          state.sprints.push({
            id,
            project_id: pid,
            name: s.name,
            description: s.description ?? '',
            start_date: s.start_date,
            end_date: s.end_date,
          });
          keyToId.set(s.sprint_key, id);
        }
      }
      for (const a of draft.assignments ?? []) {
        if (!a.sprint_key) continue;
        const sid = keyToId.get(a.sprint_key);
        const task = state.tasks.find((t) => t.id === a.task_id && t.project_id === pid);
        if (task && sid) task.sprint_id = sid;
      }
      return { status: 204, data: undefined };
    }

    const purposePropMatch = pathname.match(/^\/api\/projects\/(\d+)\/purpose-proposals$/);
    if (method === 'POST' && purposePropMatch) {
      return { status: 200, data: buildPurposeProposal(state, Number(purposePropMatch[1])) };
    }

    const purposeApplyMatch = pathname.match(
      /^\/api\/projects\/(\d+)\/purpose-proposals\/[^/]+\/apply$/,
    );
    if (method === 'POST' && purposeApplyMatch) {
      const pid = Number(purposeApplyMatch[1]);
      const draft = parseJsonBody(config.data) as unknown as PurposeProposalDraft;
      const keyToId = new Map<string, number>();
      for (const p of draft.purposes ?? []) {
        if (p.purpose_id != null) {
          keyToId.set(p.purpose_key, p.purpose_id);
        } else {
          const id = ++state.nextId;
          state.purposes.push({ id, project_id: pid, description: p.description });
          keyToId.set(p.purpose_key, id);
        }
      }
      for (const a of draft.assignments ?? []) {
        if (!a.purpose_key) continue;
        const purpId = keyToId.get(a.purpose_key);
        const task = state.tasks.find((t) => t.id === a.task_id && t.project_id === pid);
        if (task && purpId) task.purpose_id = purpId;
      }
      return { status: 204, data: undefined };
    }

    const statusMatch = pathname.match(/^\/api\/\d+\/projects\/(\d+)\/tasks\/(\d+)\/status$/);
    if (method === 'PATCH' && statusMatch) {
      const tid = Number(statusMatch[2]);
      const body = parseJsonBody(config.data);
      const task = state.tasks.find((t) => t.id === tid);
      if (task && typeof body.status === 'string') {
        task.status = body.status as TaskResponse['status'];
      }
      return { status: 200, data: task };
    }

    const acceptMatch = pathname.match(/^\/api(?:\/\d+\/projects\/\d+)?\/tasks\/(\d+)\/accept$/);
    if (method === 'POST' && acceptMatch) {
      const tid = Number(acceptMatch[1]);
      const task = state.tasks.find((t) => t.id === tid);
      if (task) task.status = 'to-do';
      return { status: 200, data: task };
    }

    return null;
  };

  axios.defaults.adapter = async (config) => {
    const matched = resolveRequest(config);
    const response = matched
      ? {
          data: matched.data,
          status: matched.status,
          statusText: matched.status === 204 ? 'No Content' : 'OK',
          headers: {},
          config,
        }
      : {
          data: { detail: 'Prototype mock endpoint not found' },
          status: 404,
          statusText: 'Not Found',
          headers: {},
          config,
        };
    const validate = config.validateStatus ?? ((status: number) => status >= 200 && status < 300);
    if (!validate(response.status)) {
      throw new AxiosError(
        `Request failed with status code ${response.status}`,
        AxiosError.ERR_BAD_REQUEST,
        config,
        undefined,
        response,
      );
    }
    return response;
  };

  if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const pathname = url.split('?')[0];
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && pathname.endsWith('/api/auth/login')) {
        const body = parseJsonBody(init?.body);
        const accounts = [PROTOTYPE_MANAGER, PROTOTYPE_MEMBER];
        const matched = accounts.find((acc) => acc.name === body.username);
        if (!matched || body.password !== '123456') {
          return new Response(
            JSON.stringify({ detail: 'Invalid username or password. Use manager_dev or member_dev (123456).' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({ user: matched, token: `proto-token-${matched.id}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input, init);
    };
  }
}

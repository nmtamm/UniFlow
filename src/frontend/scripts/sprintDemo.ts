import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

type Json = Record<string, unknown>;
type SprintDates = { name: string; start_date: string; end_date: string };
type Sprint = SprintDates & { id: number; project_id: number; description: string };
type Task = {
  id: number;
  project_id: number;
  title: string;
  description?: string;
  due_date?: string | null;
  status: string;
  user_id: number;
  sprint_id: number | null;
  purpose_id: number | null;
  parent_task_id?: number | null;
  attachments?: string[];
  personal: boolean;
};

const accounts = [
  { id: 7, name: 'manager_dev', fullName: 'Minh Tâm', initials: 'MT', avatarColor: '#4361ee' },
  { id: 8, name: 'member_dev', fullName: 'Thu Linh', initials: 'TL', avatarColor: '#087e72' },
];
/** Everyone on the demo boards. Only the `accounts` above can sign in. */
const teammates = [
  ...accounts,
  { id: 9, name: 'khang', fullName: 'Minh Khang' },
  { id: 10, name: 'ngoc', fullName: 'Ngọc Linh' },
  { id: 11, name: 'phat', fullName: 'Hoàng Phát' },
];
const projects = [
  { id: 1, name: 'UniFlow Release', platform: 'Discord' },
  { id: 2, name: 'Mobile Prototype', platform: 'Telegram' },
  { id: 3, name: 'Design Review', platform: 'Discord' },
];
const token = (userId: number) => `sprint-demo-user-${userId}`;
const canManage = (userId: number | undefined, projectId: number) =>
  userId === 7 && (projectId === 1 || projectId === 2);
/** Mirrors EDIT_LOCKED_STATUSES in the backend service. */
const EDIT_LOCKED = ['in-review', 'done'];
const nextTaskStatus: Partial<Record<string, string>> = {
  'to-do': 'on-going',
  'on-going': 'in-review',
  'in-review': 'done',
};

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  const body: unknown = text ? JSON.parse(text) : {};
  if (!isObject(body)) throw new Error('Expected a JSON object.');
  return body;
}

function reply(res: ServerResponse, status: number, body?: unknown) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json');
  return res.end(JSON.stringify(body));
}

function problem(res: ServerResponse, status: number, detail: string) {
  return reply(res, status, { detail });
}

function sprintDates(body: Json): SprintDates | undefined {
  const { name, start_date, end_date } = body;
  const isoDate = (date: unknown): date is string =>
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 100 ||
    !isoDate(start_date) ||
    !isoDate(end_date) ||
    end_date < start_date
  )
    return undefined;
  return { name: name.trim(), start_date, end_date };
}

export function sprintDemo(): Plugin {
  const today = new Date().toISOString().slice(0, 10);
  const task = (id: number, project_id: number, title: string): Task => ({
    id,
    project_id,
    title,
    user_id: 8,
    status: 'to-do',
    sprint_id: null,
    purpose_id: null,
    personal: false,
  });
  const tasks: Task[] = [
    // ── Project 1, already organized: gives each sprint a visible load ──
    {
      ...task(101, 1, 'Ship the project landing page'),
      sprint_id: 11,
      purpose_id: 21,
      status: 'done',
      due_date: addDays(today, -6),
      description: 'Confirm release readiness with the launch checklist.',
    },
    {
      ...task(102, 1, 'Set up the CI pipeline'),
      sprint_id: 11,
      purpose_id: 25,
      status: 'done',
      user_id: 9,
      due_date: addDays(today, -4),
    },
    {
      ...task(103, 1, 'Review Task Board API contract'),
      sprint_id: 12,
      purpose_id: 21,
      status: 'on-going',
      user_id: 7,
      due_date: addDays(today, 1),
    },
    {
      ...task(104, 1, 'Verify the mobile layout'),
      sprint_id: 12,
      purpose_id: 24,
      status: 'in-review',
      user_id: 10,
      due_date: addDays(today, 2),
      attachments: ['https://www.figma.com/file/uniflow-mobile-layout'],
    },
    {
      ...task(105, 1, 'Test sprint date validation'),
      sprint_id: 12,
      purpose_id: 23,
      due_date: addDays(today, 4),
      attachments: [
        'https://github.com/uniflow/g03/pull/42',
        'https://docs.google.com/document/d/sprint-date-cases.pdf',
      ],
    },

    // ── Project 1, the unsorted pile: no sprint, mixed everything else ──
    {
      ...task(110, 1, 'Fix the login API timeout'),
      purpose_id: 21,
      status: 'on-going',
      user_id: 9,
      due_date: addDays(today, -3),
      description: 'Times out after 30s against the staging database.',
    },
    {
      ...task(111, 1, 'Write the release checklist'),
      purpose_id: 25,
      due_date: today,
      user_id: 7,
    },
    {
      ...task(
        112,
        1,
        'Draft the retrospective notes for the mid-term report, including the architecture section',
      ),
      due_date: addDays(today, 2),
      user_id: 10,
    },
    {
      ...task(113, 1, 'Add dark mode to the task board'),
      status: 'pending-accept',
      due_date: addDays(today, 5),
      user_id: 11,
    },
    {
      ...task(114, 1, 'Deploy staging to Render'),
      purpose_id: 25,
      status: 'in-review',
      user_id: 9,
      due_date: addDays(today, 3),
    },
    { ...task(115, 1, 'Write tests for the summarize API'), due_date: addDays(today, 7) },
    {
      ...task(116, 1, 'Reconnect the Telegram bot webhook'),
      purpose_id: 21,
      status: 'on-going',
      user_id: 11,
      due_date: addDays(today, 9),
    },
    { ...task(117, 1, 'Localize the board into Vietnamese'), due_date: addDays(today, 12) },
    {
      ...task(118, 1, 'Measure extraction accuracy on last week’s chat'),
      purpose_id: 23,
      user_id: 10,
      due_date: addDays(today, 14),
    },
    { ...task(119, 1, 'Clean up unused sprint columns'), user_id: 9 },
    {
      ...task(120, 1, 'Document the reminder endpoints'),
      purpose_id: 25,
      status: 'pending-accept',
      due_date: addDays(today, 16),
      user_id: 7,
    },
    { ...task(121, 1, 'Review manager permissions'), status: 'on-going', user_id: 7 },
    {
      ...task(122, 1, 'Refresh the ER diagram after the Reminder change'),
      purpose_id: 24,
      user_id: 11,
      due_date: addDays(today, 20),
    },
    { ...task(123, 1, 'Private release checklist'), personal: true, user_id: 7 },

    // ── Project 2: manageable, but has no sprint yet ──
    { ...task(201, 2, 'Map the onboarding flow'), purpose_id: 22, due_date: addDays(today, 3) },
    { ...task(202, 2, 'Build the mobile prototype'), user_id: 10, due_date: addDays(today, 6) },
    { ...task(203, 2, 'Validate the keyboard flow'), status: 'in-review', user_id: 9 },

    // ── Project 3: the demo manager is only a member here ──
    { ...task(301, 3, 'Review the design handoff'), due_date: addDays(today, 4) },
  ];
  const sprints: Sprint[] = [
    {
      id: 11,
      project_id: 1,
      name: 'Sprint 1',
      description: 'Release foundations',
      start_date: addDays(today, -7),
      end_date: addDays(today, -1),
    },
    {
      id: 12,
      project_id: 1,
      name: 'Sprint 2',
      description: 'Everything that must ship',
      start_date: today,
      end_date: addDays(today, 6),
    },
    {
      id: 13,
      project_id: 1,
      name: 'Sprint 3',
      description: 'Buffer sprint, still empty',
      start_date: addDays(today, 7),
      end_date: addDays(today, 13),
    },
  ];
  for (let week = 0; week < 8; week += 1) {
    sprints.push({
      id: 40 + week,
      project_id: 2,
      name: `Iteration ${week + 1}`,
      description: '',
      start_date: addDays(today, week * 7 - 14),
      end_date: addDays(today, week * 7 - 8),
    });
  }
  const purposes = [
    { id: 21, project_id: 1, description: 'Backend' },
    { id: 22, project_id: 2, description: 'Mobile usability' },
    { id: 23, project_id: 1, description: 'QA' },
    { id: 24, project_id: 1, description: 'UI/UX' },
    { id: 25, project_id: 1, description: 'Documentation & handover' },
  ];
  const revisions = new Map<number, number>();
  const proposals = new Map<string, { projectId: number; revision: number; taskIds: number[] }>();
  const purposeProposals = new Map<
    string,
    {
      projectId: number;
      actorId: number;
      taskIds: number[];
      purposeIds: number[];
      targets: Map<string, number | null>;
    }
  >();
  let nextSprintId = 48;
  let nextPurposeId = 26;
  let nextProposalId = 1;
  let nextTaskId = 400;
  const revision = (id: number) => revisions.get(id) ?? 0;
  const markChanged = (id: number) => revisions.set(id, revision(id) + 1);
  const unsprinted = (id: number) =>
    tasks.filter((task) => task.project_id === id && !task.personal && task.sprint_id === null);
  let nextResourceId = 600;
  /** Resource rows carry the ids the edit panel needs; `attachments` is only their urls. */
  const resourceRows = new Map<number, { id: number; link: string }[]>();
  const resourcesOf = (item: Task) => {
    let rows = resourceRows.get(item.id);
    if (!rows) {
      rows = (item.attachments ?? []).map((link) => ({ id: nextResourceId++, link }));
      resourceRows.set(item.id, rows);
    }
    return rows;
  };
  const taskResponse = (item: Task) => ({
    ...item,
    description: item.description ?? 'Sprint planning demo task.',
    assigned_time: null,
    due_date: item.due_date ?? null,
    parent_task_id: item.parent_task_id ?? null,
    attachments: resourcesOf(item).map(({ link }) => link),
  });

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path === '/api/auth/login' && req.method === 'POST') {
      const input = await readBody(req);
      const user = accounts.find(({ name }) => input.username === name);
      if (!user || input.password !== '123456') {
        return problem(res, 401, 'Use manager_dev or member_dev with password 123456.');
      }
      return reply(res, 200, { user, token: token(user.id) });
    }

    const actor = accounts.find(({ id }) => req.headers.authorization === `Bearer ${token(id)}`);
    const taskStatus = /^\/api\/tasks\/(\d+)\/status$/.exec(path);
    if (taskStatus && req.method === 'PATCH') {
      if (!actor) return problem(res, 401, 'Sign in with a sprint demo account.');
      const item = tasks.find(({ id }) => id === Number(taskStatus[1]));
      if (!item || (item.personal && item.user_id !== actor.id))
        return problem(res, 404, 'Task not found.');
      const manager = canManage(actor.id, item.project_id);
      const { expected_status, status } = await readBody(req);
      if (
        (item.user_id !== actor.id && !manager) ||
        (status === 'done' && !manager && !item.personal)
      )
        return problem(res, 403, 'You cannot move this task to that status.');
      const next = nextTaskStatus[item.status];
      if (item.status !== expected_status || !next || status !== next)
        return problem(res, 409, 'Choose the next available status for this task.');
      if (
        status === 'done' &&
        tasks.some(
          ({ parent_task_id, status, project_id }) =>
            project_id === item.project_id && parent_task_id === item.id && status !== 'done',
        )
      ) {
        return problem(res, 409, 'Complete open rework before approving this task.');
      }
      item.status = next;
      return reply(res, 200, taskResponse(item));
    }

    // ── Editing a saved task: sprint and purpose for the manager, links for the assignee too ──
    const resourcePath = /^\/api\/tasks\/(\d+)\/resources(?:\/(\d+))?$/.exec(path);
    const metadataPath = req.method === 'PATCH' ? /^\/api\/tasks\/(\d+)$/.exec(path) : null;
    if (resourcePath ?? metadataPath) {
      if (!actor) return problem(res, 401, 'Sign in with a sprint demo account.');
      const match = resourcePath ?? metadataPath;
      const item = tasks.find(({ id }) => id === Number(match![1]));
      if (!item) return problem(res, 404, 'Task not found.');
      if (item.personal && item.user_id !== actor.id)
        return problem(res, 403, 'You do not own this personal task.');
      const manager = canManage(actor.id, item.project_id);
      const locked = EDIT_LOCKED.includes(item.status);

      if (metadataPath) {
        const patch = await readBody(req);
        if (item.personal) {
          if ('title' in patch && (typeof patch.title !== 'string' || !patch.title.trim()))
            return problem(res, 422, 'A personal task title must not be blank.');
          if (
            'description' in patch &&
            patch.description !== null &&
            (typeof patch.description !== 'string' || !patch.description.trim())
          )
            return problem(res, 422, 'A task description must not be blank.');
          if (
            'due_date' in patch &&
            (typeof patch.due_date !== 'string' || Number.isNaN(Date.parse(patch.due_date)))
          )
            return problem(res, 422, 'A personal task due date must be valid.');
          const updates: Record<string, unknown> = {};
          for (const field of ['title', 'description', 'due_date']) {
            if (field in patch) updates[field] = patch[field];
          }
          Object.assign(item, updates);
          return reply(res, 200, taskResponse(item));
        }
        if (!manager) return problem(res, 403, 'Only managers can modify core task details');
        if (locked) return problem(res, 409, 'A task in review or done can no longer be edited.');
        const pick = (field: 'sprint_id' | 'purpose_id', pool: { id: number }[]) => {
          if (!(field in patch)) return undefined;
          const value = patch[field];
          if (value === null) return null;
          if (typeof value !== 'number' || !pool.some(({ id }) => id === value)) return false;
          return value;
        };
        const sprint = pick(
          'sprint_id',
          sprints.filter(({ project_id }) => project_id === item.project_id),
        );
        const purpose = pick(
          'purpose_id',
          purposes.filter(({ project_id }) => project_id === item.project_id),
        );
        if (sprint === false || purpose === false)
          return problem(res, 422, 'Choose a sprint and purpose from this project.');
        if (sprint !== undefined) {
          item.sprint_id = sprint;
          markChanged(item.project_id);
        }
        if (purpose !== undefined) item.purpose_id = purpose;
        return reply(res, 200, taskResponse(item));
      }

      if (!item.personal && !manager && item.user_id !== actor.id)
        return problem(res, 403, 'Only the assignee or a project manager can change resources.');
      const rows = resourcesOf(item);
      if (req.method === 'GET') return reply(res, 200, rows);
      if (locked)
        return problem(res, 409, 'A task in review or done can no longer be edited.');
      if (req.method === 'POST') {
        const { link } = await readBody(req);
        if (typeof link !== 'string' || !/^https?:\/\/[^\s]+$/i.test(link))
          return problem(res, 422, 'Send a link starting with http:// or https://.');
        const row = { id: nextResourceId++, link };
        rows.push(row);
        return reply(res, 201, row);
      }
      if (req.method === 'DELETE' && resourcePath![2]) {
        const at = rows.findIndex(({ id }) => id === Number(resourcePath![2]));
        if (at < 0) return problem(res, 404, 'Resource not found.');
        rows.splice(at, 1);
        return reply(res, 204);
      }
      return problem(res, 405, 'That method is outside the sprint demo.');
    }

    // ── Deleting an owned personal task or a pending official task ──
    const pendingDelete =
      req.method === 'DELETE'
        ? /^\/api\/(\d+)\/projects\/(\d+)\/tasks\/(\d+)$/.exec(path)
        : null;
    if (pendingDelete) {
      if (!actor) return problem(res, 401, 'Sign in with a sprint demo account.');
      if (Number(pendingDelete[1]) !== actor.id)
        return problem(res, 403, 'user_id must match the authenticated user.');
      const projectId = Number(pendingDelete[2]);
      const at = tasks.findIndex(
        ({ id, project_id }) => id === Number(pendingDelete[3]) && project_id === projectId,
      );
      if (at < 0) return problem(res, 404, 'Task not found.');
      const item = tasks[at];
      if (item.personal) {
        if (item.user_id !== actor.id)
          return problem(res, 403, 'You do not own this personal task.');
      } else {
        if (!canManage(actor.id, projectId))
          return problem(res, 403, 'Only a project manager can delete a task.');
        if (item.status !== 'pending-accept')
          return problem(res, 409, 'This task is no longer waiting for acceptance.');
      }
      if (tasks.some(({ parent_task_id }) => parent_task_id === item.id))
        return problem(res, 409, 'Resolve the rework tasks under this task first.');
      tasks.splice(at, 1);
      resourceRows.delete(item.id);
      if (item.sprint_id === null) markChanged(projectId);
      return reply(res, 204);
    }

    if (req.method === 'GET') {
      if (/^\/api\/(7|8)\/projects$/.test(path)) return reply(res, 200, projects);
      if (/^\/api\/(7|8)\/notifications$/.test(path)) return reply(res, 200, []);
      const metadata =
        /^\/api\/(7|8)\/projects\/(\d+)\/(role|members|member-ids|sprints|purposes|extracted-tasks)$/.exec(
          path,
        );
      if (metadata) {
        const projectId = Number(metadata[2]);
        if (!projects.some(({ id }) => id === projectId))
          return problem(res, 404, 'Project not found.');
        const data = {
          role: canManage(Number(metadata[1]), projectId) ? 'manager' : 'member',
          members: teammates.map(({ id, name, fullName }) => ({
            user_id: id,
            username: name,
            fullname: fullName,
          })),
          'member-ids': teammates.map(({ id }) => id),
          sprints: sprints.filter(({ project_id }) => project_id === projectId),
          purposes: purposes.filter(({ project_id }) => project_id === projectId),
          'extracted-tasks': [],
        };
        return reply(res, 200, data[metadata[3] as keyof typeof data]);
      }
      const board = /^\/api\/projects\/(\d+)\/tasks$/.exec(path);
      if (board && actor) {
        return reply(
          res,
          200,
          tasks
            .filter(
              (item) =>
                item.project_id === Number(board[1]) &&
                (!item.personal || item.user_id === actor.id),
            )
            .map(taskResponse),
        );
      }
      const detail = /^\/api\/tasks\/(\d+)(\/feedback)?$/.exec(path);
      if (detail && actor) {
        const item = tasks.find(({ id }) => id === Number(detail[1]));
        if (item && (!item.personal || item.user_id === actor.id)) {
          return reply(res, 200, detail[2] ? [] : taskResponse(item));
        }
      }
    }

    const projectTask = /^\/api\/projects\/(\d+)\/tasks$/.exec(path);
    if (projectTask && req.method === 'POST') {
      if (!actor) return problem(res, 401, 'Sign in with a sprint demo account.');
      const projectId = Number(projectTask[1]);
      if (!projects.some(({ id }) => id === projectId))
        return problem(res, 404, 'Project not found.');
      if (!canManage(actor.id, projectId))
        return problem(res, 403, 'Only a project manager can create project tasks.');
      if (req.headers['content-type']?.startsWith('multipart/form-data')) {
        return problem(res, 422, 'Use resource links when creating a task in the sprint demo.');
      }
      const {
        title,
        description,
        due_date,
        user_id,
        sprint_id,
        purpose_id,
        parent_task_id,
        resources,
        personal,
      } = await readBody(req);
      if (personal === true)
        return problem(res, 422, 'Create an official task in the sprint demo.');
      const assignee = accounts.find(({ id }) => id === user_id);
      if (
        typeof description !== 'string' ||
        !description.trim() ||
        typeof due_date !== 'string' ||
        !Number.isFinite(Date.parse(due_date)) ||
        !assignee
      ) {
        return problem(res, 422, 'Enter a task title, valid deadline, and project assignee.');
      }
      const belongsToProject = (items: { id: number; project_id: number }[], id: unknown) =>
        id == null || items.some((item) => item.id === id && item.project_id === projectId);
      if (
        !belongsToProject(sprints, sprint_id) ||
        !belongsToProject(purposes, purpose_id) ||
        !belongsToProject(
          tasks.filter(({ personal, parent_task_id }) => !personal && parent_task_id == null),
          parent_task_id,
        )
      ) {
        return problem(res, 422, 'Select a sprint, purpose, and parent from this project.');
      }
      const attachments: unknown = resources ?? [];
      if (
        !Array.isArray(attachments) ||
        !attachments.every((link) => typeof link === 'string' && /^https?:\/\/[^\s]+$/i.test(link))
      ) {
        return problem(res, 422, 'Enter HTTP or HTTPS resource links.');
      }
      const [firstParagraph, ...paragraphs] = description.trim().split('\n\n');
      const taskTitle = typeof title === 'string' && title.trim() ? title.trim() : firstParagraph;
      const item: Task = {
        ...task(nextTaskId++, projectId, taskTitle),
        description: firstParagraph === taskTitle ? paragraphs.join('\n\n') : description.trim(),
        due_date,
        user_id: assignee.id,
        sprint_id: typeof sprint_id === 'number' ? sprint_id : null,
        purpose_id: typeof purpose_id === 'number' ? purpose_id : null,
        parent_task_id: typeof parent_task_id === 'number' ? parent_task_id : null,
        attachments,
      };
      tasks.push(item);
      if (item.sprint_id === null) markChanged(projectId);
      return reply(res, 201, taskResponse(item));
    }

    const operation =
      /^\/api\/projects\/(\d+)\/(sprints|purposes|sprint-assignments|purpose-assignments|sprint-proposals|purpose-proposals)(?:\/([\w-]+)\/apply)?$/.exec(
        path,
      );
    if (!operation || req.method !== 'POST')
      return problem(res, 404, 'This route is outside the sprint demo.');
    const projectId = Number(operation[1]);
    if (!actor) return problem(res, 401, 'Sign in with a sprint demo account.');
    if (!canManage(actor.id, projectId))
      return problem(res, 403, 'Only a project manager can make assignments.');
    const input = await readBody(req);
    const proposalId = operation[3];

    switch (operation[2]) {
      case 'sprints': {
        const dates = sprintDates(input);
        if (!dates) return problem(res, 422, 'Enter a sprint name and a valid date range.');
        const description = typeof input.description === 'string' ? input.description.trim() : '';
        const sprint = { ...dates, id: nextSprintId++, project_id: projectId, description };
        sprints.push(sprint);
        markChanged(projectId);
        return reply(res, 201, sprint);
      }
      case 'purposes': {
        if (typeof input.description !== 'string' || !input.description.trim()) {
          return problem(res, 422, 'Enter a purpose description.');
        }
        const purpose = {
          id: nextPurposeId++,
          project_id: projectId,
          description: input.description.trim(),
        };
        purposes.push(purpose);
        return reply(res, 201, purpose);
      }
      case 'purpose-assignments': {
        const purpose = purposes.find(
          ({ id, project_id }) => id === input.purpose_id && project_id === projectId,
        );
        const ids = input.task_ids;
        if (
          proposalId ||
          !purpose ||
          !Array.isArray(ids) ||
          !ids.length ||
          !ids.every((id) => Number.isInteger(id) && id > 0) ||
          new Set(ids).size !== ids.length
        ) {
          return problem(res, 422, 'Choose a project purpose and at least one distinct task.');
        }
        const picked = new Set(ids);
        const eligible = tasks.filter(
          ({ id, project_id, personal, purpose_id }) =>
            picked.has(id) && project_id === projectId && !personal && purpose_id === null,
        );
        if (eligible.length !== picked.size)
          return problem(res, 409, 'One or more tasks are no longer available for assignment.');
        for (const item of eligible) item.purpose_id = purpose.id;
        return reply(res, 204);
      }
      case 'sprint-assignments': {
        const sprint = sprints.find(
          ({ id, project_id }) => id === input.sprint_id && project_id === projectId,
        );
        if (!sprint || !Array.isArray(input.task_ids) || !input.task_ids.length) {
          return problem(res, 422, 'Choose a sprint and at least one task.');
        }
        const picked = new Set(input.task_ids);
        const eligible = unsprinted(projectId).filter(({ id }) => picked.has(id));
        if (picked.size !== input.task_ids.length || eligible.length !== picked.size) {
          return problem(res, 409, 'One or more tasks are no longer available for assignment.');
        }
        for (const item of eligible) item.sprint_id = sprint.id;
        markChanged(projectId);
        return reply(res, 204);
      }
      case 'purpose-proposals': {
        const eligible = tasks.filter(
          (item) => item.project_id === projectId && !item.personal && item.purpose_id === null,
        );
        const labels = purposes.filter((purpose) => purpose.project_id === projectId);
        if (proposalId) {
          const saved = purposeProposals.get(proposalId);
          const taskIds = new Set(eligible.map(({ id }) => id));
          const labelIds = new Set(labels.map(({ id }) => id));
          if (
            saved?.projectId !== projectId ||
            saved.actorId !== actor.id ||
            saved.taskIds.length !== taskIds.size ||
            saved.taskIds.some((id) => !taskIds.has(id)) ||
            saved.purposeIds.length !== labelIds.size ||
            saved.purposeIds.some((id) => !labelIds.has(id))
          ) {
            return problem(res, 409, 'The purpose proposal is out of date.');
          }
          if (!Array.isArray(input.purposes) || !Array.isArray(input.assignments))
            return problem(res, 422, 'A proposal needs purposes and assignments.');
          const definitions = new Map<string, { id: number | null; description: string }>();
          for (const item of input.purposes) {
            if (
              !isObject(item) ||
              typeof item.purpose_key !== 'string' ||
              typeof item.description !== 'string' ||
              item.purpose_id !== saved.targets.get(item.purpose_key) ||
              !saved.targets.has(item.purpose_key) ||
              definitions.has(item.purpose_key)
            ) {
              return problem(res, 422, 'Invalid purpose in proposal.');
            }
            const id = saved.targets.get(item.purpose_key) ?? null;
            definitions.set(item.purpose_key, { id, description: item.description.trim() });
          }
          if (definitions.size !== saved.targets.size)
            return problem(res, 422, 'The proposal is missing purposes.');

          const remaining = new Set(saved.taskIds);
          const changes = new Map<number, string>();
          for (const item of input.assignments) {
            if (
              !isObject(item) ||
              typeof item.task_id !== 'number' ||
              !remaining.delete(item.task_id) ||
              (item.purpose_key !== null &&
                (typeof item.purpose_key !== 'string' || !definitions.has(item.purpose_key)))
            ) {
              return problem(res, 422, 'Invalid task or purpose in proposal.');
            }
            if (typeof item.purpose_key === 'string') changes.set(item.task_id, item.purpose_key);
          }
          if (remaining.size || changes.size === 0)
            return problem(
              res,
              422,
              'Include every proposed task and choose at least one purpose.',
            );

          const names = new Set(labels.map(({ description }) => description.trim().toLowerCase()));
          const ids = new Map<string, number>();
          const newPurposes: typeof purposes = [];
          for (const key of new Set(changes.values())) {
            const target = definitions.get(key)!;
            if (target.id !== null) {
              ids.set(key, target.id);
              continue;
            }
            const name = target.description.toLowerCase();
            if (!name || names.has(name))
              return problem(res, 422, 'Choose a unique name for each new purpose.');
            names.add(name);
            const id = nextPurposeId + newPurposes.length;
            ids.set(key, id);
            newPurposes.push({ id, project_id: projectId, description: target.description });
          }
          nextPurposeId += newPurposes.length;
          purposes.push(...newPurposes);
          for (const item of eligible) {
            const key = changes.get(item.id);
            if (key) item.purpose_id = ids.get(key)!;
          }
          purposeProposals.delete(proposalId);
          return reply(res, 204);
        }

        const options = new Map<string, { purpose_id: number | null; description: string }>(
          labels.map(({ id, description }) => [`existing-${id}`, { purpose_id: id, description }]),
        );
        const assignments = eligible.map((item) => {
          const text = `${item.title} ${item.description ?? ''}`.toLowerCase();
          const suggestedName = /permissions|access control/.test(text)
            ? 'Access & permissions'
            : /onboarding/.test(text)
              ? 'Onboarding'
              : undefined;
          const match = [...options].find(
            ([, { description }]) =>
              (suggestedName && description.toLowerCase() === suggestedName.toLowerCase()) ||
              (!suggestedName && text.includes(description.toLowerCase())),
          );
          if (match) return { task_id: item.id, purpose_key: match[0] };
          const description = suggestedName ?? (labels.length ? null : 'General work');
          if (!description) return { task_id: item.id, purpose_key: null };
          const existing = [...options].find(([, option]) => option.description === description);
          const key = existing?.[0] ?? `new-${options.size + 1}`;
          if (!existing) options.set(key, { purpose_id: null, description });
          return { task_id: item.id, purpose_key: key };
        });
        const id = `purpose-demo-${nextProposalId++}`;
        purposeProposals.set(id, {
          projectId,
          actorId: actor.id,
          taskIds: eligible.map(({ id }) => id),
          purposeIds: labels.map(({ id }) => id),
          targets: new Map([...options].map(([key, item]) => [key, item.purpose_id])),
        });
        return reply(res, 200, {
          proposal_id: id,
          purposes: [...options].map(([purpose_key, item]) => ({ purpose_key, ...item })),
          assignments,
        });
      }
      case 'sprint-proposals': {
        if (proposalId) {
          const saved = proposals.get(proposalId);
          if (saved?.projectId !== projectId || saved.revision !== revision(projectId)) {
            return problem(res, 409, 'The sprint proposal is out of date.');
          }
          if (!Array.isArray(input.sprints) || !Array.isArray(input.assignments)) {
            return problem(res, 422, 'A proposal needs sprints and assignments.');
          }
          const ids = new Map<string, number>();
          const newSprints: Sprint[] = [];
          for (const item of input.sprints) {
            if (
              !isObject(item) ||
              typeof item.sprint_key !== 'string' ||
              ids.has(item.sprint_key)
            ) {
              return problem(res, 422, 'Invalid sprint in proposal.');
            }
            if (item.sprint_id === null) {
              const dates = sprintDates(item);
              if (!dates) return problem(res, 422, 'Enter valid dates for the proposed sprint.');
              const id = nextSprintId + newSprints.length;
              ids.set(item.sprint_key, id);
              newSprints.push({ ...dates, id, project_id: projectId, description: '' });
            } else {
              const current = sprints.find(
                ({ id, project_id }) => id === item.sprint_id && project_id === projectId,
              );
              if (!current) return problem(res, 422, 'Sprint must belong to this project.');
              ids.set(item.sprint_key, current.id);
            }
          }
          const remaining = new Set(saved.taskIds);
          const changes = new Map<number, number | null>();
          for (const item of input.assignments) {
            if (
              !isObject(item) ||
              typeof item.task_id !== 'number' ||
              !remaining.delete(item.task_id)
            ) {
              return problem(res, 422, 'Invalid task in proposal.');
            }
            const sprintId = typeof item.sprint_key === 'string' ? ids.get(item.sprint_key) : null;
            if (sprintId === undefined)
              return problem(res, 422, 'Invalid target sprint in proposal.');
            changes.set(item.task_id, sprintId);
          }
          if (remaining.size) return problem(res, 422, 'The proposal is missing tasks.');
          nextSprintId += newSprints.length;
          sprints.push(...newSprints);
          for (const item of unsprinted(projectId)) item.sprint_id = changes.get(item.id) ?? null;
          proposals.delete(proposalId);
          markChanged(projectId);
          return reply(res, 204);
        }

        const eligible = unsprinted(projectId);
        const existing = sprints.filter(({ project_id }) => project_id === projectId);
        const current = existing.at(-1);
        const start = current ? addDays(current.end_date, 1) : today;
        const proposed = {
          sprint_key: 'suggested',
          sprint_id: null,
          name: `Sprint ${existing.length + 1}`,
          start_date: start,
          end_date: addDays(start, 6),
        };
        const currentKey = current ? `existing-${current.id}` : null;
        const preview = current
          ? [
              {
                sprint_key: currentKey,
                sprint_id: current.id,
                name: current.name,
                start_date: current.start_date,
                end_date: current.end_date,
              },
              proposed,
            ]
          : [proposed];
        const id = `demo-${nextProposalId++}`;
        proposals.set(id, {
          projectId,
          revision: revision(projectId),
          taskIds: eligible.map(({ id }) => id),
        });
        return reply(res, 200, {
          proposal_id: id,
          sprints: eligible.length ? preview : [],
          assignments: eligible.map((item, index) => ({
            task_id: item.id,
            sprint_key:
              currentKey && index < Math.floor(eligible.length / 2)
                ? currentKey
                : proposed.sprint_key,
          })),
        });
      }
    }
  }

  return {
    name: 'sprint-demo',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (!path.startsWith('/api/')) return next();
        void handle(req, res, path).catch(() => problem(res, 400, 'Invalid demo request.'));
      });
    },
  };
}

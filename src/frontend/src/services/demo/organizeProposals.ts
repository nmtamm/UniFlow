type Kind = 'sprint' | 'purpose';
type Fields = Record<string, unknown>;
type DemoResponse = { status: number; body?: unknown };
type Sprint = {
  id: number;
  project_id: number;
  name: string;
  description: string;
  start_date: string;
  end_date: string;
};
type Purpose = { id: number; project_id: number; description: string };
type Task = {
  id: number;
  project_id: number;
  personal: boolean;
  title: string;
  description?: string;
  sprint_id: number | null;
  purpose_id: number | null;
};
type Target = {
  key: string;
  id: number | null;
  name: string;
  description?: string;
  dates?: { start_date: string; end_date: string };
};
type Draft = {
  id: string;
  revision: number;
  targets: Target[];
  assignments: Map<number, string>;
};

function fields(value: unknown): Fields {
  return value && typeof value === 'object' ? (value as Fields) : {};
}

export function createOrganizeProposalDemo({
  tasks,
  sprints,
  purposes,
  today,
  addDays,
  nextSprintId,
  nextPurposeId,
}: {
  tasks: Task[];
  sprints: Sprint[];
  purposes: Purpose[];
  today: string;
  addDays: (day: string, days: number) => string;
  nextSprintId: () => number;
  nextPurposeId: () => number;
}) {
  const pending = new Map<string, Draft>();
  let nextId = 1;
  const scope = (projectId: number, kind: Kind) => `${projectId}:${kind}`;
  const eligible = (projectId: number, kind: Kind) =>
    tasks.filter(
      (task) => task.project_id === projectId && !task.personal && task[`${kind}_id`] === null,
    );
  const existingTargets = (projectId: number, kind: Kind): Target[] =>
    kind === 'sprint'
      ? sprints
          .filter((item) => item.project_id === projectId)
          .map(({ id, name, description, start_date, end_date }) => ({
            key: `sprint-${id}`,
            id,
            name,
            description,
            dates: { start_date, end_date },
          }))
      : purposes
          .filter((item) => item.project_id === projectId)
          .map(({ id, description }) => ({ key: `purpose-${id}`, id, name: description }));

  const problem = (status: number, detail: string) => ({ status, body: { detail } });
  const taskKey = (kind: Kind) => `${kind}_key`;

  function read(projectId: number, kind: Kind) {
    const current = pending.get(scope(projectId, kind));
    const available = eligible(projectId, kind);
    const availableIds = new Set(available.map(({ id }) => id));
    const visible = current && {
      ...current,
      assignments: new Map([...current.assignments].filter(([id]) => availableIds.has(id))),
    };
    return {
      current,
      visible,
      available,
      availableIds,
      remaining: available.filter(({ id }) => !current?.assignments.has(id)),
    };
  }

  function removeAssignments(
    projectId: number,
    kind: Kind,
    taskIds: ReadonlySet<number>,
    staleKeys = new Set<string>(),
  ) {
    const key = scope(projectId, kind);
    const draft = pending.get(key);
    if (!draft) return;
    const assignments = new Map(
      [...draft.assignments].filter(([id, target]) => !taskIds.has(id) && !staleKeys.has(target)),
    );
    if (assignments.size === draft.assignments.size) return;
    pending.set(key, {
      ...draft,
      assignments,
      targets: draft.targets.filter(({ key: target }) => !staleKeys.has(target)),
      revision: draft.revision + 1,
    });
  }

  function response(kind: Kind, current: Draft | undefined, remainingCount: number) {
    return {
      status: 200,
      body: {
        remaining_task_count: remainingCount,
        proposal: current
          ? {
              proposal_id: current.id,
              revision: current.revision,
              [`${kind}s`]: current.targets.map(({ key, id, name, description, dates }) =>
                kind === 'sprint'
                  ? { sprint_key: key, sprint_id: id, name, description, ...dates }
                  : { purpose_key: key, purpose_id: id, description: name },
              ),
              assignments: [...current.assignments].map(([task_id, key]) => ({
                task_id,
                [taskKey(kind)]: key,
              })),
            }
          : null,
      },
    };
  }

  function generate(projectId: number, kind: Kind, remaining: Task[], current?: Draft): Draft {
    const existing = existingTargets(projectId, kind);
    const targets = new Map(existing.map((item) => [item.key, item]));
    for (const item of current?.targets ?? []) {
      if (item.id === null) targets.set(item.key, item);
    }
    const assignments = new Map(current?.assignments);
    if (kind === 'sprint') {
      const latest = existing.at(-1);
      const start = latest?.dates ? addDays(latest.dates.end_date, 1) : today;
      const suggested = targets.get('suggested') ?? {
        key: 'suggested',
        id: null,
        name: `Sprint ${existing.length + 1}`,
        dates: { start_date: start, end_date: addDays(start, 6) },
      };
      targets.set(suggested.key, suggested);
      remaining.forEach(({ id }, index) => {
        const target = latest && index < Math.floor(remaining.length / 2) ? latest : suggested;
        assignments.set(id, target.key);
      });
    } else {
      for (const task of remaining) {
        const text = `${task.title} ${task.description ?? ''}`.toLowerCase();
        const name = /permissions|access control/.test(text)
          ? 'Access & permissions'
          : /onboarding/.test(text)
            ? 'Onboarding'
            : undefined;
        const matching = [...targets.values()].find((item) =>
          name
            ? item.name.toLowerCase() === name.toLowerCase()
            : text.includes(item.name.toLowerCase()),
        );
        const label = name ?? 'General work';
        const target = matching ??
          [...targets.values()].find((item) => item.name === label) ?? {
            key: `new-${targets.size + 1}`,
            id: null,
            name: label,
          };
        targets.set(target.key, target);
        assignments.set(task.id, target.key);
      }
    }
    const draft = {
      id: current?.id ?? `${kind}-demo-${nextId++}`,
      revision: (current?.revision ?? 0) + 1,
      targets: [...targets.values()],
      assignments,
    };
    pending.set(scope(projectId, kind), draft);
    return draft;
  }

  // Start the release demo with some AI suggestions already awaiting review.
  for (const kind of ['sprint', 'purpose'] as const) {
    const samples = eligible(1, kind).slice(0, 2);
    if (samples.length) generate(1, kind, samples);
  }

  function handle(
    projectId: number,
    kind: Kind,
    method: string,
    input: unknown,
    proposalId?: string,
  ): DemoResponse {
    const { current, visible, available, availableIds, remaining } = read(projectId, kind);
    if (method === 'GET') return response(kind, visible, remaining.length);
    const request = fields(input);

    const savingDraft = method === 'PUT';
    if (proposalId === undefined) {
      const expected = fields(request.expected_proposal);
      if (
        current
          ? expected.proposal_id !== current.id || expected.revision !== current.revision
          : request.expected_proposal !== null
      ) {
        return problem(409, 'Pending suggestions have changed. Review the latest list.');
      }
      if (!savingDraft) {
        if (!remaining.length) return response(kind, visible, 0);
        return response(kind, generate(projectId, kind, remaining, visible), 0);
      }
    } else {
      if (!Number.isInteger(request.expected_revision) || Object.keys(request).length !== 1)
        return problem(422, 'Apply requires only the draft revision.');
      if (!current || current.id !== proposalId || current.revision !== request.expected_revision)
        return problem(409, 'Pending suggestions have changed. Review the latest list.');
      const unavailable = new Set(
        [...current.assignments.keys()].filter((id) => !availableIds.has(id)),
      );
      const existingIds = new Set(existingTargets(projectId, kind).map(({ id }) => id));
      const referenced = new Set(current.assignments.values());
      const staleKeys = new Set(
        current.targets
          .filter(({ key, id }) => referenced.has(key) && id !== null && !existingIds.has(id))
          .map(({ key }) => key),
      );
      if (unavailable.size || staleKeys.size) {
        removeAssignments(projectId, kind, unavailable, staleKeys);
        return problem(
          409,
          'Some pending tasks or destinations changed. Review the updated draft.',
        );
      }
    }
    const payload = savingDraft ? request : fields(response(kind, current, 0).body.proposal);
    const definitions = payload[`${kind}s`];
    if (!Array.isArray(definitions) || !Array.isArray(payload.assignments)) {
      return problem(422, 'A proposal needs destinations and assignments.');
    }
    const edits = new Map<string, Fields>();
    for (const value of definitions) {
      const definition = fields(value);
      const key = definition[taskKey(kind)];
      if (typeof key !== 'string' || !key.trim() || edits.has(key))
        return problem(422, 'Destination keys must be nonblank and unique.');
      edits.set(key, definition);
    }
    const seen = new Set<number>();
    const assigned = new Map<number, string>();
    for (const value of payload.assignments) {
      const { task_id, ...assignment } = fields(value);
      const key = assignment[taskKey(kind)];
      if (
        typeof task_id !== 'number' ||
        seen.has(task_id) ||
        (key !== null && typeof key !== 'string')
      )
        return problem(422, 'Invalid task assignment.');
      if (!availableIds.has(task_id))
        return problem(409, 'A task is no longer available for assignment.');
      seen.add(task_id);
      if (typeof key === 'string') assigned.set(task_id, key);
    }
    if (!savingDraft && !assigned.size) return problem(422, 'Choose at least one assignment.');

    const approved: Target[] = [];
    const existing = existingTargets(projectId, kind);
    for (const key of savingDraft ? edits.keys() : new Set(assigned.values())) {
      const edit = edits.get(key);
      const targetId = edit?.[`${kind}_id`];
      const target =
        typeof targetId === 'number'
          ? existing.find(({ id }) => id === targetId)
          : current?.targets.find((item) => item.key === key && item.id === null);
      if (!target || !edit) return problem(422, 'Choose a valid destination.');
      if (target.id !== null) {
        approved.push({ ...target, key });
        continue;
      }
      const name = kind === 'sprint' ? edit.name : edit.description;
      if (typeof name !== 'string' || !name.trim())
        return problem(422, 'Name the new destination.');
      const { start_date, end_date } = edit;
      if (
        kind === 'sprint' &&
        (typeof start_date !== 'string' ||
          typeof end_date !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(start_date) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(end_date) ||
          end_date < start_date)
      )
        return problem(422, 'Enter valid sprint dates.');
      const dates =
        typeof start_date === 'string' && typeof end_date === 'string'
          ? { start_date, end_date }
          : undefined;
      const description =
        kind === 'sprint' && typeof edit.description === 'string'
          ? edit.description.trim()
          : undefined;
      approved.push({ ...target, key, name: name.trim(), description, dates });
    }
    if (savingDraft) {
      if ([...assigned.values()].some((key) => !edits.has(key)))
        return problem(422, 'Choose a valid destination.');
      const draft = {
        id: current?.id ?? `${kind}-demo-${nextId++}`,
        revision: (current?.revision ?? 0) + 1,
        targets: approved,
        assignments: assigned,
      };
      pending.set(scope(projectId, kind), draft);
      return response(kind, draft, available.length - assigned.size);
    }
    const ids = new Map<string, number>();
    for (const { key, id, name, description, dates } of approved) {
      if (id !== null) ids.set(key, id);
      else if (kind === 'sprint' && dates) {
        const newId = nextSprintId();
        sprints.push({
          id: newId,
          project_id: projectId,
          name,
          description: description ?? '',
          ...dates,
        });
        ids.set(key, newId);
      } else {
        const newId = nextPurposeId();
        purposes.push({ id: newId, project_id: projectId, description: name });
        ids.set(key, newId);
      }
    }
    for (const task of available) {
      const key = assigned.get(task.id);
      if (key) task[`${kind}_id`] = ids.get(key)!;
    }
    pending.delete(scope(projectId, kind));
    return { status: 200, body: { status: 'not_persisted' } };
  }

  return { handle, removeAssignments };
}

import type { SprintProposal } from '@/services/api/tasks';
import type { Task } from '@/types';

export function SprintProposalPanel({
  proposal,
  enabled,
  busy,
  hasTasks,
  tasks,
  editSprint,
  changeAssignment,
}: {
  proposal?: SprintProposal;
  enabled: boolean;
  busy: boolean;
  hasTasks: boolean;
  tasks: Task[];
  editSprint: (key: string, field: 'name' | 'start_date' | 'end_date', value: string) => void;
  changeAssignment: (id: number, key: string) => void;
}) {
  if (!enabled) {
    return (
      <p className="sprint-planning-empty" role="status">
        Automatic assignment is unavailable on this server.
      </p>
    );
  }
  if (proposal && !proposal.assignments.length) {
    return <p className="sprint-planning-empty">There are no tasks to assign to a sprint.</p>;
  }
  if (!proposal) {
    return (
      <p className="sprint-planning-empty">
        {busy
          ? 'Generating a sprint proposal…'
          : hasTasks
            ? 'Generate a proposal to review and adjust the suggested assignments.'
            : 'There are no tasks to assign to a sprint.'}
      </p>
    );
  }
  const titles = new Map(tasks.map(({ id, title }) => [id, title]));
  const counts = new Map<string, number>();
  for (const { sprint_key } of proposal.assignments) {
    if (sprint_key !== null) counts.set(sprint_key, (counts.get(sprint_key) ?? 0) + 1);
  }

  return (
    <div className="sprint-planning-columns">
      <section className="sprint-planning-panel" aria-label="Proposed assignments">
        <header className="sprint-planning-panel-header">
          <h3>Review task assignments</h3>
          <p>Change a task’s sprint or leave it unassigned.</p>
        </header>
        <div className="sprint-planning-rows">
          {proposal.assignments.map(({ task_id, sprint_key }) => (
            <label className="sprint-planning-assignment" key={task_id}>
              <span>{titles.get(task_id) ?? `Task ${task_id}`}</span>
              <select
                value={sprint_key ?? ''}
                onChange={(event) => changeAssignment(task_id, event.target.value)}
              >
                <option value="">Leave unassigned</option>
                {proposal.sprints.map((sprint) => (
                  <option key={sprint.sprint_key} value={sprint.sprint_key}>
                    {sprint.name.trim() || 'Unnamed sprint'}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="sprint-planning-panel" aria-label="Sprint details">
        <header className="sprint-planning-panel-header">
          <h3>Sprint details</h3>
          <p>Edit names and dates for new sprints.</p>
        </header>
        <div className="sprint-planning-rows">
          {proposal.sprints.map((sprint, index) => {
            const count = counts.get(sprint.sprint_key) ?? 0;
            const invalidDates = Boolean(
              sprint.start_date && sprint.end_date && sprint.end_date < sprint.start_date,
            );
            return (
              <div className="sprint-planning-sprint" key={sprint.sprint_key}>
                <div className="sprint-planning-sprint-heading">
                  <span>{sprint.sprint_id === null ? 'New sprint' : sprint.name}</span>
                  <span>
                    {count} {count === 1 ? 'task' : 'tasks'}
                  </span>
                </div>
                {sprint.sprint_id === null ? (
                  <>
                    <label className="sprint-planning-field">
                      <span className="sr-only">New sprint {index + 1} name</span>
                      <input
                        type="text"
                        placeholder="Sprint name"
                        maxLength={100}
                        required
                        value={sprint.name}
                        onChange={(e) => editSprint(sprint.sprint_key, 'name', e.target.value)}
                      />
                    </label>
                    <div className="sprint-planning-dates">
                      <label className="sprint-planning-field">
                        <span className="field-label">Start date</span>
                        <input
                          type="date"
                          required
                          value={sprint.start_date}
                          onChange={(e) =>
                            editSprint(sprint.sprint_key, 'start_date', e.target.value)
                          }
                        />
                      </label>
                      <label className="sprint-planning-field">
                        <span className="field-label">End date</span>
                        <input
                          type="date"
                          required
                          min={sprint.start_date || undefined}
                          value={sprint.end_date}
                          onChange={(e) =>
                            editSprint(sprint.sprint_key, 'end_date', e.target.value)
                          }
                        />
                      </label>
                    </div>
                    {invalidDates && (
                      <p className="form-error">End date must be on or after the start date.</p>
                    )}
                  </>
                ) : (
                  <p className="sprint-planning-muted">
                    {sprint.start_date} to {sprint.end_date}
                  </p>
                )}
              </div>
            );
          })}
          {proposal.sprints.length === 0 && (
            <p className="sprint-planning-empty">No sprints in this proposal.</p>
          )}
        </div>
      </section>
    </div>
  );
}

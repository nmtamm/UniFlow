import type { PurposeProposal } from '@/services/api/tasks';
import type { Task } from '@/types';

export function PurposeProposalPanel({
  proposal,
  enabled,
  busy,
  tasks,
  onChange,
  editPurpose,
}: {
  proposal?: PurposeProposal;
  enabled: boolean;
  busy: boolean;
  tasks: Task[];
  onChange: (taskId: number, purposeKey: string) => void;
  editPurpose: (key: string, description: string) => void;
}) {
  if (!enabled) {
    return (
      <p className="sprint-planning-empty" role="status">
        Automatic purpose assignment is unavailable on this server.
      </p>
    );
  }

  if (!proposal?.assignments.length) {
    return (
      <p className="sprint-planning-empty">
        {busy
          ? 'Generating a purpose proposal…'
          : !tasks.length || proposal
            ? 'There are no tasks to assign to a purpose.'
            : 'Generate a proposal to review the suggested labels.'}
      </p>
    );
  }

  const titles = new Map(tasks.map(({ id, title }) => [id, title]));
  const newPurposes = proposal.purposes.filter(({ purpose_id }) => purpose_id === null);
  return (
    <div className="sprint-planning-columns">
      <section className="sprint-planning-panel" aria-label="Proposed purpose assignments">
        <header className="sprint-planning-panel-header">
          <h3>Review task assignments</h3>
          <p>Change a task’s purpose or leave it unassigned.</p>
        </header>
        <div className="sprint-planning-rows">
          {proposal.assignments.map(({ task_id, purpose_key }) => (
            <label className="sprint-planning-assignment" key={task_id}>
              <span>{titles.get(task_id) ?? `Task ${task_id}`}</span>
              <select
                value={purpose_key ?? ''}
                onChange={(event) => onChange(task_id, event.target.value)}
              >
                <option value="">Leave without a purpose</option>
                {proposal.purposes.map((purpose) => (
                  <option key={purpose.purpose_key} value={purpose.purpose_key}>
                    {purpose.description.trim() || 'Unnamed purpose'}
                    {purpose.purpose_id === null ? ' (new)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="sprint-planning-panel" aria-label="Purpose details">
        <header className="sprint-planning-panel-header">
          <h3>Purpose details</h3>
          <p>
            Rename suggested labels before applying. Only labels used by a task will be created.
          </p>
        </header>
        <div className="sprint-planning-rows">
          {newPurposes.map(({ purpose_key, description }, index) => {
            const count = proposal.assignments.filter(
              (assignment) => assignment.purpose_key === purpose_key,
            ).length;
            return (
              <div className="sprint-planning-sprint" key={purpose_key}>
                <div className="sprint-planning-sprint-heading">
                  <span>New purpose</span>
                  <span>
                    {count} {count === 1 ? 'task' : 'tasks'}
                  </span>
                </div>
                <label className="sprint-planning-field">
                  <span className="sr-only">New purpose {index + 1} name</span>
                  <input
                    type="text"
                    value={description}
                    placeholder="Purpose name"
                    required={count > 0}
                    onChange={(event) => editPurpose(purpose_key, event.target.value)}
                  />
                </label>
                {count > 0 && !description.trim() && (
                  <p className="form-error">Enter a name for this purpose.</p>
                )}
              </div>
            );
          })}
          {newPurposes.length === 0 && (
            <p className="sprint-planning-empty">The proposal uses existing purposes.</p>
          )}
        </div>
      </section>
    </div>
  );
}

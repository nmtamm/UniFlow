import type { SprintProposal } from '@/services/api/tasks';
import type { Member, Task } from '@/types';
import { benchLoad, day } from './logic';
import {
  BenchDestinationCards,
  BenchPile,
  BenchSkeletonRows,
  BenchTargetRow,
  BenchTargets,
  BenchTaskRow,
  type BenchDestination,
} from './organizeBench';

export function SprintProposalPanel({
  proposal,
  enabled,
  busy,
  hasTasks,
  tasks,
  members,
  destinations,
  editSprint,
  changeAssignment,
}: {
  proposal?: SprintProposal;
  enabled: boolean;
  busy: boolean;
  hasTasks: boolean;
  tasks: Task[];
  members: Member[];
  destinations: BenchDestination[];
  editSprint: (key: string, field: 'name' | 'start_date' | 'end_date', value: string) => void;
  changeAssignment: (id: number, key: string) => void;
}) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const counts = new Map<string, number>();
  for (const { sprint_key } of proposal?.assignments ?? []) {
    if (sprint_key !== null) counts.set(sprint_key, (counts.get(sprint_key) ?? 0) + 1);
  }

  /** The pile keeps its frame in every state, so the dialog never looks dead. */
  const pile = () => {
    if (!enabled) {
      return (
        <p className="organize-blank" role="status">
          Automatic assignment is unavailable on this server.
        </p>
      );
    }
    if (busy) return <BenchSkeletonRows />;
    if (!proposal) {
      return (
        <p className="organize-blank">
          {hasTasks
            ? 'No suggestions yet. Choose Get suggestions to draft a plan you can edit.'
            : 'There are no tasks to assign to a sprint.'}
        </p>
      );
    }
    if (!proposal.assignments.length) {
      return <p className="organize-blank">There are no tasks to assign to a sprint.</p>;
    }
    return proposal.assignments.map(({ task_id, sprint_key }) => {
      const task = byId.get(task_id);
      const picker = (
        <select
          className="organize-row-pick"
          aria-label={task?.title ?? `Task ${task_id}`}
          aria-describedby={`proposed-sprint-task-${task_id}`}
          value={sprint_key ?? ''}
          onChange={(event) => changeAssignment(task_id, event.target.value)}
        >
          <option value="">No sprint</option>
          {proposal.sprints.map((sprint) => (
            <option key={sprint.sprint_key} value={sprint.sprint_key}>
              {sprint.name.trim() || 'Unnamed sprint'}
            </option>
          ))}
        </select>
      );
      if (!task) {
        return (
          <div className="organize-row" key={task_id}>
            <span className="organize-row-body">
              <span className="organize-row-title">Task {task_id}</span>
            </span>
            {picker}
          </div>
        );
      }
      return (
        <BenchTaskRow
          key={task_id}
          task={task}
          members={members}
          trail={picker}
          selected={sprint_key !== null}
          describedBy={`proposed-sprint-task-${task_id}`}
        />
      );
    });
  };

  return (
    <>
      <BenchPile
        label="Proposed assignments"
        heading={proposal?.assignments.length ? 'Proposed' : 'Suggestions'}
        count={proposal?.assignments.length || undefined}
      >
        {pile()}
      </BenchPile>

      <BenchTargets
        heading={proposal ? 'Sprints in this plan' : 'Sprints in this project'}
        count={(proposal ? proposal.sprints.length : destinations.length) || undefined}
      >
        {proposal ? (
          <div className="organize-target-list">
            {proposal.sprints.map((sprint, index) => {
              const count = counts.get(sprint.sprint_key) ?? 0;
              const invalidDates = Boolean(
                sprint.start_date && sprint.end_date && sprint.end_date < sprint.start_date,
              );
              if (sprint.sprint_id !== null) {
                return (
                  <BenchTargetRow
                    key={sprint.sprint_key}
                    name={sprint.name}
                    meta={
                      <>
                        <span>{[day(sprint.start_date), day(sprint.end_date)].join(' – ')}</span>
                        <span>{benchLoad(count)}</span>
                      </>
                    }
                  />
                );
              }
              return (
                <BenchTargetRow
                  key={sprint.sprint_key}
                  name={
                    <label className="organize-draft-field">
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
                  }
                  meta={
                    <>
                      <span className="organize-target-new">New</span>
                      <span>{benchLoad(count)}</span>
                    </>
                  }
                >
                  <div className="organize-draft-dates">
                    <label className="organize-draft-field">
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
                    <label className="organize-draft-field">
                      <span className="field-label">End date</span>
                      <input
                        type="date"
                        required
                        min={sprint.start_date || undefined}
                        value={sprint.end_date}
                        onChange={(e) => editSprint(sprint.sprint_key, 'end_date', e.target.value)}
                      />
                    </label>
                  </div>
                  {invalidDates && (
                    <p className="form-error">End date must be on or after the start date.</p>
                  )}
                </BenchTargetRow>
              );
            })}
            {proposal.sprints.length === 0 && (
              <p className="organize-blank">No sprints in this proposal.</p>
            )}
          </div>
        ) : (
          <BenchDestinationCards destinations={destinations} empty="No sprints yet." />
        )}
      </BenchTargets>
    </>
  );
}

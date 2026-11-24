import type { PurposeProposal } from '@/services/api/tasks';
import type { Member, Task } from '@/types';
import { benchLoad } from './logic';
import {
  BenchDestinationCards,
  BenchPile,
  BenchSkeletonRows,
  BenchTargetRow,
  BenchTargets,
  BenchTaskRow,
  type BenchDestination,
} from './organizeBench';

export function PurposeProposalPanel({
  proposal,
  enabled,
  busy,
  tasks,
  members,
  destinations,
  onChange,
  editPurpose,
}: {
  proposal?: PurposeProposal;
  enabled: boolean;
  busy: boolean;
  tasks: Task[];
  members: Member[];
  destinations: BenchDestination[];
  onChange: (taskId: number, purposeKey: string) => void;
  editPurpose: (key: string, description: string) => void;
}) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const counts = new Map<string, number>();
  for (const { purpose_key } of proposal?.assignments ?? []) {
    if (purpose_key !== null) counts.set(purpose_key, (counts.get(purpose_key) ?? 0) + 1);
  }
  let newIndex = 0;

  const pile = () => {
    if (!enabled) {
      return (
        <p className="organize-blank" role="status">
          Automatic purpose assignment is unavailable on this server.
        </p>
      );
    }
    if (busy) return <BenchSkeletonRows />;
    if (!proposal?.assignments.length) {
      return (
        <p className="organize-blank">
          {!tasks.length || proposal
            ? 'There are no tasks to assign to a purpose.'
            : 'No suggestions yet. Choose Get suggestions to draft labels you can edit.'}
        </p>
      );
    }
    return proposal.assignments.map(({ task_id, purpose_key }) => {
      const task = byId.get(task_id);
      const picker = (
        <select
          className="organize-row-pick"
          aria-label={task?.title ?? `Task ${task_id}`}
          aria-describedby={`proposed-purpose-task-${task_id}`}
          value={purpose_key ?? ''}
          onChange={(event) => onChange(task_id, event.target.value)}
        >
          <option value="">No purpose</option>
          {proposal.purposes.map((purpose) => (
            <option key={purpose.purpose_key} value={purpose.purpose_key}>
              {purpose.description.trim() || 'Unnamed purpose'}
              {purpose.purpose_id === null ? ' (new)' : ''}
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
          selected={purpose_key !== null}
          describedBy={`proposed-purpose-task-${task_id}`}
        />
      );
    });
  };

  return (
    <>
      <BenchPile
        label="Proposed purpose assignments"
        heading={proposal?.assignments.length ? 'Proposed' : 'Suggestions'}
        count={proposal?.assignments.length || undefined}
      >
        {pile()}
      </BenchPile>

      <BenchTargets
        heading={proposal ? 'Purposes in this plan' : 'Purposes in this project'}
        count={(proposal ? proposal.purposes.length : destinations.length) || undefined}
      >
        {proposal ? (
          <div className="organize-target-list">
            {proposal.purposes.map(({ purpose_key, purpose_id, description }) => {
              const count = counts.get(purpose_key) ?? 0;
              if (purpose_id !== null) {
                return (
                  <BenchTargetRow
                    key={purpose_key}
                    name={description}
                    meta={<span>{benchLoad(count)}</span>}
                  />
                );
              }
              newIndex += 1;
              const position = newIndex;
              return (
                <BenchTargetRow
                  key={purpose_key}
                  name={
                    <label className="organize-draft-field">
                      <span className="sr-only">New purpose {position} name</span>
                      <input
                        type="text"
                        value={description}
                        placeholder="Purpose name"
                        required={count > 0}
                        onChange={(event) => editPurpose(purpose_key, event.target.value)}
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
                  {count > 0 && !description.trim() && (
                    <p className="form-error">Enter a name for this purpose.</p>
                  )}
                </BenchTargetRow>
              );
            })}
          </div>
        ) : (
          <BenchDestinationCards destinations={destinations} empty="No purposes yet." />
        )}
      </BenchTargets>
    </>
  );
}

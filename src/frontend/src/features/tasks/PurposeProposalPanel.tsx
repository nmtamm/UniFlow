import type { PurposeProposalDraft } from '@/services/api/tasks';
import type { Member, Purpose, Task } from '@/types';
import { benchLoad } from './logic';
import {
  BenchDestinationCards,
  ProposalTargetActions,
  ProposalTaskQueues,
  BenchTargetRow,
  BenchTargets,
  BenchTaskRow,
  WaitingAssignmentPicker,
  type BenchDestination,
  type ProposalQueue,
} from './organizeBench';

export function PurposeProposalPanel({
  proposal,
  queue,
  tasks,
  members,
  destinations,
  projectPurposes,
  onChange,
  editPurpose,
  removePurpose,
}: {
  proposal?: PurposeProposalDraft;
  queue: ProposalQueue;
  tasks: Task[];
  members: Member[];
  destinations: BenchDestination[];
  projectPurposes: Purpose[];
  onChange: (
    taskId: number,
    purposeKey: string,
    target?: PurposeProposalDraft['purposes'][number],
  ) => void;
  editPurpose: (key: string) => void;
  removePurpose: (key: string) => void;
}) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const draftPurposes = proposal?.purposes ?? [];
  const represented = new Set(draftPurposes.map(({ purpose_id }) => purpose_id));
  const purposeChoices = [
    ...draftPurposes,
    ...projectPurposes
      .filter(({ id }) => !represented.has(id))
      .map(({ id, description }) => ({
        purpose_key: String(id),
        purpose_id: id,
        is_proposed: false,
        description,
      })),
  ];
  const options = purposeChoices.map(({ purpose_key, description, purpose_id, is_proposed }) => ({
    key: purpose_key,
    label:
      (description.trim() || 'Unnamed purpose') + (purpose_id === null || is_proposed ? ' (AI suggestion)' : ''),
  }));
  const choose = (id: number, key: string) =>
    onChange(
      id,
      key,
      purposeChoices.find(({ purpose_key }) => purpose_key === key),
    );
  const counts = new Map<string, number>();
  for (const { purpose_key } of proposal?.assignments ?? []) {
    if (purpose_key !== null) counts.set(purpose_key, (counts.get(purpose_key) ?? 0) + 1);
  }

  const pile = () =>
    proposal?.assignments
      .filter(({ task_id }) => queue.pendingTaskIds.has(task_id))
      .map(({ task_id, purpose_key }) => {
        const task = byId.get(task_id);
        const picker = (
          <select
            className="organize-row-pick"
            aria-label={task?.title ?? `Task ${task_id}`}
            aria-describedby={`proposed-purpose-task-${task_id}`}
            value={purpose_key ?? ''}
            onChange={(event) => choose(task_id, event.target.value)}
          >
            <option value="">No purpose</option>
            {options.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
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
            newSuggestion={queue.newTaskIds.includes(task_id)}
            describedBy={`proposed-purpose-task-${task_id}`}
          />
        );
      });

  return (
    <>
      <ProposalTaskQueues
        queue={queue}
        tasks={tasks}
        members={members}
        waitingPicker={(task) => (
          <WaitingAssignmentPicker
            task={task}
            type="purpose"
            options={options}
            onChange={(key) => choose(task.id, key)}
          />
        )}
      >
        {pile()}
      </ProposalTaskQueues>

      <BenchTargets
        heading={proposal ? 'Purposes in this plan' : 'Purposes in this project'}
        count={(proposal ? purposeChoices.length : destinations.length) || undefined}
      >
        {proposal ? (
          <div className="organize-target-list">
            {purposeChoices.map(({ purpose_key, purpose_id, description, is_proposed }) => {
              const count = counts.get(purpose_key) ?? 0;
              const isNew = purpose_id === null;
              const name = description.trim() || 'Unnamed purpose';
              return (
                <BenchTargetRow
                  key={purpose_key}
                  name={name}
                  meta={
                    <>
                      {(isNew || is_proposed) && <span className="organize-target-new">New</span>}
                      <span>{benchLoad(count)}</span>
                    </>
                  }
                >
                  {isNew && (
                    <ProposalTargetActions
                      name={name}
                      onEdit={() => editPurpose(purpose_key)}
                      onRemove={() => removePurpose(purpose_key)}
                    />
                  )}
                </BenchTargetRow>
              );
            })}
            {purposeChoices.length === 0 && (
              <p className="organize-blank">No purposes in this proposal.</p>
            )}
          </div>
        ) : (
          <BenchDestinationCards destinations={destinations} empty="No purposes yet." />
        )}
      </BenchTargets>
    </>
  );
}

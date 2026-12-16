import type { SprintProposalDraft } from '@/services/api/tasks';
import type { Member, Sprint, Task } from '@/types';
import { benchLoad, day } from './logic';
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

export function SprintProposalPanel({
  proposal,
  queue,
  tasks,
  members,
  destinations,
  projectSprints,
  editSprint,
  removeSprint,
  changeAssignment,
}: {
  proposal?: SprintProposalDraft;
  queue: ProposalQueue;
  tasks: Task[];
  members: Member[];
  destinations: BenchDestination[];
  projectSprints: Sprint[];
  editSprint: (key: string) => void;
  removeSprint: (key: string) => void;
  changeAssignment: (
    id: number,
    key: string,
    target?: SprintProposalDraft['sprints'][number],
  ) => void;
}) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const draftSprints = proposal?.sprints ?? [];
  const represented = new Set(draftSprints.map(({ sprint_id }) => sprint_id));
  const sprintChoices = [
    ...draftSprints,
    ...projectSprints
      .filter(({ id }) => !represented.has(id))
      .map((sprint) => ({
        sprint_key: String(sprint.id),
        sprint_id: sprint.id,
        is_proposed: false,
        name: sprint.name,
        start_date: sprint.start_date ?? '',
        end_date: String(sprint.end_date ?? ''),
      })),
  ];
  const options = sprintChoices.map(({ sprint_key, name, sprint_id, is_proposed }) => ({
    key: sprint_key,
    label: (name.trim() || 'Unnamed sprint') + (sprint_id === null || is_proposed ? ' (AI suggestion)' : ''),
  }));
  const choose = (id: number, key: string) =>
    changeAssignment(
      id,
      key,
      sprintChoices.find(({ sprint_key }) => sprint_key === key),
    );
  const counts = new Map<string, number>();
  for (const { sprint_key } of proposal?.assignments ?? []) {
    if (sprint_key !== null) counts.set(sprint_key, (counts.get(sprint_key) ?? 0) + 1);
  }

  const pile = () =>
    proposal?.assignments
      .filter(({ task_id }) => queue.pendingTaskIds.has(task_id))
      .map(({ task_id, sprint_key }) => {
        const task = byId.get(task_id);
        const picker = (
          <select
            className="organize-row-pick"
            aria-label={task?.title ?? `Task ${task_id}`}
            aria-describedby={`proposed-sprint-task-${task_id}`}
            value={sprint_key ?? ''}
            onChange={(event) => choose(task_id, event.target.value)}
          >
            <option value="">No sprint</option>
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
            selected={sprint_key !== null}
            newSuggestion={queue.newTaskIds.includes(task_id)}
            describedBy={`proposed-sprint-task-${task_id}`}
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
            type="sprint"
            options={options}
            onChange={(key) => choose(task.id, key)}
          />
        )}
      >
        {pile()}
      </ProposalTaskQueues>

      <BenchTargets
        heading={proposal ? 'Sprints in this plan' : 'Sprints in this project'}
        count={(proposal ? sprintChoices.length : destinations.length) || undefined}
      >
        {proposal ? (
          <div className="organize-target-list">
            {sprintChoices.map((sprint) => {
              const count = counts.get(sprint.sprint_key) ?? 0;
              const isNew = sprint.sprint_id === null;
              const name = sprint.name.trim() || 'Unnamed sprint';
              return (
                <BenchTargetRow
                  key={sprint.sprint_key}
                  name={name}
                  meta={
                    <>
                      {(isNew || sprint.is_proposed) && <span className="organize-target-new">New</span>}
                      <span>
                        {[day(sprint.start_date), day(sprint.end_date)].filter(Boolean).join(' – ')}
                      </span>
                      <span>{benchLoad(count)}</span>
                    </>
                  }
                >
                  {isNew && (
                    <ProposalTargetActions
                      name={name}
                      onEdit={() => editSprint(sprint.sprint_key)}
                      onRemove={() => removeSprint(sprint.sprint_key)}
                    />
                  )}
                </BenchTargetRow>
              );
            })}
            {sprintChoices.length === 0 && (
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

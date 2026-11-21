import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { api, ApiError } from '@/services/api';
import { isTaskConflict, type SprintProposal } from '@/services/api/tasks';
import type { Task } from '@/types';
import { BoardRequestForm } from './BoardRequestForm';
import { useBoardRequest } from './useBoardRequest';
import { useBoardRefresh, type BoardProject } from './useBoard';

export function SprintProposalModal({
  title,
  projects,
  isAll,
  tasks,
  memberId,
  onClose,
}: {
  title: string;
  projects: BoardProject[];
  isAll: boolean;
  tasks: Task[];
  memberId: number;
  onClose: () => void;
}) {
  const [projectId, setProjectId] = useState(isAll ? '' : String(projects[0].project.id));
  const [proposal, setProposal] = useState<SprintProposal>();
  const [stale, setStale] = useState(false);
  const { run, busy, error } = useBoardRequest(
    'Could not save or load the sprint proposal. Try again.',
  );
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const selected = projects.find(({ project }) => String(project.id) === projectId);
  const taskTitles = new Map(
    tasks
      .filter((task) => task.projectId === selected?.project.id)
      .map(({ id, title }) => [id, title]),
  );
  const preview = async (id: number) => {
    setProposal(await api.tasks.createSprintProposal(id));
    setStale(false);
  };

  const submit = () =>
    void run(async () => {
      if (!selected) return;
      const id = selected.project.id;
      const refreshSprintBoard = () => refresh(id, { sprints: true });
      if (!proposal || stale) {
        try {
          await preview(id);
        } catch (error) {
          if (isTaskConflict(error)) await refreshSprintBoard();
          throw error;
        }
        return;
      }

      try {
        await api.tasks.applySprintProposal(id, proposal.proposal_id, {
          sprints: proposal.sprints.map((sprint) =>
            sprint.sprint_id === null ? { ...sprint, name: sprint.name.trim() } : sprint,
          ),
          assignments: proposal.assignments,
        });
      } catch (error) {
        if (!isTaskConflict(error)) throw error;
        setStale(true);
        await refreshSprintBoard();
        try {
          await preview(id);
        } catch {
          throw new ApiError('The sprint proposal expired. Load a new preview to continue.');
        }
        throw new ApiError('The sprint proposal changed. Review the new preview before applying.');
      }
      await refreshSprintBoard();
      showToast('Sprint assignments applied.', 'success');
      onClose();
    });

  const editSprint = (key: string, field: 'name' | 'start_date' | 'end_date', value: string) => {
    setProposal(
      (current) =>
        current && {
          ...current,
          sprints: current.sprints.map((sprint) =>
            sprint.sprint_key === key ? { ...sprint, [field]: value } : sprint,
          ),
        },
    );
  };
  const changeAssignment = (id: number, key: string) => {
    setProposal(
      (current) =>
        current && {
          ...current,
          assignments: current.assignments.map((assignment) =>
            assignment.task_id === id ? { ...assignment, sprint_key: key || null } : assignment,
          ),
        },
    );
  };
  const invalid = proposal?.sprints.some(
    (sprint) =>
      sprint.sprint_id === null &&
      (!sprint.name.trim() ||
        !sprint.start_date ||
        !sprint.end_date ||
        sprint.end_date < sprint.start_date),
  );

  return (
    <BoardRequestForm
      busy={busy}
      error={error}
      title={title}
      icon="layers"
      action={
        stale ? 'Load new preview' : proposal ? 'Apply sprint proposal' : 'Preview sprint proposal'
      }
      disabled={!selected || Boolean(proposal && !stale && invalid)}
      onClose={onClose}
      onSubmit={submit}
    >
      <label className="flex flex-col gap-1">
        <span className="field-label">Project</span>
        <select
          required
          disabled={Boolean(proposal)}
          value={selected ? projectId : ''}
          onChange={(event) => setProjectId(event.target.value)}
        >
          <option value="" disabled>
            Select a project
          </option>
          {projects.map(({ project }) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      {proposal && !stale && (
        <>
          {proposal.sprints.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="field-label">Sprints</legend>
              {proposal.sprints.map((sprint, index) =>
                sprint.sprint_id === null ? (
                  <div
                    className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2"
                    key={sprint.sprint_key}
                  >
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="field-label">New sprint {index + 1} name</span>
                      <input
                        type="text"
                        required
                        value={sprint.name}
                        onChange={(event) =>
                          editSprint(sprint.sprint_key, 'name', event.target.value)
                        }
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="field-label">Start date</span>
                      <input
                        type="date"
                        required
                        value={sprint.start_date}
                        onChange={(event) =>
                          editSprint(sprint.sprint_key, 'start_date', event.target.value)
                        }
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="field-label">End date</span>
                      <input
                        type="date"
                        required
                        min={sprint.start_date || undefined}
                        value={sprint.end_date}
                        onChange={(event) =>
                          editSprint(sprint.sprint_key, 'end_date', event.target.value)
                        }
                      />
                    </label>
                    {sprint.end_date && sprint.start_date > sprint.end_date && (
                      <p className="form-error sm:col-span-2">
                        End date must be on or after the start date.
                      </p>
                    )}
                  </div>
                ) : (
                  <p key={sprint.sprint_key} className="text-sm text-ink-secondary">
                    {sprint.name} ({sprint.start_date} to {sprint.end_date})
                  </p>
                ),
              )}
            </fieldset>
          )}
          {proposal.assignments.length ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="field-label">Tasks without a sprint</legend>
              {proposal.assignments.map(({ task_id, sprint_key }) => (
                <label className="flex flex-col gap-1" key={task_id}>
                  <span className="field-label">
                    {taskTitles.get(task_id) ?? `Task ${task_id}`}
                  </span>
                  <select
                    value={sprint_key ?? ''}
                    onChange={(event) => changeAssignment(task_id, event.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {proposal.sprints.map((sprint) => (
                      <option key={sprint.sprint_key} value={sprint.sprint_key}>
                        {sprint.name || 'Unnamed sprint'}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="text-sm text-muted">There are no tasks to assign to a sprint.</p>
          )}
        </>
      )}
    </BoardRequestForm>
  );
}

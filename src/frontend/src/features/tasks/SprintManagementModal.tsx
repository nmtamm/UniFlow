import { useState } from 'react';
import { Button, Icon } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import {
  isTaskConflict,
  sprintManagementEnabled,
  sprintProposalEnabled,
} from '@/services/api/tasks';
import type { Task } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { BoardRequestForm } from './BoardRequestForm';
import { SprintProposalPanel } from './SprintProposalPanel';
import { NewPurposeModal, NewSprintModal, SprintManagementPreview } from './SprintSetupModals';
import { useBoardRefresh, type BoardProject } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import { useSprintProposal } from './useSprintProposal';
import './sprintManagement.css';

type Mode = 'manual' | 'auto';

function isUnassigned(task: Task, projectId: number | undefined) {
  return task.projectId === projectId && !task.isPersonal && task.sprint_id == null;
}

export function SprintManagementModal({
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
  const [mode, setMode] = useState<Mode>('manual');
  const [setupView, setSetupView] = useState<'sprint' | 'purpose'>();
  const [projectId, setProjectId] = useState(isAll ? '' : String(projects[0].project.id));
  const [sprintId, setSprintId] = useState('');
  const [checked, setChecked] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const manual = useBoardRequest('Could not assign the tasks. Try again.');
  const auto = useSprintProposal(memberId, onClose);
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const manualEnabled = sprintManagementEnabled();
  const autoEnabled = sprintProposalEnabled();
  const selected = projects.find(({ project }) => String(project.id) === projectId);
  const sprint = selected?.sprints.find(({ id }) => String(id) === sprintId);
  const unassigned = tasks.filter((task) => isUnassigned(task, selected?.project.id));
  const searchTerm = search.trim().toLowerCase();
  const visible = unassigned.filter(({ title }) => title.toLowerCase().includes(searchTerm));
  const checkedIds = new Set(checked);
  const taskIds = unassigned.filter(({ id }) => checkedIds.has(id)).map(({ id }) => id);
  const allVisibleChecked = visible.length > 0 && visible.every(({ id }) => checkedIds.has(id));
  const proposedCount = auto.proposal?.assignments.filter(
    ({ sprint_key }) => sprint_key !== null,
  ).length;
  const invalidProposal = auto.proposal?.sprints.some(
    (item) =>
      item.sprint_id === null &&
      (!item.name.trim() || !item.start_date || !item.end_date || item.end_date < item.start_date),
  );

  const changeProject = (id: string) => {
    setProjectId(id);
    setSprintId('');
    setChecked([]);
    setSearch('');
    manual.clearError();
    auto.reset();
    if (mode === 'auto' && autoEnabled && tasks.some((task) => isUnassigned(task, Number(id)))) {
      auto.generate(Number(id));
    }
  };

  const changeMode = (next: Mode) => {
    if (mode === next) return;
    setMode(next);
    if (
      next === 'auto' &&
      autoEnabled &&
      selected &&
      unassigned.length &&
      !auto.proposal &&
      !auto.error
    ) {
      auto.generate(selected.project.id);
    }
  };

  const toggleVisible = () => {
    const visibleIds = new Set(visible.map(({ id }) => id));
    setChecked(
      allVisibleChecked
        ? checked.filter((id) => !visibleIds.has(id))
        : [...new Set([...checked, ...visibleIds])],
    );
  };

  const assignManually = () =>
    void manual.run(async () => {
      if (!selected || !sprint || !taskIds.length) return;
      const id = selected.project.id;
      try {
        await api.tasks.assignTasksToSprint(id, { sprint_id: sprint.id, task_ids: taskIds });
      } catch (error) {
        if (isTaskConflict(error)) {
          auto.reset();
          await refresh(id, { sprints: true, taskIds });
        }
        throw error;
      }
      await refresh(id, { taskIds });
      setChecked([]);
      auto.reset();
      showToast('Sprint assignments saved.', 'success');
    });

  if (selected && setupView) {
    const setup = {
      project: selected.project,
      memberId,
      enabled: manualEnabled,
      onClose: () => setSetupView(undefined),
    };
    return setupView === 'purpose' ? (
      <NewPurposeModal {...setup} />
    ) : (
      <NewSprintModal
        {...setup}
        onCreated={(id) => {
          setSprintId(String(id));
          auto.reset();
          setSetupView(undefined);
        }}
      />
    );
  }

  const isAuto = mode === 'auto';
  const action = !isAuto
    ? 'Assign selected tasks'
    : auto.proposal
      ? 'Apply sprint proposal'
      : 'Generate proposal';
  const disabled = isAuto
    ? !selected ||
      !autoEnabled ||
      (auto.proposal ? !proposedCount || Boolean(invalidProposal) : unassigned.length === 0)
    : !manualEnabled || !selected || !sprint || !taskIds.length;

  const submit = () => {
    if (!isAuto) {
      assignManually();
    } else if (selected) {
      if (auto.proposal) auto.apply(selected.project.id);
      else auto.generate(selected.project.id);
    }
  };

  return (
    <BoardRequestForm
      title={title}
      icon="layers"
      className="sprint-management sprint-planning"
      maxWidth={840}
      action={action}
      busy={manual.busy || auto.busy}
      error={isAuto ? auto.error : manual.error}
      disabled={disabled}
      onClose={onClose}
      onSubmit={submit}
      footerNote={
        <p className="sprint-planning-footer-note" aria-live="polite">
          {isAuto
            ? auto.proposal && (
                <>
                  <strong>{proposedCount}</strong> of {auto.proposal.assignments.length} tasks
                  proposed
                </>
              )
            : selected && (
                <>
                  <strong>{taskIds.length}</strong> of {unassigned.length} tasks selected
                </>
              )}
        </p>
      }
    >
      <div className="sprint-planning-toolbar">
        <label className="sprint-planning-field">
          <span className="field-label">Project</span>
          <select
            value={selected ? projectId : ''}
            disabled={!isAll}
            onChange={(e) => changeProject(e.target.value)}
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
        <div className="sprint-planning-modes" role="group" aria-label="Assignment method">
          <button type="button" aria-pressed={!isAuto} onClick={() => changeMode('manual')}>
            <Icon name="sliders" /> Manual assign
          </button>
          <button type="button" aria-pressed={isAuto} onClick={() => changeMode('auto')}>
            <Icon name="sparkles" /> Auto assign
          </button>
        </div>
      </div>

      {!selected ? (
        <p className="sprint-planning-empty">
          Select a project to see the tasks available for assignment.
        </p>
      ) : isAuto ? (
        <SprintProposalPanel
          proposal={auto.proposal}
          enabled={autoEnabled}
          busy={auto.busy}
          hasTasks={unassigned.length > 0}
          tasks={unassigned}
          editSprint={auto.editSprint}
          changeAssignment={auto.changeAssignment}
        />
      ) : (
        <>
          {!manualEnabled && <SprintManagementPreview />}
          <div className="sprint-planning-columns sprint-planning-manual">
            <section className="sprint-planning-panel" aria-label="Sprint destination">
              <header className="sprint-planning-panel-header">
                <h3>Destination</h3>
                <p>Assign all selected tasks to this sprint.</p>
              </header>
              <div className="sprint-planning-destination">
                <label className="sprint-planning-field">
                  <span className="field-label">Target sprint</span>
                  <select
                    disabled={!selected.sprints.length}
                    value={sprint?.id ?? ''}
                    onChange={(e) => setSprintId(e.target.value)}
                  >
                    <option value="" disabled>
                      {selected.sprints.length ? 'Select a sprint' : 'No sprints yet'}
                    </option>
                    {selected.sprints.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sprint-planning-tools">
                  <Button icon="plus" onClick={() => setSetupView('sprint')}>
                    New sprint
                  </Button>
                </div>
              </div>
            </section>

            <section className="sprint-planning-panel" aria-label="Tasks without a sprint">
              <header className="sprint-planning-panel-header">
                <h3>Tasks without a sprint</h3>
                {unassigned.length > 0 && (
                  <div className="sprint-planning-search">
                    <label className="sprint-planning-field">
                      <span className="sr-only">Search tasks</span>
                      <input
                        type="search"
                        placeholder="Search tasks"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.preventDefault();
                        }}
                      />
                    </label>
                    <Button disabled={!visible.length} onClick={toggleVisible}>
                      {allVisibleChecked ? 'Clear shown' : 'Select all shown'}
                    </Button>
                  </div>
                )}
              </header>
              <div className="sprint-planning-rows">
                {visible.length ? (
                  visible.map(({ id, title, status }) => (
                    <label className="sprint-planning-task" key={id}>
                      <input
                        type="checkbox"
                        checked={checkedIds.has(id)}
                        aria-describedby={`sprint-task-status-${id}`}
                        onChange={(event) => {
                          const isChecked = event.target.checked;
                          setChecked((ids) =>
                            isChecked ? [...ids, id] : ids.filter((item) => item !== id),
                          );
                        }}
                      />
                      <span>{title}</span>
                      <span
                        className="sprint-planning-task-status"
                        id={`sprint-task-status-${id}`}
                        aria-hidden="true"
                      >
                        {TASK_STATUS_LABEL[status]}
                      </span>
                    </label>
                  ))
                ) : (
                  <p className="sprint-planning-empty">
                    {unassigned.length
                      ? 'No tasks match your search.'
                      : 'There are no tasks without a sprint in this project.'}
                  </p>
                )}
              </div>
            </section>
          </div>
          <aside
            aria-label="Project setup"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-clay-card px-3.5 py-3"
          >
            <div>
              <h3 className="text-sm font-bold text-ink">Purpose labels</h3>
              <p className="text-xs text-ink-secondary">
                Categorize project tasks, such as QA or Backend, for Group by Purpose on the board.
              </p>
            </div>
            <Button icon="plus" onClick={() => setSetupView('purpose')}>
              New purpose
            </Button>
          </aside>
        </>
      )}
    </BoardRequestForm>
  );
}

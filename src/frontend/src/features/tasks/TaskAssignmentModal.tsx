import { useState } from 'react';
import { Button, Icon } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import {
  isTaskConflict,
  purposeAssignmentEnabled,
  purposeProposalEnabled,
  sprintManagementEnabled,
  sprintProposalEnabled,
} from '@/services/api/tasks';
import type { Task } from '@/types';
import { TASK_STATUS_LABEL } from '@/utils/task';
import { BoardRequestForm } from './BoardRequestForm';
import { PurposeProposalPanel } from './PurposeProposalPanel';
import { SprintProposalPanel } from './SprintProposalPanel';
import { NewPurposeModal, NewSprintModal, SprintManagementPreview } from './SprintSetupModals';
import { useBoardRefresh, type BoardProject } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import { usePurposeProposal, useSprintProposal } from './useAssignmentProposal';
import './sprintManagement.css';

type Mode = 'manual' | 'auto';
type AssignmentType = 'sprint' | 'purpose';

type AssignmentDraft = { destination: string; checked: number[]; search: string };
const EMPTY_DRAFT: AssignmentDraft = { destination: '', checked: [], search: '' };

function isUnassigned(task: Task, projectId: number | undefined, type: AssignmentType) {
  return (
    task.projectId === projectId &&
    !task.isPersonal &&
    (type === 'sprint' ? task.sprint_id == null : task.purpose_id == null)
  );
}

export function TaskAssignmentModal({
  projects,
  isAll,
  tasks,
  memberId,
  onClose,
}: {
  projects: BoardProject[];
  isAll: boolean;
  tasks: Task[];
  memberId: number;
  onClose: () => void;
}) {
  const [type, setType] = useState<AssignmentType>('sprint');
  const [modes, setModes] = useState<Record<AssignmentType, Mode>>({
    sprint: 'manual',
    purpose: 'manual',
  });
  const mode = modes[type];
  const [setupView, setSetupView] = useState<AssignmentType>();
  const [projectId, setProjectId] = useState(isAll ? '' : String(projects[0].project.id));
  const [drafts, setDrafts] = useState({ sprint: EMPTY_DRAFT, purpose: EMPTY_DRAFT });
  const { destination, checked, search } = drafts[type];
  const updateDraft = (update: Partial<AssignmentDraft>) =>
    setDrafts((previous) => ({ ...previous, [type]: { ...previous[type], ...update } }));
  const manual = useBoardRequest('Could not assign the tasks. Try again.');
  const sprintAuto = useSprintProposal(memberId, onClose);
  const purposeAuto = usePurposeProposal(memberId, onClose);
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const setupEnabled = sprintManagementEnabled();
  const isPurpose = type === 'purpose';
  const manualEnabled = isPurpose ? purposeAssignmentEnabled() : setupEnabled;
  const auto = isPurpose ? purposeAuto : sprintAuto;
  const autoEnabled = isPurpose ? purposeProposalEnabled() : sprintProposalEnabled();
  const selected = projects.find(({ project }) => String(project.id) === projectId);
  const targets = isPurpose
    ? (selected?.purposes ?? []).map(({ id, description }) => ({ id, label: description }))
    : (selected?.sprints ?? []).map(({ id, name }) => ({ id, label: name }));
  const target = targets.find(({ id }) => String(id) === destination);
  const unassigned = tasks.filter((task) => isUnassigned(task, selected?.project.id, type));
  const searchTerm = search.trim().toLowerCase();
  const visible = unassigned.filter(({ title }) => title.toLowerCase().includes(searchTerm));
  const checkedIds = new Set(checked);
  const taskIds = unassigned.filter(({ id }) => checkedIds.has(id)).map(({ id }) => id);
  const allVisibleChecked = visible.length > 0 && visible.every(({ id }) => checkedIds.has(id));
  const proposedCount = isPurpose
    ? purposeAuto.proposal?.assignments.filter(({ purpose_key }) => purpose_key !== null).length
    : sprintAuto.proposal?.assignments.filter(({ sprint_key }) => sprint_key !== null).length;
  const invalidProposal = isPurpose
    ? purposeAuto.proposal?.purposes.some(
        ({ purpose_id, purpose_key, description }) =>
          purpose_id === null &&
          !description.trim() &&
          purposeAuto.proposal?.assignments.some(
            (assignment) => assignment.purpose_key === purpose_key,
          ),
      )
    : sprintAuto.proposal?.sprints.some(
        (item) =>
          item.sprint_id === null &&
          (!item.name.trim() ||
            !item.start_date ||
            !item.end_date ||
            item.end_date < item.start_date),
      );

  const canGenerate = (projectId: number, kind: AssignmentType) =>
    (kind === 'purpose' ? purposeProposalEnabled() : sprintProposalEnabled()) &&
    tasks.some((task) => isUnassigned(task, projectId, kind));

  const changeProject = (id: string) => {
    setProjectId(id);
    setDrafts({ sprint: EMPTY_DRAFT, purpose: EMPTY_DRAFT });
    manual.clearError();
    sprintAuto.reset();
    purposeAuto.reset();
    if (mode === 'auto' && canGenerate(Number(id), type)) auto.generate(Number(id));
  };

  const generateIfNeeded = (kind: AssignmentType) => {
    const request = kind === 'purpose' ? purposeAuto : sprintAuto;
    if (!request.proposal && !request.error && selected && canGenerate(selected.project.id, kind)) {
      request.generate(selected.project.id);
    }
  };

  const changeType = (next: AssignmentType) => {
    if (next === type) return;
    setType(next);
    manual.clearError();
    if (modes[next] === 'auto') generateIfNeeded(next);
  };

  const changeMode = (next: Mode) => {
    if (mode === next) return;
    setModes((previous) => ({ ...previous, [type]: next }));
    if (next === 'auto') generateIfNeeded(type);
  };

  const toggleVisible = () => {
    const visibleIds = new Set(visible.map(({ id }) => id));
    updateDraft({
      checked: allVisibleChecked
        ? checked.filter((id) => !visibleIds.has(id))
        : [...new Set([...checked, ...visibleIds])],
    });
  };

  const assignManually = () =>
    void manual.run(async () => {
      if (!selected || !target || !taskIds.length) return;
      const id = selected.project.id;
      try {
        if (isPurpose) {
          await api.tasks.assignTasksToPurpose(id, { purpose_id: target.id, task_ids: taskIds });
        } else {
          await api.tasks.assignTasksToSprint(id, { sprint_id: target.id, task_ids: taskIds });
        }
      } catch (error) {
        if (isTaskConflict(error)) {
          auto.reset();
          await refresh(id, { purposes: isPurpose, sprints: !isPurpose, taskIds });
        }
        throw error;
      }
      await refresh(id, { taskIds });
      updateDraft({ checked: [] });
      auto.reset();
      showToast(isPurpose ? 'Purpose assignments saved.' : 'Sprint assignments saved.', 'success');
    });

  if (selected && setupView) {
    const setup = {
      project: selected.project,
      memberId,
      enabled: setupEnabled,
      onClose: () => setSetupView(undefined),
    };
    const onCreated = (id: number) => {
      updateDraft({ destination: String(id) });
      auto.reset();
      setSetupView(undefined);
    };
    return setupView === 'purpose' ? (
      <NewPurposeModal {...setup} onCreated={onCreated} />
    ) : (
      <NewSprintModal {...setup} onCreated={onCreated} />
    );
  }

  const isAuto = mode === 'auto';
  const action = !isAuto
    ? isPurpose
      ? 'Assign purpose'
      : 'Assign sprint'
    : auto.proposal
      ? `Apply ${type} proposal`
      : 'Generate proposal';
  const disabled = isAuto
    ? !selected ||
      !autoEnabled ||
      (auto.proposal
        ? !proposedCount || Boolean(invalidProposal)
        : !canGenerate(selected.project.id, type))
    : !manualEnabled || !selected || !target || !taskIds.length;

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
      title="Assign tasks"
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
      <div className="task-assignment-choices" role="group" aria-label="Assign tasks by">
        <button type="button" aria-pressed={!isPurpose} onClick={() => changeType('sprint')}>
          <Icon name="layers" size={19} />
          <span>
            <strong>Sprint</strong>
            <small>Schedule tasks into a sprint</small>
          </span>
        </button>
        <button type="button" aria-pressed={isPurpose} onClick={() => changeType('purpose')}>
          <Icon name="tag" size={19} />
          <span>
            <strong>Purpose</strong>
            <small>Group tasks by a label such as QA or Backend</small>
          </span>
        </button>
      </div>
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
        isPurpose ? (
          <PurposeProposalPanel
            proposal={purposeAuto.proposal}
            enabled={autoEnabled}
            busy={purposeAuto.busy}
            tasks={unassigned}
            editPurpose={purposeAuto.editPurpose}
            onChange={purposeAuto.changeAssignment}
          />
        ) : (
          <SprintProposalPanel
            proposal={sprintAuto.proposal}
            enabled={autoEnabled}
            busy={sprintAuto.busy}
            hasTasks={unassigned.length > 0}
            tasks={unassigned}
            editSprint={sprintAuto.editSprint}
            changeAssignment={sprintAuto.changeAssignment}
          />
        )
      ) : (
        <>
          {!manualEnabled && (
            <SprintManagementPreview message="Task assignments can’t be saved yet." />
          )}
          <div className="sprint-planning-columns sprint-planning-manual">
            <section className="sprint-planning-panel" aria-label="Assignment destination">
              <header className="sprint-planning-panel-header">
                <h3>{isPurpose ? 'Purpose label' : 'Destination sprint'}</h3>
              </header>
              <div className="sprint-planning-destination">
                <label className="sprint-planning-field">
                  <span className="sr-only">{isPurpose ? 'Target purpose' : 'Target sprint'}</span>
                  <select
                    disabled={!targets.length}
                    value={target?.id ?? ''}
                    onChange={(e) => updateDraft({ destination: e.target.value })}
                  >
                    <option value="" disabled>
                      {targets.length ? `Select a ${type}` : `No ${type}s yet`}
                    </option>
                    {targets.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sprint-planning-tools">
                  <Button icon="plus" onClick={() => setSetupView(type)}>
                    New {type}
                  </Button>
                </div>
              </div>
            </section>

            <section className="sprint-planning-panel" aria-label={`Tasks without a ${type}`}>
              <header className="sprint-planning-panel-header">
                <h3>Tasks without a {type}</h3>
                {unassigned.length > 0 && (
                  <div className="sprint-planning-search">
                    <label className="sprint-planning-field">
                      <span className="sr-only">Search tasks</span>
                      <input
                        type="search"
                        placeholder="Search tasks"
                        value={search}
                        onChange={(e) => updateDraft({ search: e.target.value })}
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
                        aria-describedby={`assignment-task-status-${id}`}
                        onChange={(event) => {
                          const isChecked = event.target.checked;
                          updateDraft({
                            checked: isChecked
                              ? [...checked, id]
                              : checked.filter((item) => item !== id),
                          });
                        }}
                      />
                      <span>{title}</span>
                      <span
                        className="sprint-planning-task-status"
                        id={`assignment-task-status-${id}`}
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
                      : `There are no tasks without a ${type} in this project.`}
                  </p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </BoardRequestForm>
  );
}

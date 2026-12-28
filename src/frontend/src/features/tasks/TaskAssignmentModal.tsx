import { useEffect, useRef, useState } from 'react';
import { useAiActivity } from '@/hooks/useAiActivity';
import { Button, Icon, Select } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import { purposeProposalEnabled, sprintProposalEnabled } from '@/services/api/autoDivision';
import {
  isTaskConflict,
  purposeAssignmentEnabled,
  sprintManagementEnabled,
} from '@/services/api/tasks';
import type { Task } from '@/types';
import { BoardRequestForm } from './BoardRequestForm';
import { PurposeProposalPanel } from './PurposeProposalPanel';
import { SprintProposalPanel } from './SprintProposalPanel';
import { benchLoad, day, isCurrentWindow } from './logic';
import { BenchFrame, BenchPile, BenchTargetRow, BenchTargets, BenchTaskRow } from './organizeBench';
import { NewPurposeModal, NewSprintModal, SprintManagementPreview } from './SprintSetupModals';
import { useBoardRefresh, type BoardProject } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import { usePurposeProposal, useSprintProposal } from './useAssignmentProposal';
import './sprintManagement.css';
import { useSession } from "@/hooks/useSession";

type Mode = 'manual' | 'auto';
type AssignmentType = 'sprint' | 'purpose';

type AssignmentDraft = {
  destination: string;
  checked: number[];
  search: string;
  /** Filters the destination list, the way `search` filters the pile. */
  targetSearch: string;
};
const EMPTY_DRAFT: AssignmentDraft = {
  destination: '',
  checked: [],
  search: '',
  targetSearch: '',
};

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
  const [mode, setMode] = useState<Mode>('manual');
  const [setupView, setSetupView] = useState<AssignmentType>();
  const [removeTarget, setRemoveTarget] = useState<string>();
  const removal = useBoardRequest('Could not remove this suggestion. Try again.');
  const [editTarget, setEditTarget] = useState<string>();
  const [projectId, setProjectId] = useState(isAll ? '' : String(projects[0].project.id));
  const [drafts, setDrafts] = useState({ sprint: EMPTY_DRAFT, purpose: EMPTY_DRAFT });
  const { destination, checked, search, targetSearch } = drafts[type];
  const updateDraft = (update: Partial<AssignmentDraft>) =>
    setDrafts((previous) => ({ ...previous, [type]: { ...previous[type], ...update } }));
  const manual = useBoardRequest('Could not assign the tasks. Try again.');
  const sprintTasks = tasks.filter((task) => isUnassigned(task, Number(projectId), 'sprint'));
  const purposeTasks = tasks.filter((task) => isUnassigned(task, Number(projectId), 'purpose'));
  const sprintAuto = useSprintProposal(memberId, Number(projectId), onClose);
  const purposeAuto = usePurposeProposal(memberId, Number(projectId), onClose);
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const setupEnabled = sprintManagementEnabled();
  const isPurpose = type === 'purpose';
  const manualEnabled = isPurpose ? purposeAssignmentEnabled() : setupEnabled;
  const auto = isPurpose ? purposeAuto : sprintAuto;
  const autoEnabled = isPurpose ? purposeProposalEnabled() : sprintProposalEnabled();
  const isAuto = mode === 'auto';
  const activity = useAiActivity(Number(projectId), type);
  const recovered = useRef(activity.job);
  useEffect(() => {
    const previous = recovered.current;
    if (previous && !activity.job && auto.busy) return;
    if (previous && !activity.job && previous.kind === type &&
        previous.projectId === Number(projectId) && isAuto) {
      auto.load(previous.projectId);
    }
    recovered.current = activity.job;
  }, [activity.job, auto, isAuto, projectId, type]);
  const generating = Boolean(activity.job) || auto.generating;
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }
  const selected = projects.find(({ project }) => String(project.id) === projectId);
  const held = (destinationId: number) =>
    tasks.filter(
      (task) =>
        task.projectId === selected?.project.id &&
        !task.isPersonal &&
        (isPurpose ? task.purpose_id : task.sprint_id) === destinationId,
    ).length;
  const targets = isPurpose
    ? (selected?.purposes ?? []).map(({ id, description }) => ({
      id,
      label: description,
      window: '',
      current: false,
    }))
    : (selected?.sprints ?? []).map(({ id, name, start_date, end_date }) => ({
      id,
      label: name,
      window: [day(start_date), day(end_date)].filter(Boolean).join(' – '),
      current: isCurrentWindow(start_date, end_date),
    }));
  const target = targets.find(({ id }) => String(id) === destination);
  const destinations = targets.map((item) => ({ ...item, load: held(item.id) }));
  const targetTerm = targetSearch.trim().toLowerCase();
  const visibleTargets = targets.filter(({ label }) => label.toLowerCase().includes(targetTerm));
  const unassigned = isPurpose ? purposeTasks : sprintTasks;
  const searchTerm = search.trim().toLowerCase();
  const visible = unassigned.filter(({ title }) => title.toLowerCase().includes(searchTerm));
  const checkedIds = new Set(checked);
  const taskIds = unassigned.filter(({ id }) => checkedIds.has(id)).map(({ id }) => id);
  const allVisibleChecked = visible.length > 0 && visible.every(({ id }) => checkedIds.has(id));
  const proposedCount = isPurpose
    ? purposeAuto.proposal?.assignments.filter(({ purpose_key }) => purpose_key !== null).length
    : sprintAuto.proposal?.assignments.filter(({ sprint_key }) => sprint_key !== null).length;
  const hasTemporaryGroups = isPurpose
    ? purposeAuto.proposal?.purposes.some((item) => item.is_proposed === true)
    : sprintAuto.proposal?.sprints.some((item) => item.is_proposed === true);
  const invalidProposal = isPurpose
    ? purposeAuto.proposal?.purposes.some(
      ({ is_proposed, purpose_key, description }) =>
        is_proposed === true &&
        !description.trim() &&
        purposeAuto.proposal?.assignments.some(
          (assignment) => assignment.purpose_key === purpose_key,
        ),
    )
    : sprintAuto.proposal?.sprints.some(
      (item) =>
        item.is_proposed === true &&
        (!item.name.trim() ||
          !item.start_date ||
          !item.end_date ||
          item.end_date < item.start_date) &&
        sprintAuto.proposal?.assignments.some(({ sprint_key }) => sprint_key === item.sprint_key),
    );

  const changeProject = (id: string) => {
    setProjectId(id);
    setDrafts({ sprint: EMPTY_DRAFT, purpose: EMPTY_DRAFT });
    manual.clearError();
    sprintAuto.reset();
    purposeAuto.reset();
    if (mode === 'auto' && id && autoEnabled) auto.load(Number(id));
  };

  const changeType = (next: AssignmentType) => {
    if (next === type) return;
    setType(next);
    manual.clearError();
    if (mode === 'auto' && selected) {
      if (next === 'purpose' && purposeProposalEnabled()) purposeAuto.load(selected.project.id);
      if (next === 'sprint' && sprintProposalEnabled()) sprintAuto.load(selected.project.id);
    }
  };

  const changeMode = (next: Mode) => {
    if (mode === next) return;
    setMode(next);
    if (next === 'auto' && selected && autoEnabled) auto.load(selected.project.id);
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
          await api.tasks.assignTasksToPurpose(userId, id, { purpose_id: target.id, task_ids: taskIds });
        } else {
          await api.tasks.assignTasksToSprint(userId, id, { sprint_id: target.id, task_ids: taskIds });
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

  if (selected && removeTarget) {
    const name = isPurpose
      ? purposeAuto.proposal?.purposes.find(
          (item) => item.purpose_key === removeTarget && item.is_proposed === true,
        )?.description
      : sprintAuto.proposal?.sprints.find(
          (item) => item.sprint_key === removeTarget && item.is_proposed === true,
        )?.name;
    const count = (isPurpose
      ? purposeAuto.proposal?.assignments.filter((row) => row.purpose_key === removeTarget)
      : sprintAuto.proposal?.assignments.filter((row) => row.sprint_key === removeTarget)
    )?.length ?? 0;
    const close = () => {
      removal.clearError();
      setRemoveTarget(undefined);
    };
    if (name !== undefined) {
      return (
        <BoardRequestForm
          title={`Remove ${type}?`}
          icon="trash"
          action={`Remove ${type}`}
          destructive
          busy={removal.busy}
          busyLabel="Removing&hellip;"
          error={removal.error}
          onClose={close}
          onSubmit={() => void removal.run(async () => {
            if (isPurpose) await purposeAuto.removePurpose(removeTarget);
            else await sprintAuto.removeSprint(removeTarget);
            close();
          })}
        >
          <p>Remove &ldquo;{name.trim() || `Unnamed ${type}`}&rdquo; from this proposal?</p>
          {count > 0 && (
            <p>{count} {count === 1 ? 'task' : 'tasks'} will return to Needs a suggestion. No tasks will be deleted.</p>
          )}
        </BoardRequestForm>
      );
    }
  }

  if (selected && editTarget) {
    const setup = {
      project: selected.project,
      memberId,
      enabled: autoEnabled,
      onClose: () => setEditTarget(undefined),
    };
    if (isPurpose) {
      const purpose = purposeAuto.proposal?.purposes.find(
        (item) => item.purpose_key === editTarget && item.is_proposed === true,
      );
      if (purpose) {
        return (
          <NewPurposeModal
            {...setup}
            edit={{
              initial: purpose.description,
              onUpdate: (value) => purposeAuto.editPurpose(editTarget, value),
            }}
          />
        );
      }
    } else {
      const sprint = sprintAuto.proposal?.sprints.find(
        (item) => item.sprint_key === editTarget && item.is_proposed === true,
      );
      if (sprint) {
        return (
          <NewSprintModal
            {...setup}
            edit={{
              initial: sprint,
              onUpdate: (value) => sprintAuto.editSprint(editTarget, value),
            }}
          />
        );
      }
    }
  }

  const visiblePendingIds = new Set(
    unassigned.filter(({ id }) => auto.pendingTaskIds.has(id)).map(({ id }) => id),
  );
  const hasUnavailableTasks = visiblePendingIds.size !== auto.pendingTaskIds.size;
  const action = isAuto
    ? `Apply ${type} suggestions`
    : isPurpose
      ? 'Tag with purpose'
      : 'Move to sprint';
  const disabled = isAuto
    ? generating || hasUnavailableTasks || auto.saving || !selected || !autoEnabled || !auto.loaded || (!proposedCount && !hasTemporaryGroups) || Boolean(invalidProposal)
    : !manualEnabled || !selected || !target || !taskIds.length;

  const submit = () => {
    if (!isAuto) {
      assignManually();
    } else if (selected) auto.apply(selected.project.id);
  };

  const queue = {
    enabled: autoEnabled,
    generating,
    saving: auto.saving || activity.checking || Boolean(activity.job),
    loading: auto.busy && !auto.loaded,
    loadFailed: !auto.loaded && Boolean(auto.error),
    pendingTaskIds: visiblePendingIds,
    newTaskIds: auto.newTaskIds,
    remainingCount: auto.remainingCount,
    applyAction: (
      <Button type="submit" size="sm" variant="primary" disabled={disabled}>
        {action}
      </Button>
    ),
    onGenerate: () => {
      if (selected && autoEnabled && !activity.checking && !generating) auto.generate(selected.project.id);
    },
    onReload: () => {
      if (selected && autoEnabled) auto.load(selected.project.id);
    },
  };

  const waiting = {
    sprint: sprintTasks.length,
    purpose: purposeTasks.length,
  };

  /** One sentence saying what the action button will do, or what is still missing. */
  const footerLine = () => {
    if (!selected) return 'Pick a project to see what still needs sorting.';
    if (isAuto) return '';
    if (!targets.length) return '';
    if (!taskIds.length) return 'Tick the tasks you want to sort.';
    const count = `${taskIds.length} ${taskIds.length === 1 ? 'task' : 'tasks'}`;
    if (!target)
      return `${count} ticked. Choose where ${taskIds.length === 1 ? 'it goes' : 'they go'}.`;
    return isPurpose ? `Tag ${count} as ${target.label}.` : `Move ${count} into ${target.label}.`;
  };

  /** The bench's tab bar: it decides how the two compartments relate. */
  const modePill = (
    <div className="sprint-planning-modes" role="group" aria-label="How to organize">
      <button type="button" disabled={auto.saving} aria-pressed={!isAuto} onClick={() => changeMode('manual')}>
        <Icon name="sliders" /> Choose manually
      </button>
      <button type="button" disabled={auto.saving} aria-pressed={isAuto} onClick={() => changeMode('auto')}>
        <Icon name="sparkles" /> Suggest with AI
      </button>
    </div>
  );
  const note = footerLine();

  return (
    <BoardRequestForm
      title="Organize tasks"
      subtitle={isAll ? undefined : selected?.project.name}
      icon="layers"
      className="sprint-management sprint-planning"
      maxWidth={880}
      action={isAuto ? undefined : action}
      busy={manual.busy || auto.busy}
      closeDisabled={manual.busy || auto.busy || auto.saving}
      error={isAuto ? auto.error : manual.error}
      disabled={disabled}
      onClose={onClose}
      onSubmit={submit}
      footerNote={
        note ? (
          <p className="sprint-planning-footer-note" aria-live="polite">
            {note}
          </p>
        ) : undefined
      }
    >
      <div className="organize-head">
        {isAll && (
          <div className="sprint-planning-field">
            <span id="organize-project-label" className="field-label">
              Project
            </span>
            <Select
              disabled={auto.saving}
              ariaLabelledBy="organize-project-label"
              value={selected ? projectId : ''}
              placeholder="Select a project"
              onValueChange={changeProject}
              options={projects.map(({ project }) => ({
                value: String(project.id),
                label: project.name,
              }))}
            />
          </div>
        )}

        <div className="organize-axis" role="group" aria-label="Organize tasks by">
          <button
            type="button"
            disabled={auto.saving}
            className="organize-axis-option"
            data-axis="sprint"
            aria-pressed={!isPurpose}
            onClick={() => changeType('sprint')}
          >
            <Icon name="calendarRange" size={17} />
            <span className="organize-axis-name">Sprints</span>
            {selected && (
              <span className="organize-axis-count">
                {waiting.sprint ? waiting.sprint : <Icon name="check" size={13} />}
              </span>
            )}
          </button>
          <button
            type="button"
            disabled={auto.saving}
            className="organize-axis-option"
            data-axis="purpose"
            aria-pressed={isPurpose}
            onClick={() => changeType('purpose')}
          >
            <Icon name="tag" size={17} />
            <span className="organize-axis-name">Purposes</span>
            {selected && (
              <span className="organize-axis-count">
                {waiting.purpose ? waiting.purpose : <Icon name="check" size={13} />}
              </span>
            )}
          </button>
        </div>
      </div>

      {!manualEnabled && !isAuto && selected && (
        <SprintManagementPreview message="Task assignments can’t be saved yet." />
      )}
      {auto.saving && <p role="status" className="text-sm text-muted">Saving&hellip;</p>}
      {isAuto && hasUnavailableTasks && (
        <p role="alert" className="form-error">
          Some suggested tasks are unavailable. Refresh the board before applying suggestions.
        </p>
      )}
      {isAuto && auto.applyNotPersisted && (
        <p
          role="status"
          className="rounded-lg border border-amber-border bg-amber-light px-3 py-2 text-sm text-amber-ink"
        >
          Assignments were not saved to the database. Your draft is still available for review.
        </p>
      )}
      <BenchFrame modes={modePill}>
        {!selected ? (
          <p className="organize-blank">Select a project to start.</p>
        ) : isAuto ? (
          isPurpose ? (
            <PurposeProposalPanel
              proposal={purposeAuto.proposal}
              queue={queue}
              tasks={unassigned}
              members={selected.members}
              destinations={destinations}
              projectPurposes={selected.purposes}
              editPurpose={setEditTarget}
              removePurpose={setRemoveTarget}
              onChange={purposeAuto.changeAssignment}
            />
          ) : (
            <SprintProposalPanel
              proposal={sprintAuto.proposal}
              queue={queue}
              tasks={unassigned}
              members={selected.members}
              destinations={destinations}
              projectSprints={selected.sprints}
              editSprint={setEditTarget}
              removeSprint={setRemoveTarget}
              changeAssignment={sprintAuto.changeAssignment}
            />
          )
        ) : (
          <>
            <BenchPile
              label={`Tasks without a ${type}`}
              heading="Unsorted"
              count={unassigned.length}
              tools={
                unassigned.length > 0 && (
                  <div className="organize-pile-tools">
                    <label className="organize-search">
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
                    <Button variant="ghost" disabled={!visible.length} onClick={toggleVisible}>
                      {allVisibleChecked ? 'Clear shown' : 'Select all shown'}
                    </Button>
                  </div>
                )
              }
            >
              {visible.length ? (
                visible.map((task) => (
                  <BenchTaskRow
                    key={task.id}
                    task={task}
                    members={selected.members}
                    selected={checkedIds.has(task.id)}
                    describedBy={`assignment-task-status-${task.id}`}
                    lead={
                      <input
                        type="checkbox"
                        checked={checkedIds.has(task.id)}
                        aria-describedby={`assignment-task-status-${task.id}`}
                        onChange={(event) => {
                          const isChecked = event.target.checked;
                          updateDraft({
                            checked: isChecked
                              ? [...checked, task.id]
                              : checked.filter((item) => item !== task.id),
                          });
                        }}
                      />
                    }
                  />
                ))
              ) : (
                <p className="organize-blank">
                  {unassigned.length
                    ? `Nothing matches “${search.trim()}”.`
                    : `Nothing left to sort.`}
                </p>
              )}
            </BenchPile>
            <BenchTargets
              heading={isPurpose ? 'Tag them as' : 'Put them in'}
              headingId="organize-targets-head"
              count={targets.length || undefined}
              tools={
                targets.length > 0 && (
                  <label className="organize-search">
                    <span className="sr-only">Filter {type}s</span>
                    <input
                      type="search"
                      placeholder={`Filter ${type}s`}
                      value={targetSearch}
                      onChange={(e) => updateDraft({ targetSearch: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.preventDefault();
                      }}
                    />
                  </label>
                )
              }
              foot={
                <div className="organize-target-add">
                  <Button
                    icon="plus"
                    variant={targets.length ? 'ghost' : 'primary'}
                    block
                    onClick={() => setSetupView(type)}
                  >
                    New {type}
                  </Button>
                </div>
              }
            >
              {visibleTargets.length ? (
                <div
                  className="organize-target-list"
                  role="radiogroup"
                  aria-labelledby="organize-targets-head"
                >
                  {visibleTargets.map(({ id, label, window, current }) => (
                    <BenchTargetRow
                      key={id}
                      selected={String(id) === destination}
                      lead={
                        <input
                          type="radio"
                          name="organize-destination"
                          value={id}
                          checked={String(id) === destination}
                          onChange={() => updateDraft({ destination: String(id) })}
                        />
                      }
                      name={label}
                      meta={
                        <>
                          {window && <span>{window}</span>}
                          <span>{benchLoad(held(id))}</span>
                          {current && <span className="organize-target-now">Current</span>}
                        </>
                      }
                    />
                  ))}
                </div>
              ) : (
                <p className="organize-blank">
                  {!targets.length
                    ? isPurpose
                      ? 'No purposes yet.'
                      : 'No sprints yet.'
                    : `Nothing matches “${targetSearch.trim()}”.`}
                </p>
              )}
            </BenchTargets>
          </>
        )}
      </BenchFrame>
    </BoardRequestForm>
  );
}

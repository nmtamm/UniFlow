import { useState } from 'react';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import type { Project } from '@/types';
import { BoardRequestForm } from './BoardRequestForm';
import { useBoardRefresh } from './useBoard';
import { useBoardRequest } from './useBoardRequest';

type SetupProps = {
  project: Project;
  memberId: number;
  enabled: boolean;
  onClose: () => void;
};

export function SprintManagementPreview() {
  return (
    <p
      className="rounded-lg border border-amber-border bg-amber-light px-3 py-2 text-sm text-amber-ink"
      role="status"
    >
      Preview only. Sprint and purpose changes can’t be saved yet.
    </p>
  );
}

export function NewSprintModal({
  project,
  memberId,
  enabled,
  onClose,
  onCreated,
}: SetupProps & { onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const { run, busy, error } = useBoardRequest('Could not create the sprint. Try again.');
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const invalidRange = Boolean(start && end && end < start);

  const submit = () =>
    void run(async () => {
      const id = await api.tasks.createSprint(project.id, {
        name: name.trim(),
        description: description.trim(),
        start_date: start,
        end_date: end,
      });
      await refresh(project.id, { sprints: true });
      showToast('Sprint created.', 'success');
      onCreated(id);
    });

  return (
    <BoardRequestForm
      title="New sprint"
      subtitle={project.name}
      icon="layers"
      className="sprint-management"
      action="Create sprint"
      cancelLabel="Back"
      busy={busy}
      error={error}
      disabled={!enabled || !name.trim() || !start || !end || invalidRange}
      onClose={onClose}
      onSubmit={submit}
    >
      {!enabled && <SprintManagementPreview />}
      <label className="flex flex-col gap-1">
        <span className="field-label">Sprint name</span>
        <input
          type="text"
          value={name}
          maxLength={100}
          required
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="field-label">Start date</span>
          <input type="date" value={start} required onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="field-label">End date</span>
          <input
            type="date"
            value={end}
            min={start || undefined}
            required
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>
      {invalidRange && <p className="form-error">End date must be on or after the start date.</p>}
      <label className="flex flex-col gap-1">
        <span className="field-label">Description (optional)</span>
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
    </BoardRequestForm>
  );
}

export function NewPurposeModal({ project, memberId, enabled, onClose }: SetupProps) {
  const [description, setDescription] = useState('');
  const { run, busy, error } = useBoardRequest('Could not create the purpose. Try again.');
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();

  const submit = () =>
    void run(async () => {
      await api.tasks.createPurpose(project.id, { description: description.trim() });
      await refresh(project.id, { purposes: true });
      showToast('Purpose created. You can now select it when creating a project task.', 'success');
      onClose();
    });

  return (
    <BoardRequestForm
      title="New purpose"
      subtitle={project.name}
      icon="plus"
      className="sprint-management"
      action="Create purpose"
      cancelLabel="Back"
      busy={busy}
      error={error}
      disabled={!enabled || !description.trim()}
      onClose={onClose}
      onSubmit={submit}
    >
      {!enabled && <SprintManagementPreview />}
      <p className="text-sm text-ink-secondary">
        Choose a label such as QA or Backend. It appears under Group by Purpose once a visible
        project task uses it.
      </p>
      <label className="flex flex-col gap-1">
        <span className="field-label">Purpose description</span>
        <textarea
          rows={3}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
    </BoardRequestForm>
  );
}

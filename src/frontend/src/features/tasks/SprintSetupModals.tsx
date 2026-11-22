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

function SetupNameField({
  label,
  value,
  maxLength,
  onChange,
}: {
  label: string;
  value: string;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="field-label">{label}</span>
      <input
        type="text"
        value={value}
        maxLength={maxLength}
        required
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function SprintManagementPreview({ message }: { message: string }) {
  return (
    <p
      className="rounded-lg border border-amber-border bg-amber-light px-3 py-2 text-sm text-amber-ink"
      role="status"
    >
      Preview only. {message}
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
      {!enabled && <SprintManagementPreview message="Sprint creation is unavailable." />}
      <SetupNameField label="Sprint name" value={name} maxLength={100} onChange={setName} />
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

export function NewPurposeModal({
  project,
  memberId,
  enabled,
  onClose,
  onCreated,
}: SetupProps & { onCreated: (id: number) => void }) {
  const [name, setName] = useState('');
  const { run, busy, error } = useBoardRequest('Could not create the purpose. Try again.');
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();

  const submit = () =>
    void run(async () => {
      const id = await api.tasks.createPurpose(project.id, { description: name.trim() });
      await refresh(project.id, { purposes: true });
      showToast('Purpose created and selected for assignment.', 'success');
      onCreated(id);
    });

  return (
    <BoardRequestForm
      title="New purpose"
      subtitle={project.name}
      icon="tag"
      className="sprint-management"
      action="Create purpose"
      cancelLabel="Back"
      busy={busy}
      error={error}
      disabled={!enabled || !name.trim()}
      onClose={onClose}
      onSubmit={submit}
    >
      {!enabled && <SprintManagementPreview message="Purpose creation is unavailable." />}
      <SetupNameField label="Purpose name" value={name} onChange={setName} />
    </BoardRequestForm>
  );
}

import { useId, useState } from 'react';
import { Select } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, type SprintProposalDraft } from '@/services/api';
import type { Project } from '@/types';
import { BoardRequestForm } from './BoardRequestForm';
import { useBoardRefresh } from './useBoard';
import { useBoardRequest } from './useBoardRequest';
import { useSession } from "@/hooks/useSession";

type SetupProps = {
  project: Project;
  memberId: number;
  enabled: boolean;
  onClose: () => void;
};

export type SprintSetupValues = Pick<
  SprintProposalDraft['sprints'][number],
  'name' | 'description' | 'start_date' | 'end_date'
>;

type SetupAction<T> =
  | { onCreated: (id: number) => void; edit?: never }
  | { onCreated?: never; edit: { initial: T; onUpdate: (value: T) => Promise<void> } };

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
  projects,
  memberId,
  enabled,
  onClose,
  onCreated,
  edit,
}: SetupProps & { projects?: Project[] } & SetupAction<SprintSetupValues>) {
  const fieldId = useId();
  const projectChoices = projects && projects.length > 0 ? projects : [project];
  const [selectedProjectId, setSelectedProjectId] = useState(project.id);
  const targetProject =
    projectChoices.find(({ id }) => id === selectedProjectId) ?? projectChoices[0];
  const [name, setName] = useState(edit?.initial.name ?? '');
  const [description, setDescription] = useState(edit?.initial.description ?? '');
  const [start, setStart] = useState(edit?.initial.start_date.slice(0, 10) ?? '');
  const [end, setEnd] = useState(edit?.initial.end_date.slice(0, 10) ?? '');
  const { run, busy, error } = useBoardRequest(edit ? 'Could not save changes. Try again.' : 'Could not create the sprint. Try again.');
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const invalidRange = Boolean(start && end && end < start);
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }

  const submit = () => {
    const values = {
      name: name.trim(),
      description: description.trim(),
      start_date: start,
      end_date: end,
    };
    if (edit) {
      void run(async () => {
        await edit.onUpdate(values);
        onClose();
      });
      return;
    }
    void run(async () => {
      const id = await api.tasks.createSprint(userId, targetProject.id, values);
      await refresh(targetProject.id, { sprints: true });
      showToast('Sprint created.', 'success');
      onCreated(id);
    });
  };

  return (
    <BoardRequestForm
      title={edit ? 'Edit sprint' : 'New sprint'}
      subtitle={projectChoices.length > 1 ? undefined : targetProject.name}
      icon="layers"
      className="sprint-management"
      action={edit ? 'Update sprint' : 'Create sprint'}
      cancelLabel="Back"
      busy={busy}
      busyLabel={edit ? 'Saving\u2026' : undefined}
      error={error}
      disabled={!enabled || !name.trim() || !start || !end || invalidRange}
      onClose={onClose}
      onSubmit={submit}
    >
      {!enabled && <SprintManagementPreview message="Sprint creation is unavailable." />}
      {projectChoices.length > 1 && (
        <div className="flex flex-col gap-1">
          <span id={`${fieldId}-project-label`} className="field-label">
            Target Project
          </span>
          <Select
            id={`${fieldId}-project`}
            ariaLabelledBy={`${fieldId}-project-label`}
            value={String(targetProject.id)}
            onValueChange={(value) => setSelectedProjectId(Number(value))}
            options={projectChoices.map((item) => ({
              value: String(item.id),
              label: item.name,
            }))}
          />
        </div>
      )}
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
  edit,
}: SetupProps & SetupAction<string>) {
  const [name, setName] = useState(edit?.initial ?? '');
  const { run, busy, error } = useBoardRequest(edit ? 'Could not save changes. Try again.' : 'Could not create the purpose. Try again.');
  const refresh = useBoardRefresh(memberId);
  const showToast = useToast();
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }
  const submit = () => {
    if (edit) {
      void run(async () => {
        await edit.onUpdate(name.trim());
        onClose();
      });
      return;
    }
    void run(async () => {
      const id = await api.tasks.createPurpose(userId, project.id, { description: name.trim() });
      await refresh(project.id, { purposes: true });
      showToast('Purpose created and selected for assignment.', 'success');
      onCreated(id);
    });
  };

  return (
    <BoardRequestForm
      title={edit ? 'Edit purpose' : 'New purpose'}
      subtitle={project.name}
      icon="tag"
      className="sprint-management"
      action={edit ? 'Update purpose' : 'Create purpose'}
      cancelLabel="Back"
      busy={busy}
      busyLabel={edit ? 'Saving\u2026' : undefined}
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

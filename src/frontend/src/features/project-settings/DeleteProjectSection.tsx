import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/modals';
import { Button, ConfirmPhrase, Icon } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { deleteProjectError } from '@/services/api/projectSettings';
import type { ProjectSettings } from '@/types';
import { useDeleteProject } from './useProjectSettings';
import { useSession } from "@/hooks/useSession";
/** What the person loses, named with this project's own numbers. */
function consequences(settings: ProjectSettings): string[] {
  const channel = settings.channel
    ? `${settings.platform} channel ${settings.channel}`
    : settings.platform;
  const people = settings.memberCount === 1 ? '1 member' : `${settings.memberCount} members`;
  return [
    `Every task, sprint and review in ${settings.name} is erased for all ${people}.`,
    `UniFlow stops reading the connected ${channel}. Messages already read are dropped with the project.`,
    'Chat summaries, reminders and notifications from this project are removed.',
  ];
}

/** Danger zone: deleting the project needs its exact name typed back. */
export function DeleteProjectSection({
  settings,
  preview,
}: {
  settings: ProjectSettings;
  preview: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="settings-danger" aria-labelledby="delete-project-title">
      <div className="settings-danger-text">
        <h2 id="delete-project-title">
          <Icon name="alertTriangle" size={15} aria-hidden="true" /> Delete project
        </h2>
        <p>
          {preview
            ? 'Try the deletion flow. In preview the project comes back when you reload.'
            : 'Permanently remove this project and everything the team tracked in it. This cannot be undone.'}
        </p>
      </div>
      <Button variant="red" icon="trash" onClick={() => setOpen(true)}>
        Delete project
      </Button>
      {open && <DeleteProjectModal settings={settings} onClose={() => setOpen(false)} />}
    </section>
  );
}

function DeleteProjectModal({
  settings,
  onClose,
}: {
  settings: ProjectSettings;
  onClose: () => void;
}) {
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }

  const remove = useDeleteProject(userId, settings.projectId);
  const navigate = useNavigate();
  const showToast = useToast();
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const confirmed = typed.trim() === settings.name;
  const busy = remove.isPending;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!confirmed || busy) return;
    // Resetting the project scope can unmount this dialog before per-call callbacks run.
    try {
      await remove.mutateAsync();
    } catch (error) {
      setFailure(deleteProjectError(error));
      return;
    }
    showToast(`Deleted ${settings.name}.`, 'success');
    onClose();
    navigate('/dashboard');
  };

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      icon="trash"
      iconStyle="red"
      title={`Delete ${settings.name}?`}
      subtitle="This deletes the project for everyone on it."
      maxWidth={480}
      footerAlign="end"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Keep this project
          </Button>
          <Button
            type="submit"
            form="delete-project-form"
            variant="red"
            icon={busy ? 'loader' : 'trash'}
            spinning={busy}
            disabled={!confirmed || busy}
          >
            {busy ? 'Deleting…' : 'Delete permanently'}
          </Button>
        </>
      }
    >
      <form
        id="delete-project-form"
        className="settings-danger-form"
        onSubmit={onSubmit}
        noValidate
      >
        <ul className="settings-consequences">
          {consequences(settings).map((line) => (
            <li key={line}>
              <Icon name="alert" size={13} aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
        {failure && (
          <div className="setting-error" role="alert">
            {failure}
          </div>
        )}
        <ConfirmPhrase
          id="delete-project-name"
          label="project name"
          phrase={settings.name}
          value={typed}
          disabled={busy}
          onChange={(next) => {
            setTyped(next);
            setFailure(null);
          }}
        />
      </form>
    </Modal>
  );
}

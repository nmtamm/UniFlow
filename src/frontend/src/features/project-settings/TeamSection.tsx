import { useState, type SubmitEvent } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button, Tag } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { settingsError } from '@/services/api/projectSettings';
import type { ProjectSettingsMember } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import { SettingCard } from './SettingCard';
import { isAddableUsername } from './logic';
import {
  useAddProjectMember,
  useProjectSettingsMembers,
  useRemoveProjectMember,
} from './useProjectSettings';

const displayName = (member: ProjectSettingsMember) => member.fullName ?? member.username;

export function TeamSection({ projectId }: { projectId: number }) {
  const members = useProjectSettingsMembers(projectId);
  const add = useAddProjectMember(projectId);
  const showToast = useToast();
  const [username, setUsername] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ProjectSettingsMember | null>(null);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const wanted = username.trim();
    if (!isAddableUsername(wanted)) {
      return setProblem('Enter the username of an existing UniFlow account.');
    }
    setProblem(null);
    add.mutate(wanted, {
      onSuccess: (member) => {
        setUsername('');
        showToast(`${displayName(member)} joined the project.`, 'success');
      },
      onError: (error) => setProblem(settingsError(error, 'Could not add that person.')),
    });
  };

  const list = members.data ?? [];

  return (
    <SettingCard
      title="Team"
      help={[
        'Add a teammate using their existing UniFlow username.',
        'Membership changes take effect immediately.',
        'Removing someone leaves their completed tasks in place and unassigns their open tasks.',
      ]}
      aside={
        members.data && (
          <span className="setting-count">
            {list.length} {list.length === 1 ? 'member' : 'members'}
          </span>
        )
      }
    >
      <form className="team-add" onSubmit={submit} noValidate>
        <label className="setting-label" htmlFor="team-add-username">
          UniFlow username
        </label>
        <div className="team-add-row">
          <input
            id="team-add-username"
            type="text"
            autoComplete="off"
            placeholder="Enter a username"
            value={username}
            disabled={add.isPending}
            aria-invalid={Boolean(problem) || undefined}
            aria-describedby={problem ? 'team-add-error' : undefined}
            onChange={(event) => {
              setUsername(event.target.value);
              setProblem(null);
            }}
          />
          <Button
            type="submit"
            variant="ghost"
            size="md"
            disabled={add.isPending || !username.trim()}
          >
            {add.isPending ? 'Adding…' : 'Add member'}
          </Button>
        </div>
        {problem && (
          <p id="team-add-error" className="setting-error" role="alert">
            {problem}
          </p>
        )}
      </form>

      {members.isPending ? (
        <p role="status" className="setting-hint">
          Loading the team…
        </p>
      ) : members.isError ? (
        <p className="setting-error" role="alert">
          {settingsError(members.error, 'Could not load the team.')}{' '}
          <Button variant="link" onClick={() => void members.refetch()}>
            Try again
          </Button>
        </p>
      ) : list.length === 0 ? (
        <p className="setting-hint">Add a teammate by username to start assigning them tasks.</p>
      ) : (
        <ul className="team-list">
          {list.map((member) => (
            <li key={member.userId} className="team-row">
              <Avatar
                member={{
                  name: member.username,
                  initials: initialsFor(displayName(member)),
                  avatarColor: avatarColorFor(member.username),
                }}
                size="md"
              />
              <div className="team-identity">
                <span className="team-name">{displayName(member)}</span>
                <span className="team-username">{member.username}</span>
              </div>
              {member.role === 'manager' ? (
                <Tag tone="klein">Manager</Tag>
              ) : (
                <Button
                  variant="link"
                  size="sm"
                  className="team-remove"
                  onClick={() => setRemoving(member)}
                  aria-label={`Remove ${displayName(member)}`}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {removing && (
        <RemoveMemberDialog
          projectId={projectId}
          member={removing}
          onClose={() => setRemoving(null)}
        />
      )}
    </SettingCard>
  );
}

function RemoveMemberDialog({
  projectId,
  member,
  onClose,
}: {
  projectId: number;
  member: ProjectSettingsMember;
  onClose: () => void;
}) {
  const remove = useRemoveProjectMember(projectId);
  const showToast = useToast();
  const name = displayName(member);

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={remove.isPending}
      icon="users"
      iconStyle="red"
      maxWidth={420}
      title={`Remove ${name}?`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            variant="red"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(member.userId, {
                onSuccess: () => {
                  showToast(`${name} was removed from the project.`, 'success');
                  onClose();
                },
              })
            }
          >
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
        </>
      }
    >
      <p className="setting-hint">
        {name} will lose access to this board. Their finished tasks stay on the board. Any open task
        becomes unassigned.
      </p>
      {remove.error && (
        <p className="setting-error" role="alert">
          {settingsError(remove.error, `Could not remove ${name}. Try again.`)}
        </p>
      )}
    </Modal>
  );
}

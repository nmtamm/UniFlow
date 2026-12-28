import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button, Tag } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import { settingsError } from '@/services/api/projectSettings';
import type { Platform, ProjectSettingsMember, SocialAccount } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import { DiscordRoleModal } from '@/features/projects';
import { SettingCard } from './SettingCard';
import {
  useAddProjectMembers,
  usePendingInvitations,
  useProjectSettingsMembers,
  useRemoveProjectMember,
} from './useProjectSettings';
const displayName = (member: ProjectSettingsMember) => member.fullName ?? member.username;

function TeamRow({ member, children }: { member: ProjectSettingsMember; children: ReactNode }) {
  return (
    <li className="team-row">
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
      {children}
    </li>
  );
}

export function TeamSection({ userId, projectId, platform }: { userId: number, projectId: number; platform: Platform }) {
  const members = useProjectSettingsMembers(userId, projectId);
  const invitations = usePendingInvitations(userId, projectId);
  const add = useAddProjectMembers(userId, projectId);
  const showToast = useToast();
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ProjectSettingsMember | null>(null);
  const [platformMembers, setPlatformMembers] = useState<SocialAccount[]>([]);
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [fetchingPlatformMembers, setFetchingPlatformMembers] = useState(false);

  const beginAdd = async () => {
    if (members.isPending || fetchingPlatformMembers || add.isPending)
      return;
    setProblem(null);
    setFetchingPlatformMembers(true);
    try {
      const foundMembers = await api.projectSettings.listPlatformMembers(userId, projectId);
      setPlatformMembers(foundMembers);
      setShowMemberModal(true);
    } catch (error) {
      setProblem(settingsError(error, 'Could not retrieve members from this project’s platform.'));
    } finally {
      setFetchingPlatformMembers(false);
    }
  };

  const list = members.data ?? [];
  const activeIds = new Set(list.map((member) => member.userId));
  const pending = (invitations.data ?? []).filter((member) => !activeIds.has(member.userId));
  const existingAccountIds = [...list, ...pending].map((member) => member.messagingAccountId);

  const confirmAdd = async (
    selected: SocialAccount[],
    usernames: Record<string, string>,
  ) => {
    const assignments = selected.map((member) => ({
      username: usernames[member.id].trim(),
      messagingAccountId: member.id,
    }));
    try {
      await add.mutateAsync(assignments);
      showToast(
        `${assignments.length} ${assignments.length === 1 ? 'invitation' : 'invitations'} sent.`,
        'success',
      );
    } catch (error) {
      throw new Error(settingsError(error, 'Could not send invitations. Try again.'));
    }
  };

  return (
    <SettingCard
      title="Team"
      help={[
        platform === 'Discord'
          ? 'Invite people from the connected Discord server.'
          : 'Invite current administrators from the connected Telegram group.',
        'Each person must match an existing UniFlow username.',
        'Invited members join after accepting in Notifications.',
        'Removing someone also permanently deletes all of their project tasks, regardless of status.',
      ]}
      aside={
        members.data && (
          <span className="setting-count">
            {list.length} {list.length === 1 ? 'member' : 'members'}
          </span>
        )
      }
    >
      <div className="team-add">
        <Button
          variant="ghost"
          size="md"
          disabled={
            members.isPending || invitations.isPending || fetchingPlatformMembers || add.isPending
          }
          onClick={() => void beginAdd()}
        >
          {fetchingPlatformMembers ? 'Loading platform members…' : 'Invite member'}
        </Button>
        {platform === 'Telegram' && (
          <p className="setting-hint" role="note">
            Only current Telegram group administrators are available to add.
          </p>
        )}
        {problem && (
          <p className="setting-error" role="alert">
            {problem}
          </p>
        )}
      </div>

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
        <p className="setting-hint">No members have been added to this project yet.</p>
      ) : (
        <ul className="team-list">
          {list.map((member) => (
            <TeamRow key={member.userId} member={member}>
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
            </TeamRow>
          ))}
        </ul>
      )}

      {invitations.isError && (
        <p className="setting-error" role="alert">
          Could not load pending invitations.{' '}
          <Button variant="link" onClick={() => void invitations.refetch()}>Try again</Button>
        </p>
      )}
      {pending.length > 0 && (
        <ul className="team-list" aria-label="Pending invitations">
          {pending.map((member) => (
            <TeamRow key={member.userId} member={member}>
              <Tag tone="amber" dot>Pending invitation</Tag>
            </TeamRow>
          ))}
        </ul>
      )}
      {removing && (
        <RemoveMemberDialog
          userId={userId}
          projectId={projectId}
          member={removing}
          onClose={() => setRemoving(null)}
        />
      )}
      {showMemberModal && (
        <DiscordRoleModal
          serverName={platform === 'Telegram' ? 'this Telegram group' : 'this Discord server'}
          platform={platform.toLowerCase()}
          prefetchedMembers={platformMembers}
          existingAccountIds={existingAccountIds}
          isSaving={add.isPending}
          searchUsernames={api.projectSettings.searchUsernames}
          onClose={() => setShowMemberModal(false)}
          onConfirm={(selected, _roles, usernames) => confirmAdd(selected, usernames)}
        />
      )}
    </SettingCard>
  );
}

function RemoveMemberDialog({
  userId,
  projectId,
  member,
  onClose,
}: {
  userId: number;
  projectId: number;
  member: ProjectSettingsMember;
  onClose: () => void;
}) {
  const remove = useRemoveProjectMember(userId, projectId);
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
        {name} will lose access to this board. All of their project tasks will be permanently
        deleted, regardless of status.
      </p>
      {remove.error && (
        <p className="setting-error" role="alert">
          {settingsError(remove.error, `Could not remove ${name}. Try again.`)}
        </p>
      )}
    </Modal>
  );
}

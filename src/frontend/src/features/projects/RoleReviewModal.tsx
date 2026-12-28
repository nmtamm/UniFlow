import axios from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { Modal } from '@/components/modals';
import { Button, Icon, Tag } from '@/components/ui';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { queryKeys } from '@/services/api';
import { addProject } from '@/services/api/projects';
import type { BackendRole, ProjectMember, SocialAccount } from '@/types';
import { initialsFor } from '@/utils/account';
import './projectConfirmation.css';

interface RoleReviewModalProps {
  serverName?: string;
  serverID: string;
  platform: string;
  members: SocialAccount[];
  usernames: Record<string, string>;
  roles: Record<string, BackendRole>;
  onBack: () => void;
  onConfirm?: () => void | Promise<void>;
  onComplete: () => void;
  saveToExistingProject?: boolean;
  isSaving?: boolean;
}

export function RoleReviewModal({
  serverName,
  serverID,
  platform,
  members,
  usernames,
  roles,
  onBack,
  onConfirm,
  onComplete,
  saveToExistingProject = false,
  isSaving = false,
}: RoleReviewModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitInFlight = useRef(false);
  const teamHeadingId = useId();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const busy = isSaving || submitting;
  const isTelegram = platform.toLowerCase() === 'telegram';
  const projectName = serverName?.trim() || (isTelegram ? 'Unknown Group' : 'Unknown Server');
  const memberCount = `${members.length} ${members.length === 1 ? 'member' : 'members'}`;
  const isManager = (member: SocialAccount) => roles[member.id].name.toLowerCase() === 'manager';
  const reviewMembers = [...members].sort((a, b) => Number(isManager(b)) - Number(isManager(a)));
  const manager = members.find(isManager);
  const managerMismatch =
    !saveToExistingProject &&
    session &&
    manager &&
    usernames[manager.id].trim() !== session.member.name;
  const submitLabel = saveToExistingProject ? 'Send invitations' : 'Add project';
  const pendingLabel = saveToExistingProject ? 'Sending invitations…' : 'Adding project…';

  function back() {
    if (!isSaving && !submitInFlight.current) onBack();
  }

  async function confirm() {
    if (isSaving || submitInFlight.current) return;
    submitInFlight.current = true;
    setSubmitting(true);
    setError(null);

    try {
      if (saveToExistingProject) {
        if (!onConfirm) {
          throw new Error('The project-member save handler is unavailable.');
        }
        await onConfirm();
      } else {
        const userId = session?.member.id;
        if (!userId) {
          throw new Error('Your session has expired. Sign in again to add the project.');
        }
        const assignments: ProjectMember[] = members.map((member) => ({
          user_name: usernames[member.id].trim(),
          messaging_account_id: String(member.id),
          role: roles[member.id].id,
        }));
        await addProject(serverID, projectName, platform, assignments, userId);
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        showToast(
          members.length > 1
            ? `"${projectName}" created and invitations sent.`
            : `"${projectName}" created.`,
          'success',
        );
      }
      onComplete();
    } catch (saveError) {
      const fallbackMessage = saveToExistingProject
        ? 'Could not save these member assignments.'
        : 'Could not add this project. Try again.';
      const detail = axios.isAxiosError(saveError) ? saveError.response?.data?.detail : undefined;
      setError(
        typeof detail === 'string'
          ? detail
          : saveError instanceof Error
            ? saveError.message
            : fallbackMessage,
      );
    } finally {
      submitInFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={back}
      closeDisabled={busy}
      className={saveToExistingProject ? undefined : 'project-confirmation'}
      icon={saveToExistingProject ? 'users' : 'plus'}
      iconStyle={saveToExistingProject ? 'solid' : 'soft'}
      title={saveToExistingProject ? 'Review member assignments' : 'Confirm new project'}
      subtitle={
        saveToExistingProject
          ? 'Please review the usernames and project roles before confirming.'
          : 'Assign yourself as Manager. Members join after accepting their invitations in Notifications.'
      }
      maxWidth={saveToExistingProject ? 680 : 620}
      footer={
        saveToExistingProject ? (
          <>
            <Button onClick={back} disabled={busy}>
              ← Back to edit
            </Button>
            <Button variant="dark" disabled={busy} onClick={() => void confirm()}>
              {busy ? pendingLabel : submitLabel}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" size="sm" icon="chevronLeft" onClick={back} disabled={busy}>
              Back to edit
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={busy ? 'loader' : 'plus'}
              spinning={busy}
              disabled={busy || Boolean(managerMismatch)}
              onClick={() => void confirm()}
            >
              {busy ? pendingLabel : submitLabel}
            </Button>
          </>
        )
      }
    >
      {managerMismatch && (
        <p className="project-confirmation-error" role="alert">
          <Icon name="alert" size={16} />
          Assign your UniFlow account ({session.member.name}) as Manager. Go back to edit the roles.
        </p>
      )}
      {error && (
        <p
          className={saveToExistingProject ? 'form-error' : 'project-confirmation-error'}
          role="alert"
        >
          {!saveToExistingProject && <Icon name="alert" size={16} />}
          {error}
        </p>
      )}
      {saveToExistingProject ? (
        <div className="stack">
          <div className="check-item done">
            <span className="check-bullet">✓</span>
            <div>
              <strong>Ready for confirmation!</strong>
              <div className="text-sm text-muted">
                {memberCount} will receive {members.length === 1 ? 'an invitation' : 'invitations'}{' '}
                to join the project.
              </div>
            </div>
          </div>
          <div className="stack-sm">
            {members.map((member) => (
              <div key={member.id} className="participant-row">
                <div>
                  <div className="participant-name">{usernames[member.id]}</div>
                  <div className="text-sm text-muted">@{member.name ?? 'Unknown'}</div>
                </div>
                <span className="role-badge">{roles[member.id].name}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="project-confirmation-source">
            <div className="project-confirmation-platform-icon">
              <Icon name={isTelegram ? 'chat' : 'server'} size={23} />
            </div>
            <div>
              <p>{isTelegram ? 'Telegram group' : 'Discord server'}</p>
              <h3>{projectName}</h3>
            </div>
          </div>

          <section className="project-confirmation-team" aria-labelledby={teamHeadingId}>
            <div className="project-confirmation-team-heading">
              <h3 id={teamHeadingId}>Project team</h3>
              <span>{memberCount}</span>
            </div>
            <ul className="project-confirmation-members" role="list">
              {reviewMembers.map((member) => {
                const username = usernames[member.id];
                const role = roles[member.id].name;
                const manager = isManager(member);
                return (
                  <li key={member.id} className="project-confirmation-member">
                    <span className="project-confirmation-initials" aria-hidden="true">
                      {initialsFor(member.name || username)}
                    </span>
                    <div className="project-confirmation-identity">
                      <span>{username}</span>
                      {member.name && <span>@{member.name}</span>}
                    </div>
                    <Tag tone={manager ? 'klein' : 'ghost'} className="project-confirmation-role">
                      {manager && <Icon name="shieldCheck" size={13} />}
                      {role.charAt(0).toUpperCase() + role.slice(1)}
                    </Tag>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </Modal>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { Modal } from '@/components/modals';
import { Avatar, Button, Icon, Mascot } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import type { AppNotification } from '@/types';
import { avatarColorFor, initialsFor } from '@/utils/account';
import { cn } from '@/utils/cn';
import { InvitationActions } from './InvitationActions';
import { invitationSentLabel, parseInvitation } from './logic';
import { useNotifications } from './useNotifications';

/**
 * Announces each unread invitation once per signed-in session, even outside the active project.
 * Selecting an invitation in the inbox or the drawer opens the same pop-up again.
 */
export function InvitationPrompt() {
  const { modal, drawerOpen, openModal, closeModal } = useModals();
  const { data, isError } = useNotifications();
  const shown = useRef(new Set<number>());
  const pending = useMemo(
    () => data?.filter((item) => item.invitationStatus === 'pending') ?? [],
    [data],
  );
  const visible =
    modal?.id === 'projectInvitations'
      ? pending.filter((item) => modal.notificationIds.includes(item.id))
      : [];

  useEffect(() => {
    if (!data) {
      // Nothing to show, and an unseen open dialog would keep every other prompt waiting.
      if (isError && modal?.id === 'projectInvitations') closeModal();
      return;
    }
    if (modal?.id === 'projectInvitations') {
      for (const id of modal.notificationIds) shown.current.add(id);
      if (!pending.some((item) => modal.notificationIds.includes(item.id))) closeModal();
      return;
    }
    if (modal || drawerOpen) return;
    const notificationIds = pending
      .filter((item) => item.unread && !shown.current.has(item.id))
      .map((item) => item.id);
    if (!notificationIds.length) return;
    openModal({ id: 'projectInvitations', notificationIds });
  }, [data, isError, pending, modal, drawerOpen, openModal, closeModal]);

  if (modal?.id !== 'projectInvitations' || !visible.length) return null;

  // Follows what the pop-up opened with, so answering one of several does not reshape it.
  if (modal.notificationIds.length > 1) {
    return (
      <Modal
        open
        onClose={closeModal}
        hideCloseButton
        className="invitation-modal"
        icon="users"
        maxWidth={580}
        title="Project invitations"
        badge={<span className="checkin-count">{visible.length} waiting</span>}
        footerAlign="end"
        footer={
          <Button variant="ghost" size="sm" onClick={closeModal}>
            Review later
          </Button>
        }
      >
        <ul className="invitation-list">
          {visible.map((item) => (
            <InvitationRow key={item.id} item={item} />
          ))}
        </ul>
      </Modal>
    );
  }

  const [item] = visible;
  const names = parseInvitation(item.body);
  if (!item.project_id || !item.user_id) {
    console.error('Invitation missing project or user ID', item);
    return null;
  }
  return (
    <Modal
      open
      onClose={closeModal}
      hideCloseButton
      className="invitation-modal is-single"
      icon="users"
      maxWidth={500}
      title="Project invitation"
      footer={
        <>
          <Button variant="outline" size="sm" className="invitation-later" onClick={closeModal}>
            Review later
          </Button>
          <InvitationActions
            userId={item.user_id}
            projectId={item.project_id}
            status="pending"
            primaryLast
          />
        </>
      }
    >
      <div className="invitation-hero">
        {names ? (
          <>
            <p className="invitation-lead">
              <InviterAvatar name={names.inviter} />
              <span>
                <strong>{names.inviter}</strong> invited you to join
              </span>
            </p>
            <h3 className={cn('invitation-project', names.project.length > 32 && 'is-long')}>
              {names.project}
            </h3>
            <p className="invitation-lead">as a member</p>
          </>
        ) : (
          <p className="invitation-message">{item.body}</p>
        )}
        <time dateTime={item.time}>{invitationSentLabel(item.time)}</time>
      </div>
      <div className="invitation-mascot">
        <Mascot name="elli" size="fill" />
      </div>
    </Modal>
  );
}

function InvitationRow({ item }: { item: AppNotification }) {
  const names = parseInvitation(item.body);
  if (!item.project_id || !item.user_id) {
    console.error('Invitation missing project or user ID', item);
    return null;
  }
  return (
    <li className="invitation-row">
      {names ? (
        <InviterAvatar name={names.inviter} size="md" />
      ) : (
        <span className="invitation-icon">
          <Icon name="users" size={18} />
        </span>
      )}
      <div className="invitation-row-text">
        <h3>{names?.project ?? item.body}</h3>
        {names && (
          <p>
            <strong>{names.inviter}</strong> invited you as a member
          </p>
        )}
        <time dateTime={item.time}>{invitationSentLabel(item.time)}</time>
      </div>
      <InvitationActions
        userId={item.user_id}
        projectId={item.project_id}
        status="pending"
        primaryLast
      />
    </li>
  );
}

function InviterAvatar({ name, size }: { name: string; size?: 'md' }) {
  return (
    <Avatar
      size={size}
      member={{ name, initials: initialsFor(name), avatarColor: avatarColorFor(name) }}
    />
  );
}

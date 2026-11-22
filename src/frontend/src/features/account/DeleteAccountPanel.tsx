import { useState, type SubmitEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button, Icon, PasswordInput } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useDeleteAccount } from './useAccount';

const CONSEQUENCES = [
  'Your name and password are erased, so you can no longer sign in.',
  'You are removed from every project you belong to.',
  'Tasks assigned to you stay on the board for your manager to reassign.',
];

/** Danger zone: deleting the account needs the exact name and the password. */
export function DeleteAccountPanel() {
  const { member } = useRole();
  const [open, setOpen] = useState(false);

  return (
    <section className="account-danger" aria-labelledby="danger-title">
      <div className="account-danger-text">
        <h2 id="danger-title">
          <Icon name="alertTriangle" size={15} /> Delete account
        </h2>
        <p>Permanently remove your UniFlow account. This cannot be undone.</p>
      </div>
      <Button variant="red" icon="trash" onClick={() => setOpen(true)}>
        Delete account
      </Button>
      {open && (
        <DeleteAccountModal name={member.name} userId={member.id} onClose={() => setOpen(false)} />
      )}
    </section>
  );
}

function DeleteAccountModal({
  name,
  userId,
  onClose,
}: {
  name: string;
  userId: number;
  onClose: () => void;
}) {
  const remove = useDeleteAccount();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const confirmed = typed.trim() === name && password.length > 0;

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (confirmed) remove.mutate({ userId, password });
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon="trash"
      iconStyle="red"
      title="Delete your account?"
      subtitle="This permanently deletes your UniFlow account."
      maxWidth={480}
      footerAlign="end"
      footer={
        <>
          <Button onClick={onClose} disabled={remove.isPending}>
            Keep my account
          </Button>
          <Button
            type="submit"
            form="delete-account-form"
            variant="red"
            disabled={!confirmed || remove.isPending}
          >
            {remove.isPending ? 'Deleting…' : 'Delete permanently'}
          </Button>
        </>
      }
    >
      <form id="delete-account-form" className="stack" onSubmit={onSubmit} noValidate>
        <ul className="account-consequences">
          {CONSEQUENCES.map((line) => (
            <li key={line}>
              <Icon name="alert" size={13} />
              {line}
            </li>
          ))}
        </ul>
        {remove.error && (
          <div className="form-error" role="alert">
            {remove.error.message}
          </div>
        )}
        <div>
          <label className="field-label" htmlFor="delete-confirm-name">
            Type <strong className="account-confirm-name">{name}</strong> to confirm
          </label>
          <input
            id="delete-confirm-name"
            type="text"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <div>
          <label className="field-label" htmlFor="delete-password">
            Password
          </label>
          <PasswordInput
            id="delete-password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              remove.reset();
            }}
          />
        </div>
      </form>
    </Modal>
  );
}

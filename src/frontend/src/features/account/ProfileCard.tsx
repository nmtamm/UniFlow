import { useState, type FormEvent } from 'react';
import { Avatar, Button, Icon, Panel, Tag } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { NAME_MAX_LENGTH, validateName } from '@/utils/account';
import { useAccount, useUpdateProfile } from './useAccount';

/** Who you are: avatar, user id and the editable name. */
export function ProfileCard() {
  const { member, isManager } = useRole();
  const { data: account } = useAccount(member.id);
  const update = useUpdateProfile();
  const showToast = useToast();
  const savedName = account?.name ?? member.name;
  const [name, setName] = useState(savedName);
  const [error, setError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState(savedName);

  // Follow the server value when it changes (e.g. after a save), without an effect.
  if (savedName !== lastSaved) {
    setLastSaved(savedName);
    setName(savedName);
  }

  const dirty = name.trim() !== savedName;
  const userId = account?.id ?? member.id;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateName(name);
    setError(problem);
    if (!problem) update.mutate({ userId, name: name.trim() });
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(userId);
      showToast('User ID copied.', 'success');
    } catch {
      showToast('Copy is blocked here. Select the ID instead.', 'warn');
    }
  };

  const message = error ?? update.error?.message;

  return (
    <Panel
      className="account-panel"
      title={
        <>
          <Icon name="user" size={16} /> Profile
        </>
      }
    >
      <div className="account-identity">
        <Avatar
          member={{ ...member, name: name || member.name }}
          size="lg"
          className="account-avatar"
        />
        <div className="account-identity-text">
          <div className="account-identity-name">{savedName}</div>
          <div className="row" style={{ gap: 6 }}>
            <Tag tone={isManager ? 'klein' : 'green'}>{isManager ? 'Manager' : 'Member'}</Tag>
            <button type="button" className="account-id-chip" onClick={copyId} title="Copy user ID">
              <span className="account-id-key">ID</span>
              <span className="account-id-value">{userId}</span>
              <Icon name="copy" size={11} />
            </button>
          </div>
        </div>
      </div>

      <form className="stack" onSubmit={onSubmit} noValidate>
        {message && (
          <div className="form-error" role="alert">
            {message}
          </div>
        )}
        <div>
          <div className="row-between">
            <label className="field-label" htmlFor="account-name">
              Name
            </label>
            <span className="field-counter">
              {name.trim().length}/{NAME_MAX_LENGTH}
            </span>
          </div>
          <input
            id="account-name"
            type="text"
            autoComplete="username"
            value={name}
            maxLength={NAME_MAX_LENGTH + 10}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
              update.reset();
            }}
            aria-invalid={!!message || undefined}
            aria-describedby="account-name-hint"
          />
          <p id="account-name-hint" className="field-hint">
            Shown to your team and used to sign in.
          </p>
        </div>
        <div className="account-actions">
          <Button
            variant="ghost"
            disabled={!dirty || update.isPending}
            onClick={() => {
              setName(savedName);
              setError(null);
              update.reset();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!dirty || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

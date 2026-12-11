import { useState, type SubmitEvent } from 'react';
import { Avatar, Button, Icon, Panel, Tag } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { FULL_NAME_MAX_LENGTH, normalizeFullName, validateFullName } from '@/utils/account';
import { useAccount, useUpdateProfile } from './useAccount';

/** Who you are: avatar, user id and the editable name. */
export function ProfileCard() {
  const { member, isManager } = useRole();
  const { data: account } = useAccount(member.id);
  const update = useUpdateProfile();
  const showToast = useToast();
  const savedName = account?.full_name ?? member.fullName ?? member.name;
  const [name, setName] = useState(savedName);
  const [error, setError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState(savedName);

  // Follow the server value when it changes (e.g. after a save), without an effect.
  if (savedName !== lastSaved) {
    setLastSaved(savedName);
    setName(savedName);
  }

  const dirty = normalizeFullName(name) !== normalizeFullName(savedName);
  const userId = account?.id ?? member.id;

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const problem = validateFullName(name);
    setError(problem);
    if (!problem) update.mutate({ id: userId, full_name: normalizeFullName(name) });
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(String(userId));
      showToast('User ID copied.', 'success');
    } catch {
      showToast('Copy is blocked here. Select the ID instead.', 'warn');
    }
  };

  const message = error ?? update.error?.message;

  return (
    <Panel
      className="account-panel profile-panel"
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
          <p id="account-name-error" className="profile-warning" role="alert">
            <Icon name="alert" size={14} />
            <span>{message}</span>
          </p>
        )}
        <div>
          <div className="row-between">
            <label className="field-label" htmlFor="account-name">
              Full name
            </label>
            <span className="field-counter">
              {Array.from(normalizeFullName(name)).length}/{FULL_NAME_MAX_LENGTH}
            </span>
          </div>
          <input
            id="account-name"
            type="text"
            name="full_name"
            autoComplete="name"
            placeholder="e.g. Nguyễn Chánh Chương, O’Connor"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
              update.reset();
            }}
            aria-invalid={!!message || undefined}
            aria-describedby={
              message ? 'account-name-hint account-name-error' : 'account-name-hint'
            }
            required
          />
          <p id="account-name-hint" className="field-hint">
            This is the name shown to your team. Use 8–50 characters: Latin letters (including
            accents), spaces, apostrophes or hyphens.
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

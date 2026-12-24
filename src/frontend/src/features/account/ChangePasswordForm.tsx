import { useState, type SubmitEvent } from 'react';
import { Button, Icon, Panel, PasswordInput, PasswordStrengthMeter } from '@/components/ui';
import { useRole } from '@/hooks/useRole';
import { normalizePassword, validatePassword, validateNewPassword } from '@/utils/account';
import { useChangePassword } from './useAccount';

const EMPTY = { current: '', next: '', confirm: '' };

export function ChangePasswordForm() {
  const { member } = useRole();
  const change = useChangePassword();
  const [fields, setFields] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof EMPTY) => (value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
    setError(null);
    change.reset();
  };

  const mismatch =
    fields.confirm.length > 0 &&
    normalizePassword(fields.confirm) !== normalizePassword(fields.next);
  const ready = !!fields.current && !!fields.next && !!fields.confirm;

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const problem =
      validatePassword(fields.current) ??
      validateNewPassword(fields.next) ??
      (normalizePassword(fields.next) !== normalizePassword(fields.confirm)
        ? 'Passwords do not match.'
        : null);
    setError(problem);
    if (problem) return;
    change.mutate(
      { userId: member.id, currentPassword: fields.current, newPassword: fields.next },
      { onSuccess: () => setFields(EMPTY) },
    );
  };

  const message = error ?? change.error?.message;

  return (
    <Panel
      className="account-panel password-panel"
      title={
        <>
          <Icon name="key" size={16} /> Password
        </>
      }
      aside={
        change.isSuccess ? (
          <span className="account-saved">
            <Icon name="checkCircle2" size={13} /> Updated
          </span>
        ) : undefined
      }
    >
      <form className="stack" onSubmit={onSubmit} noValidate>
        {message && (
          <p className="password-warning" role="alert">
            <Icon name="alert" size={14} />
            <span>{message}</span>
          </p>
        )}
        <div>
          <label className="field-label" htmlFor="pw-current">
            Current password
          </label>
          <PasswordInput
            id="pw-current"
            autoComplete="current-password"
            value={fields.current}
            onChange={(e) => set('current')(e.target.value)}
          />
        </div>
        <div>
          <label className="field-label" htmlFor="pw-new">
            New password
          </label>
          <PasswordInput
            id="pw-new"
            placeholder="Create a new password"
            autoComplete="new-password"
            value={fields.next}
            onChange={(e) => set('next')(e.target.value)}
            aria-describedby="pw-new-meter"
          />
          <PasswordStrengthMeter id="pw-new-meter" password={fields.next} />
        </div>
        <div>
          <label className="field-label" htmlFor="pw-confirm">
            Confirm new password
          </label>
          <PasswordInput
            id="pw-confirm"
            autoComplete="new-password"
            value={fields.confirm}
            onChange={(e) => set('confirm')(e.target.value)}
            aria-invalid={mismatch || undefined}
          />
          {mismatch && (
            <p className="password-warning">
              <Icon name="alert" size={14} />
              <span>Passwords do not match yet.</span>
            </p>
          )}
        </div>
        <div className="account-actions">
          <Button type="submit" variant="primary" disabled={!ready || change.isPending}>
            {change.isPending ? 'Updating…' : 'Update password'}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

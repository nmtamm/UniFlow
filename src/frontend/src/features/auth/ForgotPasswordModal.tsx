import { useState, type SubmitEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button, Icon, PasswordInput, PasswordStrengthMeter } from '@/components/ui';
import { normalizePassword, validateNewPassword } from '@/utils/account';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';

interface ForgotPasswordModalProps {
  open: boolean;
  onClose: () => void;
  username: string;
  onComplete: () => void;
}

export function ForgotPasswordModal({
  open,
  onClose,
  username,
  onComplete,
}: ForgotPasswordModalProps) {
  const showToast = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const mismatch =
    confirmPassword.length > 0 &&
    normalizePassword(confirmPassword) !== normalizePassword(newPassword);
  const resetForm = () => {
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const onSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();

    const passwordError = validateNewPassword(newPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    if (normalizePassword(newPassword) !== normalizePassword(confirmPassword)) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setLoading(true);
      const res = await api.auth.resetPassword({
        username: cleanUsername,
        new_password: newPassword,
      });
      showToast(res.message || 'Password reset successfully!', 'success');
      handleClose();
      onComplete();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Reset your password"
      subtitle="Choose a new password."
      icon="key"
      maxWidth={460}
      footer={
        <>
          <Button type="button" variant="outline" size="sm" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="forgot-password-form"
            variant="dark"
            size="sm"
            disabled={loading}
          >
            {loading ? 'Resetting…' : 'Reset password'}
          </Button>
        </>
      }
      footerAlign="end"
    >
      <form
        id="forgot-password-form"
        className="stack password-form"
        onSubmit={onSubmit}
        noValidate
      >
        {error && (
          <p className="password-warning" role="alert">
            <Icon name="alert" size={14} />
            <span>{error}</span>
          </p>
        )}
        <div>
          <label className="field-label" htmlFor="reset-new-password">
            New password
          </label>
          <PasswordInput
            id="reset-new-password"
            placeholder="Create a new password"
            aria-describedby="reset-password-meter"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <PasswordStrengthMeter id="reset-password-meter" password={newPassword} />
        </div>
        <div>
          <label className="field-label" htmlFor="reset-confirm-password">
            Confirm new password
          </label>
          <PasswordInput
            id="reset-confirm-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            required
          />
          {mismatch && (
            <p className="password-warning">
              <Icon name="alert" size={14} />
              <span>Passwords do not match yet.</span>
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

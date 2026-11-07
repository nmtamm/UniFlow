import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button, PasswordInput } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';

interface ForgotPasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export function ForgotPasswordModal({ open, onClose }: ForgotPasswordModalProps) {
  const showToast = useToast();
  const [username, setUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const resetForm = () => {
    setUsername('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError('Please enter your username.');
      return;
    }

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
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
    } catch (err: any) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Reset your password"
      subtitle="Enter your username and choose a new password."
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
      <form id="forgot-password-form" className="stack" onSubmit={onSubmit}>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div>
          <label className="field-label" htmlFor="reset-username">
            Username
          </label>
          <input
            id="reset-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. minhtam_lead"
            required
            autoComplete="username"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="reset-new-password">
            New password
          </label>
          <PasswordInput
            id="reset-new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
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
            required
          />
        </div>
      </form>
    </Modal>
  );
}

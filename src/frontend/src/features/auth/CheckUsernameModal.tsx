import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modals';
import { Button, PasswordInput } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api } from '@/services/api';
import { checkUsernameExist } from '@/services/api/auth';
import { ForgotPasswordModal } from './ForgotPasswordModal';

interface CheckUsernameModalProps {
    open: boolean;
    onClose: () => void;
}

export function CheckUsernameModal({ open, onClose }: CheckUsernameModalProps) {
    const showToast = useToast();
    const [username, setUsername] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [showForgetPasswordmodal, setShowForgetPasswordModal] = useState(false);

    const resetForm = () => {
        setUsername('');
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

        try {
            setLoading(true);
            const response = await checkUsernameExist(cleanUsername);
            console.log('Username exists:', response);
            setShowForgetPasswordModal(response)
        } catch (err: any) {
            setError(err.message || 'Failed to reset password.');
        } finally {
            setLoading(false);
        }
    };
    if (showForgetPasswordmodal) {
        return (
            <ForgotPasswordModal
                open={showForgetPasswordmodal}
                onClose={() => {
                    setShowForgetPasswordModal(false);
                }}
                username={username}
                onComplete={handleClose}
            />
        );
    }
    return (
        <Modal
            open={open}
            onClose={handleClose}
            title="Reset your password"
            subtitle="Enter your username"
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
                    <input
                        id="reset-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Enter your username"
                        required
                        autoComplete="username"
                    />
                </div>
            </form>
        </Modal>
    );
}

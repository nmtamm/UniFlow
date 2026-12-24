import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Icon, PasswordInput } from '@/components/ui';
import { api, type LoginInput } from '@/services/api';
import { DEMO_ACCOUNT_DELETION_USERNAME, DEMO_BACKEND_PASSWORD } from '@/services/demo/backend';
import { useSignIn } from './useSignIn';
import { CheckUsernameModal } from './CheckUsernameModal';

export function LoginForm() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [forgotOpen, setForgotOpen] = useState(false);
  const signIn = useSignIn((input: LoginInput) => api.auth.login(input));

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    signIn.mutate({ username, password });
  };

  return (
    <form className="stack" onSubmit={onSubmit} noValidate>
      {signIn.error && (
        <p className="password-warning" role="alert">
          <Icon name="alert" size={14} />
          <span>{signIn.error.message}</span>
        </p>
      )}
      {import.meta.env.MODE === 'prototype' && (
        <p className="field-hint">
          Sign in as <strong>{DEMO_ACCOUNT_DELETION_USERNAME}</strong> with{' '}
          <strong>{DEMO_BACKEND_PASSWORD}</strong> to try account deletion.
        </p>
      )}
      <div>
        <label className="field-label" htmlFor="login-username">
          Username
        </label>
        <input
          id="login-username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Enter your username"
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="login-password">
          Password
        </label>
        <PasswordInput
          id="login-password"
          placeholder="Enter your password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      <div className="row-between" style={{ fontSize: 12 }}>
        <button type="button" className="auth-link" onClick={() => setForgotOpen(true)}>
          Forgot password?
        </button>
      </div>
      <Button type="submit" variant="primary" size="md" block disabled={signIn.isPending}>
        {signIn.isPending ? 'Logging in…' : 'Log in'}
      </Button>
      <button
        type="button"
        className="auth-switch-btn"
        onClick={() => navigate('/register')}
        disabled={signIn.isPending}
      >
        Don't have an account? Sign up
      </button>

      <CheckUsernameModal open={forgotOpen} onClose={() => setForgotOpen(false)} />
    </form>
  );
}

import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, type LoginInput } from '@/services/api';
import { useSignIn } from './useSignIn';

export function LoginForm() {
  const navigate = useNavigate();
  const showToast = useToast();
  const [username, setUsername] = useState('minhtam_lead');
  const [password, setPassword] = useState('demo-password');
  const signIn = useSignIn((input: LoginInput) => api.auth.login(input));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({ username, password });
  };

  return (
    <form className="stack" onSubmit={onSubmit}>
      {signIn.error && <div className="form-error">{signIn.error.message}</div>}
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
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="login-password">
          Password
        </label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: 12 }}>
        <button
          type="button"
          className="auth-link"
          onClick={() => showToast('Password reset link sent to your student email.', 'info')}
        >
          Forgot password?
        </button>
      </div>
      <Button
        type="button"
        variant="outline"
        size="md"
        block
        onClick={() => navigate('/register')}
      >
        Don't have an account? Sign up
      </Button>
      <Button type="submit" variant="green" size="md" block disabled={signIn.isPending}>
        {signIn.isPending ? 'Logging in…' : 'Log in'}
      </Button>
    </form>
  );
}

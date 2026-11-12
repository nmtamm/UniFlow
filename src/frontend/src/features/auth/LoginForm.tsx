import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, PasswordInput } from '@/components/ui';
import { api, type LoginInput } from '@/services/api';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { useSignIn } from './useSignIn';
import { CheckUsernameModal } from './CheckUsernameModal';

export function LoginForm() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('minhtam_lead');
  const [password, setPassword] = useState('demo-password');
  const [forgotOpen, setForgotOpen] = useState(false);
  const signIn = useSignIn((input: LoginInput) => api.auth.login(input));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({ username, password });
  };

  return (
    <form className="stack" onSubmit={onSubmit}>
      {signIn.error && (
        <div className="form-error" role="alert">
          {signIn.error.message}
        </div>
      )}
      <div>
        <label className="field-label" htmlFor="login-username">
          Name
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
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      <div className="row-between" style={{ fontSize: 12 }}>
        <span className="field-hint" style={{ margin: 0 }}>
          Demo accounts use <code>demo-password</code>
        </span>
        <button
          type="button"
          className="auth-link"
          onClick={() => setForgotOpen(true)}
        >
          Forgot password?
        </button>
      </div>
      <Button type="button" variant="outline" size="md" block onClick={() => navigate('/register')}>
        Don't have an account? Sign up
      </Button>
      <Button type="submit" variant="green" size="md" block disabled={signIn.isPending}>
        {signIn.isPending ? 'Logging in…' : 'Log in'}
      </Button>

      <CheckUsernameModal open={forgotOpen} onClose={() => setForgotOpen(false)} />
    </form>
  );
}

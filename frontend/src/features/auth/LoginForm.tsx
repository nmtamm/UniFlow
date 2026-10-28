import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';
import { useToast } from '@/hooks/useToast';
import { api, type LoginInput } from '@/services/api';
import type { Role } from '@/types';
import { useSignIn } from './useSignIn';

export function LoginForm() {
  const showToast = useToast();
  const [email, setEmail] = useState('minhtam24125042@student.hcmus.edu.vn');
  const [password, setPassword] = useState('demo-password');
  const [role, setRole] = useState<Role>('manager');
  const [remember, setRemember] = useState(true);
  const signIn = useSignIn((input: LoginInput) => api.auth.login(input), remember);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({ email, password, role });
  };

  return (
    <form className="stack" onSubmit={onSubmit}>
      {signIn.error && <div className="form-error">{signIn.error.message}</div>}
      <div>
        <label className="field-label" htmlFor="login-email">
          Workspace email
        </label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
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
      <div>
        <label className="field-label" htmlFor="login-role">
          Workspace role
        </label>
        <select id="login-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="manager">Project manager</option>
          <option value="member">Team member</option>
        </select>
      </div>
      <div className="row-between text-muted" style={{ fontSize: 12 }}>
        <label className="row" style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Keep session active
        </label>
        <button
          type="button"
          className="auth-link"
          onClick={() => showToast('Password reset link sent to your student email.', 'info')}
        >
          Forgot password?
        </button>
      </div>
      <Button type="submit" variant="primary" size="md" block disabled={signIn.isPending}>
        {signIn.isPending ? 'Signing in…' : 'Sign in'}
      </Button>
      <div className="text-muted text-sm">
        Demo accounts: any team email, e.g. tuananh24125002@student.hcmus.edu.vn, with any password.
      </div>
    </form>
  );
}

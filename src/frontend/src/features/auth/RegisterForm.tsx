import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui';
import { api, type RegisterInput } from '@/services/api';
import { useSignIn } from './useSignIn';

export function RegisterForm() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [retypePassword, setRetypePassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const register = useSignIn((input: RegisterInput) => api.auth.register(input));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (password !== retypePassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setLocalError(null);
    register.mutate({ username, password });
  };

  const errorMessage = localError || register.error?.message;

  return (
    <form className="stack" onSubmit={onSubmit}>
      {errorMessage && <div className="form-error">{errorMessage}</div>}
      <div>
        <label className="field-label" htmlFor="reg-username">
          Username
        </label>
        <input
          id="reg-username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setLocalError(null);
          }}
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="reg-password">
          Password
        </label>
        <input
          id="reg-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setLocalError(null);
          }}
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="reg-retype-password">
          Retype password
        </label>
        <input
          id="reg-retype-password"
          type="password"
          autoComplete="new-password"
          value={retypePassword}
          onChange={(e) => {
            setRetypePassword(e.target.value);
            setLocalError(null);
          }}
          required
        />
      </div>
      <Button
        type="button"
        variant="outline"
        size="md"
        block
        onClick={() => navigate('/login')}
      >
        Already have an account? Sign in.
      </Button>
      <Button type="submit" variant="dark" size="md" block disabled={register.isPending}>
        {register.isPending ? 'Registering…' : 'Register'}
      </Button>
    </form>
  );
}

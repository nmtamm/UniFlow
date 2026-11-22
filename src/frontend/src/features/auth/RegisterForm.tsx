import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, PasswordInput, PasswordStrengthMeter } from '@/components/ui';
import { api, type RegisterInput } from '@/services/api';
import { validateName, validateNewPassword } from '@/utils/account';
import { useSignIn } from './useSignIn';

export function RegisterForm() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [retypePassword, setRetypePassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const register = useSignIn((input: RegisterInput) => api.auth.register(input));

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const error =
      validateName(name) ??
      (!fullName.trim() ? 'Enter your full name.' : null) ??
      validateNewPassword(password) ??
      (password !== retypePassword ? 'Passwords do not match.' : null);
    setLocalError(error);
    if (!error) {
      register.mutate({
        name: name.trim(),
        full_name: fullName.trim(),
        password,
      });
    }
  };

  const clearError = () => setLocalError(null);
  const errorMessage = localError || register.error?.message;
  const mismatch = retypePassword.length > 0 && retypePassword !== password;

  return (
    <form className="stack" onSubmit={onSubmit} noValidate>
      {errorMessage && (
        <div className="form-error" role="alert">
          {errorMessage}
        </div>
      )}
      <div>
        <label className="field-label" htmlFor="reg-name">
          Username
        </label>
        <input
          id="reg-name"
          type="text"
          autoComplete="username"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearError();
          }}
          aria-describedby="reg-name-hint"
          required
        />
        <p id="reg-name-hint" className="field-hint">
          You sign in with this name, so it must be unique.
        </p>
      </div>
      <div>
        <label className="field-label" htmlFor="reg-fullname">
          Full name
        </label>
        <input
          id="reg-fullname"
          type="text"
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            clearError();
          }}
          placeholder="e.g. Alex Johnson"
          required
        />
      </div>
      <div>
        <label className="field-label" htmlFor="reg-password">
          Password
        </label>
        <PasswordInput
          id="reg-password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearError();
          }}
          aria-describedby="reg-password-meter"
          required
        />
        {password && <PasswordStrengthMeter id="reg-password-meter" password={password} />}
      </div>
      <div>
        <label className="field-label" htmlFor="reg-retype-password">
          Retype password
        </label>
        <PasswordInput
          id="reg-retype-password"
          autoComplete="new-password"
          value={retypePassword}
          onChange={(e) => {
            setRetypePassword(e.target.value);
            clearError();
          }}
          aria-invalid={mismatch || undefined}
          required
        />
        {mismatch && <p className="field-hint field-hint-error">Passwords do not match yet.</p>}
      </div>
      <Button type="button" variant="outline" size="md" block onClick={() => navigate('/login')}>
        Already have an account? Sign in.
      </Button>
      <Button type="submit" variant="dark" size="md" block disabled={register.isPending}>
        {register.isPending ? 'Registering…' : 'Register'}
      </Button>
    </form>
  );
}

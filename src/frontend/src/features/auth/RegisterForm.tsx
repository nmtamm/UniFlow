import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Icon, PasswordInput } from '@/components/ui';
import { api, type RegisterInput } from '@/services/api';
import { normalizeFullName } from '@/utils/account';
import { useSignIn } from './useSignIn';
import { RegistrationHint } from './RegistrationHint';
import {
  registrationErrors,
  registrationGuidance,
  registrationServerField,
  type RegistrationField,
} from './registrationGuidance';

const FIELD_IDS: Record<RegistrationField, string> = {
  username: 'reg-username',
  fullName: 'reg-fullname',
  password: 'reg-password',
  confirmation: 'reg-retype-password',
};

function focusField(form: HTMLFormElement | null, field: RegistrationField) {
  form?.querySelector<HTMLInputElement>(`#${FIELD_IDS[field]}`)?.focus();
}

export function RegisterForm() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [retypePassword, setRetypePassword] = useState('');
  const [touched, setTouched] = useState<Partial<Record<RegistrationField, boolean>>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const formErrorRef = useRef<HTMLParagraphElement>(null);

  const register = useSignIn((input: RegisterInput) => api.auth.register(input));
  const values = { username, fullName, password, confirmation: retypePassword };

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    if (register.isPending) return;
    const errors = registrationErrors(values);
    const firstError = (Object.keys(errors) as RegistrationField[]).find((field) => errors[field]);
    if (firstError) {
      setTouched((previous) => ({ ...previous, [firstError]: true }));
      focusField(formRef.current, firstError);
    } else {
      register.mutate({
        username: username.trim(),
        full_name: normalizeFullName(fullName),
        password,
      });
    }
  };

  const serverError = register.error?.message;
  const serverField = registrationServerField(serverError);
  const clearError = (field: RegistrationField) => {
    if (register.isError && (!serverField || serverField === field)) register.reset();
  };
  useEffect(() => {
    if (!register.error) return;
    if (serverField) focusField(formRef.current, serverField);
    else formErrorRef.current?.focus();
  }, [register.error, serverField]);
  const guidance = (field: RegistrationField) =>
    serverField === field && serverError
      ? { kind: 'error' as const, message: serverError }
      : registrationGuidance(field, values, touched[field]);
  const onBlur = (field: RegistrationField) =>
    setTouched((previous) => ({ ...previous, [field]: true }));

  return (
    <form
      ref={formRef}
      className="stack"
      onSubmit={onSubmit}
      aria-busy={register.isPending}
      noValidate
    >
      {serverError && !serverField && (
        <p
          ref={formErrorRef}
          id="register-error"
          className="register-warning"
          role="alert"
          tabIndex={-1}
        >
          <Icon name="alert" size={14} />
          <span>{serverError}</span>
        </p>
      )}
      <div>
        <label className="field-label" htmlFor="reg-username">
          Username
        </label>
        <input
          id="reg-username"
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            clearError('username');
          }}
          aria-describedby="reg-username-hint"
          aria-invalid={guidance('username').kind === 'error' || undefined}
          aria-errormessage={
            guidance('username').kind === 'error' ? 'reg-username-hint' : undefined
          }
          disabled={register.isPending}
          onBlur={() => onBlur('username')}
          required
        />
        <RegistrationHint id="reg-username-hint" guidance={guidance('username')} />
      </div>
      <div>
        <label className="field-label" htmlFor="reg-fullname">
          Full name
        </label>
        <input
          id="reg-fullname"
          name="full_name"
          autoComplete="name"
          type="text"
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            clearError('fullName');
          }}
          placeholder="e.g. Nguyễn Chánh Chương, O’Connor"
          aria-invalid={guidance('fullName').kind === 'error' || undefined}
          aria-errormessage={
            guidance('fullName').kind === 'error' ? 'reg-fullname-hint' : undefined
          }
          disabled={register.isPending}
          aria-describedby="reg-fullname-hint"
          onBlur={() => onBlur('fullName')}
          required
        />
        <RegistrationHint id="reg-fullname-hint" guidance={guidance('fullName')} />
      </div>
      <div>
        <label className="field-label" htmlFor="reg-password">
          Password
        </label>
        <PasswordInput
          id="reg-password"
          placeholder="Create a password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearError('password');
          }}
          aria-describedby="reg-password-meter"
          aria-invalid={guidance('password').kind === 'error' || undefined}
          aria-errormessage={
            guidance('password').kind === 'error' ? 'reg-password-meter' : undefined
          }
          disabled={register.isPending}
          onBlur={() => onBlur('password')}
          required
        />
        <RegistrationHint id="reg-password-meter" guidance={guidance('password')} />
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
            clearError('confirmation');
          }}
          aria-invalid={guidance('confirmation').kind === 'error' || undefined}
          aria-errormessage={
            guidance('confirmation').kind === 'error' ? 'reg-retype-password-hint' : undefined
          }
          disabled={register.isPending}
          aria-describedby="reg-retype-password-hint"
          onBlur={() => onBlur('confirmation')}
          required
        />
        <RegistrationHint id="reg-retype-password-hint" guidance={guidance('confirmation')} />
      </div>
      <Button
        type="button"
        variant="outline"
        size="md"
        block
        onClick={() => navigate('/login')}
        disabled={register.isPending}
      >
        Already have an account? Sign in.
      </Button>
      <Button type="submit" variant="dark" size="md" block disabled={register.isPending}>
        {register.isPending ? 'Registering…' : 'Register'}
      </Button>
    </form>
  );
}

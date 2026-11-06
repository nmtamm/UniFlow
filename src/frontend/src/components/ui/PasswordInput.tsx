import { useState, type InputHTMLAttributes } from 'react';
import { passwordRules, passwordStrength, STRENGTH_LABELS } from '@/utils/account';
import { cn } from '@/utils/cn';
import { Icon } from './Icon';

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>;

/** Password field with a show/hide toggle. */
export function PasswordInput({ className, ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={cn('password-input', className)}>
      <input type={visible ? 'text' : 'password'} {...rest} />
      <button
        type="button"
        className="password-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        tabIndex={-1}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={14} />
      </button>
    </div>
  );
}

/** Four-step strength bar plus the rule checklist, shown under a new-password field. */
export function PasswordStrengthMeter({ password, id }: { password: string; id?: string }) {
  const strength = passwordStrength(password);
  return (
    <div className="pw-meter" id={id} data-strength={strength} aria-live="polite">
      <div className="pw-meter-row">
        <div className="pw-meter-bars" aria-hidden="true">
          {[1, 2, 3, 4].map((step) => (
            <span key={step} className={cn('pw-meter-bar', step <= strength && 'on')} />
          ))}
        </div>
        <span className="pw-meter-label">{STRENGTH_LABELS[strength] || 'Strength'}</span>
      </div>
      <ul className="pw-rules">
        {passwordRules(password).map((rule) => (
          <li key={rule.id} className={cn(rule.met && 'met')}>
            <Icon name={rule.met ? 'checkCircle2' : 'circleDashed'} size={12} />
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

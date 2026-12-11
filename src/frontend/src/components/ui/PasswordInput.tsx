import { useState, type InputHTMLAttributes } from 'react';
import {
  passwordRules,
  passwordStrength,
  passwordBytes,
  passwordCodePoints,
  STRENGTH_LABELS,
} from '@/utils/account';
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
        disabled={rest.disabled}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={14} />
      </button>
    </div>
  );
}

/** Four-step strength bar plus the rule checklist, shown under a new-password field. */
export function PasswordStrengthMeter({ password, id }: { password: string; id?: string }) {
  const strength = passwordStrength(password);
  const rules = passwordRules(password);
  return (
    <div className="pw-meter" id={id} data-strength={strength} aria-live="polite">
      <div className="pw-rule-group">
        <div className="pw-rule-heading">
          <strong>Required</strong>
          <span>
            {passwordCodePoints(password)} characters · {passwordBytes(password)}/72 bytes
          </span>
        </div>
        <ul className="pw-rules pw-required-rules">
          {rules
            .filter((rule) => rule.required)
            .map((rule) => (
              <li key={rule.id} className={cn(rule.met && 'met')}>
                <Icon name={rule.met ? 'checkCircle2' : 'circleDashed'} size={14} />
                <span>{rule.label}</span>
              </li>
            ))}
        </ul>
      </div>
      <div className="pw-optional-group">
        <strong className="pw-rule-heading">Suggestions · optional</strong>
        <p className="pw-guidance">
          Try a longer, unique passphrase. These suggestions are not required.
        </p>
        <div className="pw-meter-row">
          <div className="pw-meter-bars" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span key={step} className={cn('pw-meter-bar', step <= strength && 'on')} />
            ))}
          </div>
          <span className="pw-meter-label">{STRENGTH_LABELS[strength] || 'Not entered'}</span>
        </div>
        <ul className="pw-rules">
          {rules
            .filter((rule) => !rule.required)
            .map((rule) => (
              <li key={rule.id} className={cn(rule.met && 'met')}>
                <Icon name={rule.met ? 'checkCircle2' : 'circleDashed'} size={12} />
                <span>{rule.label}</span>
              </li>
            ))}
        </ul>
        <p className="pw-guidance">The meter is a guide, not a security guarantee.</p>
      </div>
    </div>
  );
}

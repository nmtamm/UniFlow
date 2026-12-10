import { Icon } from '@/components/ui';
import type { FieldGuidance } from './registrationGuidance';

export function RegistrationHint({ id, guidance }: { id: string; guidance: FieldGuidance }) {
  const { kind, message } = guidance;
  const label =
    kind === 'required'
      ? 'Required: '
      : kind === 'suggestion'
        ? 'Suggestion · optional: '
        : kind === 'warning'
          ? 'Pattern warning · optional: '
          : '';
  return (
    <p
      id={id}
      className={`registration-feedback registration-feedback--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-atomic="true"
    >
      <Icon
        name={
          kind === 'error' || kind === 'warning'
            ? 'alert'
            : kind === 'suggestion' || kind === 'success'
              ? 'checkCircle2'
              : 'info'
        }
        size={14}
      />
      <span>
        {label && <strong>{label}</strong>}
        {message}
      </span>
    </p>
  );
}

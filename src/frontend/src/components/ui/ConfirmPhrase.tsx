import { useId } from 'react';
import { Icon } from './Icon';

/**
 * The "type this name to delete" field. The phrase is shown on its own line in the same
 * monospaced face as the input below it, so the person can compare the two character by
 * character, and the field says whether what they typed matches yet.
 */
export function ConfirmPhrase({
  id,
  label,
  phrase,
  value,
  disabled = false,
  onChange,
}: {
  /** Id for the input, so a form can label and target it. */
  id: string;
  /** What the phrase is, e.g. "project name". */
  label: string;
  /** The exact text the person has to type. */
  phrase: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const statusId = useId();
  const phraseId = useId();
  const typed = value.trim();
  const matches = typed === phrase;
  const wrong = typed.length > 0 && !matches;

  return (
    <div className="confirm-phrase">
      <label className="field-label" htmlFor={id}>
        Type the {label} below to confirm
      </label>
      <p className="confirm-phrase-target" id={phraseId}>
        {phrase}
      </p>
      <input
        id={id}
        type="text"
        className="confirm-phrase-input"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={`Type ${label} here`}
        aria-describedby={`${phraseId} ${statusId}`}
        aria-invalid={wrong || undefined}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <p
        className={`confirm-phrase-status${matches ? ' matched' : ''}`}
        id={statusId}
        role="status"
      >
        {matches ? (
          <>
            <Icon name="check" size={12} aria-hidden="true" />
            Matches the {label}
          </>
        ) : (
          `Must match exactly, including capital letters and spaces.`
        )}
      </p>
    </div>
  );
}

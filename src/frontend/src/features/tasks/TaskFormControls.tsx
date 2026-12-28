import { Button } from '@/components/ui';

export function RequiredMark() {
  return <span aria-hidden="true" className="ml-0.5 text-[var(--red)]">*</span>;
}

export function TaskSubmitButton({
  formId,
  label,
  busyLabel,
  busy,
  disabled,
  error,
}: {
  formId: string;
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled?: boolean;
  error?: string;
}) {
  const hint = busy ? undefined : error;
  return (
    <span
      className="task-info-tooltip-wrapper task-submit"
      tabIndex={hint ? 0 : undefined}
      role={hint ? 'group' : undefined}
      aria-label={hint ? label : undefined}
      aria-describedby={hint ? `${formId}-error` : undefined}
    >
      <Button
        size="md"
        variant="dark"
        type="submit"
        form={formId}
        spinning={busy}
        disabled={busy || disabled || Boolean(hint)}
        className={hint ? 'disabled:opacity-50' : undefined}
      >
        {busy ? busyLabel : label}
      </Button>
      {hint && (
        <span id={`${formId}-error`} role="tooltip" className="task-info-tooltip-content">
          {hint}
        </span>
      )}
    </span>
  );
}

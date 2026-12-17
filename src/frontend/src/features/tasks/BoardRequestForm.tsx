import { useId, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Button, type IconName } from '@/components/ui';

export function BoardRequestForm({
  title,
  subtitle,
  icon,
  className,
  maxWidth,
  footerNote,
  onClose,
  busy,
  busyLabel = 'Working\u2026',
  destructive = false,
  closeDisabled = busy,
  error,
  action,
  cancelLabel = 'Cancel',
  disabled,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  className?: string;
  maxWidth?: number;
  footerNote?: ReactNode;
  onClose: () => void;
  busy: boolean;
  busyLabel?: string;
  destructive?: boolean;
  closeDisabled?: boolean;
  error: string;
  action?: string;
  cancelLabel?: string;
  disabled?: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const formId = useId();
  return (
    <Modal
      open
      title={title}
      subtitle={subtitle}
      icon={icon}
      className={className}
      maxWidth={maxWidth}
      onClose={onClose}
      closeDisabled={closeDisabled}
      footerAlign={footerNote ? 'between' : 'end'}
      footer={
        action ? (
          <>
            {footerNote}
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button variant="ghost" disabled={closeDisabled} onClick={onClose}>
                {cancelLabel}
              </Button>
              <Button type="submit" form={formId} variant={destructive ? 'destructive' : 'primary'} disabled={busy || disabled}>
                {action}
              </Button>
            </div>
          </>
        ) : (
          footerNote
        )
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onSubmit();
        }}
      >
        <fieldset disabled={busy} className="flex flex-col gap-3">
          {children}
        </fieldset>
        {busy && (
          <p role="status" className="mt-3 text-sm text-muted">
            {busyLabel}
          </p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

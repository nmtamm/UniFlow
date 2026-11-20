import { useId, type ReactNode } from 'react';
import { Modal } from '@/components/modals';
import { Button, type IconName } from '@/components/ui';

export function BoardRequestForm({
  title,
  subtitle,
  icon,
  onClose,
  busy,
  error,
  action,
  disabled,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  onClose: () => void;
  busy: boolean;
  error: string;
  action: string;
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
      onClose={onClose}
      closeDisabled={busy}
      footerAlign="end"
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={busy || disabled}>
            {action}
          </Button>
        </>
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
            Working…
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

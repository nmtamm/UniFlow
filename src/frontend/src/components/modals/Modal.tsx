import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/components/ui';
import { cn } from '@/utils/cn';
import * as Dialog from '@radix-ui/react-dialog';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  closeDisabled?: boolean;
  hideCloseButton?: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  iconStyle?: 'soft' | 'solid' | 'amber' | 'red';
  /** Shown next to the title, e.g. a role tag. */
  badge?: ReactNode;
  maxWidth?: number;
  className?: string;
  accent?: 'amber';
  footer?: ReactNode;
  footerAlign?: 'between' | 'end';
  children: ReactNode;
}

/**
 * Every open dialog, oldest first. Escape answers the last one only: a dialog opened over
 * another (a resend form over a task, a new sprint over a task being created) used to close
 * both at once, because each listened on the document.
 */
const openStack: symbol[] = [];

/** Dialog shell: icon, title, subtitle, close button, scrolling body and footer. */
export function Modal({
  open,
  onClose,
  closeDisabled = false,
  hideCloseButton = false,
  title,
  subtitle,
  icon,
  iconStyle = 'soft',
  badge,
  maxWidth = 620,
  className,
  accent,
  footer,
  footerAlign = 'between',
  children,
}: ModalProps) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const close = () => {
    if (!closeDisabled) onClose();
  };
  onCloseRef.current = close;

  useEffect(() => {
    if (!open) return;
    if (className === 'checkin-modal') {
      const level = Symbol('reminder');
      openStack.push(level);
      return () => {
        const index = openStack.indexOf(level);
        if (index !== -1) openStack.splice(index, 1);
      };
    }
    const previous = document.activeElement as HTMLElement | null;
    cardRef.current?.focus();
    const level = Symbol('modal');
    openStack.push(level);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (openStack[openStack.length - 1] !== level) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openStack.splice(openStack.indexOf(level), 1);
      previous?.focus?.();
    };
  }, [open, className]);

  if (!open) return null;

  if (className === 'checkin-modal') return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay checkin-overlay">
          <Dialog.Content className={cn('modal-card', className)} style={{ maxWidth }} aria-describedby={undefined}
            onEscapeKeyDown={(event) => event.preventDefault()}
            onPointerDownOutside={(event) => event.preventDefault()}
            onInteractOutside={(event) => event.preventDefault()}>
            <div className="modal-header"><div className="modal-heading">
              {icon && <div className={cn('modal-icon', iconStyle !== 'soft' && iconStyle)}><Icon name={icon} size={20} /></div>}
              <div><div className="row"><Dialog.Title className="modal-title">{title}</Dialog.Title>{badge}</div></div>
            </div></div>
            <div className="modal-body">{children}</div>
            {footer && <div className={cn('modal-footer', footerAlign === 'end' && 'end')}>{footer}</div>}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );

  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={cardRef}
        className={cn('modal-card', accent && `accent-${accent}`, className)}
        style={{ maxWidth }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-heading">
            {icon && (
              <div className={cn('modal-icon', iconStyle !== 'soft' && iconStyle)}>
                <Icon name={icon} size={20} />
              </div>
            )}
            <div>
              <div className="row">
                <h2 className="modal-title" id={titleId}>
                  {title}
                </h2>
                {badge}
              </div>
              {subtitle && <div className="modal-subtitle">{subtitle}</div>}
            </div>
          </div>
          {!hideCloseButton && (
            <button
              type="button"
              className="close-btn"
              onClick={close}
              disabled={closeDisabled}
              aria-label="Close"
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && (
          <div className={cn('modal-footer', footerAlign === 'end' && 'end')}>{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

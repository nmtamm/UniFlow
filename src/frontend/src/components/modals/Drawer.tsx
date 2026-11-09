import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/ui';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** Elements with this attribute toggle a drawer, so clicking them is not an outside click. */
export const DRAWER_TOGGLE_ATTR = 'data-drawer-toggle';

/** Floating panel at the top right that closes on outside click or Escape. */
export function Drawer({ open, onClose, title, subtitle, actions, children }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (ref.current?.contains(target) || target.closest(`[${DRAWER_TOGGLE_ATTR}]`)) return;
      onCloseRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <aside ref={ref} className="drawer" aria-label={title}>
      <div className="drawer-header">
        <div>
          <div className="drawer-title">{title}</div>
          {subtitle && <div className="drawer-subtitle">{subtitle}</div>}
        </div>
        <div className="row">
          {actions}
          <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={13} />
          </button>
        </div>
      </div>
      <div className="drawer-body">{children}</div>
    </aside>,
    document.body,
  );
}

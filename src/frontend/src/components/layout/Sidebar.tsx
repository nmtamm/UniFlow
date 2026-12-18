import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Icon, type IconName } from '@/components/ui';
import { cn } from '@/utils/cn';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  header: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}

/** Floating sidebar on desktop and a slide-in menu on narrower screens. */
export function Sidebar({ open, onClose, header, children, footer }: SidebarProps) {
  return (
    <>
      <div
        className={cn('sidebar-backdrop', open && 'open')}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        id="workspace-nav"
        className={cn('sidebar', open && 'open')}
        aria-label="Main navigation"
      >
        {open && (
          <button
            type="button"
            onClick={onClose}
            className="close-btn sidebar-close"
            aria-label="Close menu"
            autoFocus
          >
            <Icon name="close" size={15} />
          </button>
        )}
        <div className="sidebar-top">{header}</div>
        <nav className="sidebar-nav">{children}</nav>
        {footer}
      </aside>
    </>
  );
}

export function NavGroupLabel({ children }: { children: ReactNode }) {
  return <div className="nav-group-label">{children}</div>;
}

interface NavItemProps {
  icon: IconName;
  label: string;
  badge?: number;
  onNavigate?: () => void;
}

export function NavLinkItem({ to, icon, label, badge, onNavigate }: NavItemProps & { to: string }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) => cn('nav-item', isActive && 'active')}
      onClick={onNavigate}
    >
      <Icon name={icon} size={15} />
      <span>{label}</span>
      {badge !== undefined && badge > 0 && <span className="nav-badge">{badge}</span>}
    </NavLink>
  );
}

export function NavButtonItem({
  icon,
  label,
  onClick,
  spinning,
  disabled,
  title,
}: NavItemProps & { onClick: () => void; spinning?: boolean; disabled?: boolean; title?: string }) {
  return (
    <button type="button" className="nav-item" onClick={onClick} disabled={disabled} title={title}>
      <Icon name={icon} size={15} className={spinning ? 'spin' : undefined} />
      <span>{label}</span>
    </button>
  );
}

export function SidebarCard({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sidebar-card">
      <div className="row-between">
        <span className="sidebar-card-title">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

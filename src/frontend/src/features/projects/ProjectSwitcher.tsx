import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UNIFLOW_LOGO_SRC } from '@/assets/mascots';
import { Icon, Tag } from '@/components/ui';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useToast } from '@/hooks/useToast';
import type { ProjectScope } from '@/types';
import { useSession } from '@/hooks/useSession';

/** The UniFlow wordmark button that switches between projects, the unified view and invitations. */
export function ProjectSwitcher({
  pendingInvitations = 0,
  onSwitched,
}: {
  /** Invitations still waiting for an answer. */
  pendingInvitations?: number;
  onSwitched?: () => void;
}) {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope, setScope, isAll, isInvitations, label, projects } = useProjectScope(user_id);
  const navigate = useNavigate();
  const { openModal } = useModals();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const select = (next: ProjectScope, nextLabel: string) => {
    setOpen(false);
    if (next !== scope) {
      setScope(next);
      showToast(`Switched workspace scope to: ${nextLabel}`, 'info');
    } else if (next !== 'INVITATIONS') {
      return;
    }
    // Only the Notifications screen has something to show in this view.
    if (next === 'INVITATIONS') navigate('/notifications');
    onSwitched?.();
  };

  return (
    <div ref={wrapRef}>
      <button
        type="button"
        className="switcher-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Switch project or add one from Discord / Telegram"
      >
        <div>
          <div className="wordmark">
            <img
              src={UNIFLOW_LOGO_SRC}
              alt=""
              className="wordmark-badge"
              width={26}
              height={26}
              decoding="async"
            />
            <span>UniFlow</span>
            {pendingInvitations > 0 && (
              <span
                className="nav-badge"
                role="img"
                aria-label={`${pendingInvitations} pending ${pendingInvitations === 1 ? 'invitation' : 'invitations'}`}
              >
                {pendingInvitations}
              </span>
            )}
          </div>
          <div className="wordmark-sub">
            <span>{label}</span>
            {isAll && <Tag tone="klein">Unified</Tag>}
          </div>
        </div>
        <Icon name="chevronDown" size={16} strokeWidth={2.5} />
      </button>

      {open && (
        <div className="project-menu" role="menu">
          <div className="project-menu-label">Select project view</div>
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              role="menuitemradio"
              aria-checked={scope === project.id}
              className="project-option"
              onClick={() => select(project.id, project.name)}
            >
              <span>{project.name}</span>
              <Tag tone={project.platform === 'Discord' ? 'klein' : 'purple'}>
                {project.platform}
              </Tag>
            </button>
          ))}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={isAll}
            className="project-option"
            onClick={() => select('ALL', 'All Projects')}
          >
            <span>All Projects (Unified)</span>
            <Tag tone="green">{projects.length} Active</Tag>
          </button>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={isInvitations}
            className="project-option"
            onClick={() => select('INVITATIONS', 'Invitations')}
          >
            <span>Invitations</span>
            {pendingInvitations > 0 && <Tag tone="amber">{pendingInvitations} pending</Tag>}
          </button>
          {
            <div className="project-menu-divider">
              <button
                type="button"
                role="menuitem"
                className="project-option add"
                onClick={() => {
                  setOpen(false);
                  openModal({ id: 'addProject' });
                }}
              >
                + Add project
              </button>
            </div>
          }
        </div>
      )}
    </div>
  );
}

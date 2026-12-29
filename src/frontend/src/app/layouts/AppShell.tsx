import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { NavGroupLabel, NavLinkItem, Sidebar } from '@/components/layout';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import { useExtractionBadge } from '@/features/extraction';
import {
  GestureMonitorCard,
  useCheckInPrompt,
  useInboxUnreadCount,
  useNotificationEvents,
  usePendingInvitationCount,
} from '@/features/notifications';
import { ProjectSwitcher } from '@/features/projects';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import { AiActivityProvider } from '../providers/AiActivityProvider';
import { ModalsProvider } from '../providers/ModalsProvider';
import { ProjectScopeProvider } from '../providers/ProjectScopeProvider';

/** Signed-in layout: sidebar, page outlet, and the app-wide dialogs. */
export function AppShell() {
  return (
    <ProjectScopeProvider>
      <AiActivityProvider>
        <ModalsProvider>
          <ShellLayout />
        </ModalsProvider>
      </AiActivityProvider>
    </ProjectScopeProvider>
  );
}

function ShellLayout() {
  const { isManager, member, role } = useRole();
  const { signOut } = useSession();
  const user_id = member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { activeProject, label } = useProjectScope(user_id);
  const showRole = activeProject && (isManager || role?.toLowerCase() === 'member');
  const showToast = useToast();
  const navigate = useNavigate();
  const extractionBadge = useExtractionBadge();
  const inboxBadge = useInboxUnreadCount();
  const pendingInvitations = usePendingInvitationCount();
  // Raises the activity check-in by itself when the scheduler sends a reminder (UC 2.13).
  useCheckInPrompt();

  // Subscribe to notification events to update the inbox badge in real-time.
  useNotificationEvents();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const closeMenu = () => setMenuOpen(false);
  const closeDrawer = useCallback(() => {
    setMenuOpen(false);
    menuTrigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('.modal-overlay')
      ) {
        closeDrawer();
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [closeDrawer, menuOpen]);

  const logOut = () => {
    signOut();
    navigate('/login', { replace: true });
    showToast('You have been logged out safely.', 'info');
  };

  return (
    <div className="shell">
      <Sidebar
        open={menuOpen}
        onClose={closeDrawer}
        header={
          <ProjectSwitcher pendingInvitations={pendingInvitations} onSwitched={closeMenu} />
        }
        footer={
          <div className="sidebar-footer">
            <Link
              to="/account"
              className="user-row user-row-link"
              onClick={closeMenu}
              title="Account settings"
            >
              <Avatar member={member} size="md" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="user-name">{member.name}</div>
                {showRole && (
                  <div className="user-meta">
                    <Tag tone={isManager ? 'klein' : 'green'}>{isManager ? 'Manager' : 'Member'}</Tag>
                  </div>
                )}
              </div>
            </Link>
            <Button
              variant="red"
              icon="logout"
              block
              className="sidebar-logout"
              onClick={logOut}
              title="Log out of current session"
            >
              Log out
            </Button>
          </div>
        }
      >
        <NavGroupLabel>Workspace</NavGroupLabel>
        <NavLinkItem to="/dashboard" icon="calendar" label="Dashboard" onNavigate={closeMenu} />
        <NavLinkItem
          to="/notifications"
          icon="bell"
          label="Notifications"
          badge={inboxBadge}
          onNavigate={closeMenu}
        />
        <NavLinkItem to="/account" icon="user" label="Account" onNavigate={closeMenu} />
        <NavGroupLabel>Project execution</NavGroupLabel>
        <NavLinkItem to="/tasks" icon="grid" label="Task board" onNavigate={closeMenu} />
        <NavLinkItem
          to="/performance-review"
          icon="star"
          label="Performance review"
          onNavigate={closeMenu}
        />
        <NavGroupLabel>Data Retrieval</NavGroupLabel>
        <NavLinkItem
          to="/summary"
          icon="clayDocSummary"
          label="AI summary"
          onNavigate={closeMenu}
        />
        {isManager && (
          <NavLinkItem
            to="/extraction"
            icon="planningList"
            label="Task extraction"
            badge={extractionBadge}
            onNavigate={closeMenu}
          />
        )}
        {isManager && activeProject && (
          <>
            <NavGroupLabel>Configuration</NavGroupLabel>
            <NavLinkItem
              to="/project-settings"
              icon="sliders"
              label="Project settings"
              onNavigate={closeMenu}
            />
          </>
        )}
        <GestureMonitorCard />
      </Sidebar>

      <main className="main">
        <div className="mobile-bar">
          <button
            ref={menuTrigger}
            type="button"
            className="close-btn"
            aria-label="Open menu"
            aria-controls="workspace-nav"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" size={15} />
          </button>
          <span className="mobile-bar-title">
            <span className="wordmark-dot" />
            UniFlow
          </span>
          <span className="mobile-bar-scope">{label}</span>
        </div>
        <Outlet />
      </main>
    </div>
  );
}

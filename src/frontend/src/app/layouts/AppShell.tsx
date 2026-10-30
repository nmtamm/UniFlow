import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { NavButtonItem, NavGroupLabel, NavLinkItem, Sidebar } from '@/components/layout';
import { Avatar, Button, Icon, Tag } from '@/components/ui';
import { FetchMessagesButton, useExtractionBadge } from '@/features/extraction';
import { GestureMonitorCard } from '@/features/notifications';
import { ProjectSwitcher } from '@/features/projects';
import { useModals } from '@/hooks/useModals';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';
import { useToast } from '@/hooks/useToast';
import { ModalsProvider } from '../providers/ModalsProvider';
import { ProjectScopeProvider } from '../providers/ProjectScopeProvider';

/** Signed-in layout: sidebar, page outlet, and the app-wide dialogs. */
export function AppShell() {
  return (
    <ProjectScopeProvider>
      <ModalsProvider>
        <ShellLayout />
      </ModalsProvider>
    </ProjectScopeProvider>
  );
}

function ShellLayout() {
  const { isManager, member } = useRole();
  const { label } = useProjectScope();
  const { openModal } = useModals();
  const showToast = useToast();
  const navigate = useNavigate();
  const extractionBadge = useExtractionBadge();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  // The logout page ends the session, so the protected routes don't redirect first.
  const logOut = () => {
    navigate('/logged-out', {
      replace: true,
      state: { name: member.name, role: isManager ? 'Manager' : 'Member', project: label },
    });
    showToast('You have been logged out safely.', 'info');
  };

  return (
    <div className="shell">
      <Sidebar
        open={menuOpen}
        onClose={closeMenu}
        header={<ProjectSwitcher onSwitched={closeMenu} />}
        footer={
          <>
            <GestureMonitorCard />
            <div className="sidebar-footer">
              <div className="user-row">
                <Avatar member={member} size="md" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="user-name">{member.name}</div>
                  <div className="user-meta">
                    {isManager ? 'Manager' : 'Member'} · {label}
                  </div>
                </div>
                <Tag tone={isManager ? 'klein' : 'green'}>{isManager ? 'Manager' : 'Member'}</Tag>
              </div>
              <Button
                variant="red"
                icon="logout"
                block
                onClick={logOut}
                title="Log out of current session"
              >
                Log out
              </Button>
            </div>
          </>
        }
      >
        <NavGroupLabel>Workspace</NavGroupLabel>
        <NavLinkItem to="/dashboard" icon="calendar" label="Dashboard" onNavigate={closeMenu} />
        <NavLinkItem
          to="/extraction"
          icon="star"
          label="Task extraction"
          badge={extractionBadge}
          onNavigate={closeMenu}
        />
        <NavGroupLabel>Project execution</NavGroupLabel>
        <NavLinkItem to="/tasks" icon="grid" label="Task board" onNavigate={closeMenu} />
        <NavLinkItem to="/reports" icon="chart" label="Reports" onNavigate={closeMenu} />
        {isManager && (
          <>
            <NavGroupLabel>Data & AI (Manager)</NavGroupLabel>
            <FetchMessagesButton placement="sidebar" />
            <NavButtonItem
              icon="clayDocSummary"
              label="AI summary"
              title="Configure scope and AI model (consumes tokens)"
              onClick={() => {
                closeMenu();
                openModal({ id: 'aiSummary' });
              }}
            />
          </>
        )}
      </Sidebar>

      <main className="main">
        <div className="mobile-bar">
          <button
            type="button"
            className="close-btn"
            aria-label="Open menu"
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

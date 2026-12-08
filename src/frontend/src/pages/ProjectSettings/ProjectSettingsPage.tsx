import { Link } from 'react-router-dom';
import { Topbar } from '@/components/layout';
import { EmptyState } from '@/components/ui';
import { ProjectSettingsScreen } from '@/features/project-settings';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useSession } from '@/hooks/useSession';
import { projectSettingsApiEnabled } from '@/services/api/projectSettings';

export function ProjectSettingsPage() {
  const { session } = useSession();
  const userId = session?.member.id ?? 0;
  if (!userId) {
    throw new Error('User ID is not available in session');
  }
  const { activeProject, isAll } = useProjectScope(userId);
  const preview = import.meta.env.MODE !== 'prototype' && !projectSettingsApiEnabled();

  return (
    <div className="page project-settings-page">
      <Topbar title="Project settings" />
      <div className="page-body narrow">
        {activeProject ? (
          <ProjectSettingsScreen
            userId={userId}
            projectId={activeProject.id}
            previewProject={preview ? activeProject : undefined}
          />
        ) : (
          <EmptyState title={isAll ? 'Pick one project first' : 'No project to configure'}>
            {isAll
              ? 'Settings belong to a single project. Choose one in the switcher at the top of the sidebar.'
              : 'Create a project before configuring it.'}{' '}
            <Link to="/dashboard">Go to the dashboard</Link>
          </EmptyState>
        )}
      </div>
    </div>
  );
}

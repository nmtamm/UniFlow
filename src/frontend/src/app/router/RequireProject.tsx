import type { ReactNode } from 'react';
import { Topbar } from '@/components/layout';
import { PickProjectState } from '@/features/projects';
import { useProjectScope } from '@/hooks/useProjectScope';
import { useRole } from '@/hooks/useRole';

/** Screens that read project data; the Invitations view has none to give them. */
export function RequireProject({ title, children }: { title: string; children: ReactNode }) {
  const { member } = useRole();
  const { isInvitations } = useProjectScope(member.id);

  if (!isInvitations) return <>{children}</>;

  return (
    <div className="page">
      <Topbar title={title} />
      <div className="page-body">
        <PickProjectState />
      </div>
    </div>
  );
}
